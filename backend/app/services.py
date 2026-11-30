"""Application services: the only place that combines persistence, domain rules, workflow and audit."""

import hashlib
import uuid
from datetime import date, datetime, timedelta, timezone
from decimal import Decimal

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from . import audit
from .config import get_settings
from .deps import Ctx
from .domain import conformance, matching, validation, workflow, xinvoice
from .integrations import kosit
from .domain.money import cents_to_str, parse_user_money
from .domain.types import InvoiceData, LineData, MatchSettings, POData, POLineData, PriorInvoice
from .errors import ApiError
from .extraction.pdf_text import pdf_text
from .extraction.pipeline import extract_text
from .models import (
    ApprovalDecision, Comment, Document, FieldCorrection, GoodsReceipt, GRLine, Invoice, InvoiceLine,
    POLine, PurchaseOrder, Supplier, Tenant, TenantSettings, ValidationRun,
)
from .storage import get_storage

BLOCKING_WARNINGS = {"R09", "R11"}


# ------------------------------------------------------------------ helpers
def tenant_settings(s: Session, tenant_id: uuid.UUID) -> TenantSettings:
    row = s.execute(select(TenantSettings).where(TenantSettings.tenant_id == tenant_id)).scalar_one_or_none()
    if row is None:
        row = TenantSettings(tenant_id=tenant_id)
        s.add(row)
        s.flush()
    return row


def next_display_id(s: Session, tenant_id: uuid.UUID) -> str:
    t = s.execute(select(Tenant).where(Tenant.id == tenant_id).with_for_update()).scalar_one()
    t.invoice_seq += 1
    return f"INV-{t.invoice_seq}"


def get_invoice(s: Session, tenant_id: uuid.UUID, ref: str) -> Invoice:
    q = select(Invoice).where(Invoice.tenant_id == tenant_id)
    try:
        q = q.where(Invoice.id == uuid.UUID(ref))
    except ValueError:
        q = q.where(Invoice.display_id == ref.upper())
    inv = s.execute(q).scalar_one_or_none()
    if inv is None:
        raise ApiError(404, "not_found", f"Invoice {ref} not found.")
    return inv


def to_data(inv: Invoice) -> InvoiceData:
    return InvoiceData(
        ref=inv.display_id, invoice_number=inv.invoice_number, supplier_name=inv.supplier_name,
        supplier_vat_id=inv.supplier_vat_id, issue_date=inv.issue_date, due_date=inv.due_date, currency=inv.currency,
        po_number=inv.po_number, net_cents=inv.net_cents, vat_cents=inv.vat_cents, gross_cents=inv.gross_cents,
        lines=[LineData(description=l.description, quantity=Decimal(l.quantity), unit_price_cents=l.unit_price_cents,
                        vat_rate=Decimal(l.vat_rate), sku=l.sku, unit=l.unit, line_no=l.line_no) for l in inv.lines],
        evidence=inv.evidence or {}, reviewed_fields={c.field for c in inv.corrections}, received_at=inv.received_at,
        structured=inv.format in ("xrechnung-ubl", "xrechnung-cii", "zugferd"),
        conformance_failures=conformance.failures(inv.conformance or []),
    )


def _po_data(po: PurchaseOrder) -> POData:
    return POData(po.number, po.supplier.vat_id, po.supplier.name,
                  [POLineData(str(l.id), l.sku, l.description, Decimal(l.quantity), l.unit, l.unit_price_cents) for l in po.lines])


def _map_line(line: InvoiceLine, po: PurchaseOrder) -> POLine | None:
    for p in po.lines:
        if line.sku and p.sku == line.sku:
            return p
    for p in po.lines:
        if p.description.lower() == line.description.lower():
            return p
    return None


def evaluate(s: Session, inv: Invoice) -> tuple[list[validation.RuleResult], matching.MatchResult]:
    ts = tenant_settings(s, inv.tenant_id)
    prior = s.execute(
        select(Invoice).where(Invoice.tenant_id == inv.tenant_id, Invoice.id != inv.id,
                              Invoice.status != "rejected", Invoice.received_at < inv.received_at)
    ).scalars().all()
    known = set(s.execute(select(Supplier.vat_id).where(Supplier.tenant_id == inv.tenant_id)).scalars())
    ctx = validation.ValidationContext(
        today=date.today(), known_vat_ids=known, low_confidence_pct=ts.low_confidence_pct,
        prior_invoices=[PriorInvoice(p.display_id, p.invoice_number, p.supplier_vat_id, p.gross_cents, p.issue_date) for p in prior],
    )
    results = validation.validate(to_data(inv), ctx)

    po = None
    received: dict[str, Decimal] = {}
    previously: dict[str, Decimal] = {}
    if inv.po_number:
        po = s.execute(select(PurchaseOrder).where(PurchaseOrder.tenant_id == inv.tenant_id,
                                                   func.upper(PurchaseOrder.number) == inv.po_number.upper())).scalar_one_or_none()
    if po:
        rows = s.execute(
            select(GRLine.po_line_id, func.sum(GRLine.quantity)).join(GoodsReceipt, GoodsReceipt.id == GRLine.gr_id)
            .where(GoodsReceipt.tenant_id == inv.tenant_id, GoodsReceipt.po_id == po.id).group_by(GRLine.po_line_id)
        ).all()
        received = {str(k): Decimal(v) for k, v in rows}
        for p in prior:
            if p.po_number.upper() == po.number.upper():
                for l in p.lines:
                    pl = _map_line(l, po)
                    if pl:
                        previously[str(pl.id)] = previously.get(str(pl.id), Decimal(0)) + Decimal(l.quantity)
    m = matching.match(to_data(inv), _po_data(po) if po else None,
                       MatchSettings(ts.price_tolerance_pct, ts.qty_tolerance_pct, ts.require_goods_receipt),
                       received, previously)
    return results, m


def run_checks(s: Session, inv: Invoice) -> ValidationRun:
    results, m = evaluate(s, inv)
    errors, warnings = validation.counts(results)
    run = ValidationRun(tenant_id=inv.tenant_id, invoice_id=inv.id, ruleset_version=validation.RULESET_VERSION,
                        results=[r.as_dict() for r in results], match=m.as_dict(), errors=errors, warnings=warnings)
    s.add(run)
    s.flush()
    return run


def latest_run(s: Session, inv: Invoice) -> ValidationRun | None:
    return s.execute(select(ValidationRun).where(ValidationRun.invoice_id == inv.id)
                     .order_by(ValidationRun.created_at.desc()).limit(1)).scalar_one_or_none()


def latest_runs(s: Session, invoice_ids: list[uuid.UUID]) -> dict[uuid.UUID, ValidationRun]:
    if not invoice_ids:
        return {}
    rn = func.row_number().over(partition_by=ValidationRun.invoice_id, order_by=ValidationRun.created_at.desc()).label("rn")
    sub = select(ValidationRun.id, rn).where(ValidationRun.invoice_id.in_(invoice_ids)).subquery()
    rows = s.execute(select(ValidationRun).join(sub, sub.c.id == ValidationRun.id).where(sub.c.rn == 1)).scalars()
    return {r.invoice_id: r for r in rows}


def reasons(run: ValidationRun) -> list[str]:
    out = [r["name"] for r in run.results if r["severity"] == "error"]
    out += [r["name"] for r in run.results if r["severity"] == "warning" and r["id"] in BLOCKING_WARNINGS]
    oc = run.match.get("outcome")
    if oc in ("mismatch", "po_not_found", "no_po_reference", "awaiting_goods_receipt"):
        out.append({"mismatch": "PO mismatch", "po_not_found": "PO not found", "no_po_reference": "No PO reference",
                    "awaiting_goods_receipt": "Awaiting goods receipt"}[oc])
    return out


def _route(s: Session, inv: Invoice, ctx: Ctx | None) -> ValidationRun:
    run = run_checks(s, inv)
    blocking = any(r["severity"] == "warning" and r["id"] in BLOCKING_WARNINGS for r in run.results)
    target = workflow.initial_status(run.errors, blocking, run.match["outcome"])
    workflow.assert_transition(inv.status, target)
    inv.status = target
    detail = ("All checks passed — routed to approval." if target == "awaiting_approval"
              else f"Held: {', '.join(reasons(run))}." if target == "on_hold"
              else f"Routed to exception queue: {', '.join(reasons(run)) or 'review required'}.")
    audit.record(s, inv.tenant_id, f"invoice.{'routed' if target == 'awaiting_approval' else target}",
                 entity_type="invoice", entity_id=inv.display_id, detail=detail,
                 correlation_id=ctx.correlation_id if ctx else "")
    return run


# ------------------------------------------------------------------ Phase 3/4: intake
PDF_MAGIC = b"%PDF-"


def detect_kind(filename: str, data: bytes) -> str:
    name = filename.lower()
    head = data[:1024].lstrip()
    if data.startswith(PDF_MAGIC):
        if not name.endswith(".pdf"):
            raise ApiError(415, "type_mismatch", "File content is PDF but the extension is not .pdf.")
        return "pdf"
    if head.startswith(b"<?xml") or head.startswith(b"<"):
        if not name.endswith(".xml"):
            raise ApiError(415, "type_mismatch", "File content is XML but the extension is not .xml.")
        return "xml"
    raise ApiError(415, "unsupported_type", "Unsupported file. Upload XRechnung XML (UBL/CII) or a PDF invoice.")


def ingest(s: Session, ctx: Ctx, filename: str, data: bytes, source: str = "upload", sender: str = "") -> Invoice:
    cfg = get_settings()
    if not data:
        raise ApiError(422, "empty_file", "The file is empty.")
    if len(data) > cfg.max_upload_bytes:
        raise ApiError(413, "too_large", f"File exceeds the {cfg.max_upload_bytes // (1024 * 1024)} MB limit.")
    safe_name = "".join(c if c.isalnum() or c in "._-() " else "_" for c in filename)[:120] or "upload"
    kind = detect_kind(safe_name, data)
    digest = hashlib.sha256(data).hexdigest()
    existing = s.execute(select(Document).where(Document.tenant_id == ctx.tenant_id, Document.sha256 == digest)).scalar_one_or_none()
    if existing:
        inv = s.execute(select(Invoice).where(Invoice.document_id == existing.id)).scalar_one_or_none()
        raise ApiError(409, "duplicate_file", "This exact file was already uploaded.",
                       {"invoice_id": inv.display_id if inv else None})

    parsed = None
    extraction = None
    xml_for_validation: bytes | None = None
    try:
        if kind == "xml":
            parsed = xinvoice.parse(data)
            xml_for_validation = data
        else:
            parsed = xinvoice.parse_hybrid_pdf(data)  # ZUGFeRD / Factur-X: embedded XML wins over the PDF text
            if parsed:
                xml_for_validation = xinvoice.extract_embedded_xml(data)[1]
    except xinvoice.ParseError as e:
        audit.record(s, ctx.tenant_id, "upload.rejected", actor_id=ctx.user_id, actor_name=ctx.name,
                     actor_role=ctx.role, detail=f"{safe_name}: {e}", correlation_id=ctx.correlation_id)
        s.commit()  # keep the audit record even though the request fails
        raise ApiError(422, "invalid_xml", str(e))
    if parsed:
        kind = parsed.format
    else:
        extraction = extract_text(pdf_text(data))

    ts = tenant_settings(s, ctx.tenant_id)
    is_pdf = kind in ("pdf", "zugferd")
    key = get_storage().put(ctx.tenant_id, data, ".pdf" if is_pdf else ".xml")
    doc = Document(tenant_id=ctx.tenant_id, filename=safe_name, content_type="application/pdf" if is_pdf else "application/xml",
                   kind=kind, size_bytes=len(data), sha256=digest, storage_key=key, uploaded_by=ctx.user_id,
                   source=source, sender=sender[:254],
                   retain_until=date.today() + timedelta(days=365 * ts.retention_years))
    s.add(doc)
    s.flush()

    inv = Invoice(tenant_id=ctx.tenant_id, display_id=next_display_id(s, ctx.tenant_id), document_id=doc.id,
                  format=kind, uploaded_by=ctx.user_id, status="received", received_at=datetime.now(timezone.utc),
                  source_channel=source)
    if parsed:
        inv.invoice_number, inv.supplier_name, inv.supplier_vat_id = parsed.invoice_number, parsed.supplier_name, parsed.supplier_vat_id
        inv.issue_date, inv.due_date, inv.currency, inv.po_number = parsed.issue_date, parsed.due_date, parsed.currency, parsed.po_number
        inv.net_cents, inv.vat_cents, inv.gross_cents = parsed.net_cents, parsed.vat_cents, parsed.gross_cents
        inv.evidence, inv.extraction_method = parsed.evidence, "xml-parser-1.1"
        lines = parsed.lines
        inv.conformance = [r.as_dict() for r in conformance.check(parsed)]
        report = kosit.validate(xml_for_validation) if xml_for_validation else None
        if report and report.performed:
            inv.conformance.append({"rule": "KOSIT", "level": "ok" if report.valid else "fail", "source": "kosit",
                                    "message": "Official KoSIT validation " + ("accepted." if report.valid else "rejected."),
                                    "details": report.messages[:20]})
    else:
        g = extraction.get
        inv.invoice_number, inv.supplier_name = g("invoice_number", ""), g("supplier_name", "")
        inv.supplier_vat_id, inv.po_number = g("supplier_vat_id", ""), g("po_number", "")
        inv.issue_date, inv.due_date = g("issue_date"), g("due_date")
        inv.net_cents, inv.vat_cents, inv.gross_cents = g("net_cents", 0), g("vat_cents", 0), g("gross_cents", 0)
        inv.evidence, inv.extraction_method = extraction.evidence(), extraction.method
        lines = extraction.lines
    inv.lines = [InvoiceLine(tenant_id=ctx.tenant_id, line_no=l.line_no or i, sku=l.sku, description=l.description[:300],
                             quantity=l.quantity, unit=l.unit, unit_price_cents=l.unit_price_cents, vat_rate=l.vat_rate)
                 for i, l in enumerate(lines, start=1)]
    sup = s.execute(select(Supplier).where(Supplier.tenant_id == ctx.tenant_id, Supplier.vat_id == inv.supplier_vat_id)).scalar_one_or_none()
    inv.supplier_id = sup.id if sup else None
    s.add(inv)
    s.flush()

    audit.record(s, ctx.tenant_id, "invoice.uploaded", actor_id=ctx.user_id, actor_name=ctx.name, actor_role=ctx.role,
                 entity_type="invoice", entity_id=inv.display_id, correlation_id=ctx.correlation_id,
                 detail=f"{safe_name} received via {source}{f' from {sender}' if sender else ''} ({kind}, {len(data)} bytes, sha256 {digest[:12]}…).")
    audit.record(s, ctx.tenant_id, "invoice.extracted", entity_type="invoice", entity_id=inv.display_id,
                 correlation_id=ctx.correlation_id,
                 detail=f"Method {inv.extraction_method}; {len(inv.lines)} line(s)"
                        + (f"; warnings: {'; '.join(extraction.warnings)}" if extraction and extraction.warnings else "."))
    _route(s, inv, ctx)
    return inv


# ------------------------------------------------------------------ Phase 4/7: corrections & workflow
EDITABLE_FIELDS = {"invoice_number", "supplier_name", "supplier_vat_id", "issue_date", "due_date", "po_number",
                   "net_cents", "vat_cents", "gross_cents"}


def _fmt_field(inv: Invoice, field: str) -> str:
    v = getattr(inv, field)
    if field.endswith("_cents"):
        return cents_to_str(v or 0)
    return v.isoformat() if isinstance(v, date) else (v or "")


def correct(s: Session, ctx: Ctx, inv: Invoice, field: str, value: str, reason: str) -> None:
    if inv.status not in workflow.EDITABLE:
        raise ApiError(409, "not_editable", "Only invoices in Exception, Returned or On hold can be edited.")
    if field not in EDITABLE_FIELDS:
        raise ApiError(422, "invalid_field", f"Field '{field}' cannot be corrected.")
    if not reason.strip():
        raise ApiError(422, "reason_required", "A reason is required for every correction.")
    before = _fmt_field(inv, field)
    if field.endswith("_cents"):
        cents = parse_user_money(value)
        if cents is None:
            raise ApiError(422, "invalid_amount", "Enter a valid amount, e.g. 1234,56.")
        setattr(inv, field, cents)
    elif field.endswith("_date"):
        try:
            setattr(inv, field, date.fromisoformat(value) if value else None)
        except ValueError:
            raise ApiError(422, "invalid_date", "Use the date format YYYY-MM-DD.")
    else:
        setattr(inv, field, value.strip()[:200])
    after = _fmt_field(inv, field)
    inv.corrections.append(FieldCorrection(tenant_id=inv.tenant_id, field=field, old_value=before, new_value=after,
                                           reason=reason.strip()[:1000], by=ctx.user_id))
    if field == "supplier_vat_id":
        sup = s.execute(select(Supplier).where(Supplier.tenant_id == inv.tenant_id, Supplier.vat_id == after)).scalar_one_or_none()
        inv.supplier_id = sup.id if sup else None
    audit.record(s, inv.tenant_id, "field.verified" if before == after else "field.corrected", actor_id=ctx.user_id,
                 actor_name=ctx.name, actor_role=ctx.role, entity_type="invoice", entity_id=inv.display_id,
                 correlation_id=ctx.correlation_id,
                 detail=f"{field} verified: '{after}'. Reason: {reason}" if before == after
                 else f"{field}: '{before}' → '{after}'. Reason: {reason}")
    run_checks(s, inv)


def submit(s: Session, ctx: Ctx, inv: Invoice, justification: str) -> None:
    if inv.status not in ("exception", "returned", "on_hold"):
        raise ApiError(409, "invalid_state", "Invoice is not waiting for AP review.")
    run = run_checks(s, inv)
    if run.match.get("outcome") == "awaiting_goods_receipt":
        raise ApiError(409, "awaiting_goods_receipt", "Waiting for goods receipt — the invoice is re-checked automatically once goods are posted.")
    if run.errors:
        raise ApiError(409, "validation_errors", "Resolve all validation errors before sending to approval.",
                       {"errors": [r for r in run.results if r["severity"] == "error"]})
    needs = run.warnings > 0 or run.match["outcome"] not in ("matched", "within_tolerance")
    if needs and not justification.strip():
        raise ApiError(422, "justification_required", "Add a justification for the open warnings or PO deviation.")
    workflow.assert_transition(inv.status, "awaiting_approval")
    inv.status = "awaiting_approval"
    inv.variance_justification = justification.strip()[:2000]
    inv.variance_by = ctx.user_id
    audit.record(s, inv.tenant_id, "invoice.submitted", actor_id=ctx.user_id, actor_name=ctx.name, actor_role=ctx.role,
                 entity_type="invoice", entity_id=inv.display_id, correlation_id=ctx.correlation_id,
                 detail=f"Sent to approval{f' with justification: {justification}' if justification else '.'}")


def approval_check(s: Session, ctx: Ctx, inv: Invoice) -> workflow.ApprovalCheck:
    return workflow.check_approval(
        role=ctx.role, user_id=ctx.user_id, status=inv.status, gross_cents=inv.gross_cents,
        threshold_cents=tenant_settings(s, inv.tenant_id).approval_threshold_cents, uploaded_by=inv.uploaded_by,
        corrected_by={c.by for c in inv.corrections}, submitted_by=inv.variance_by,
    )


def decide(s: Session, ctx: Ctx, inv: Invoice, decision: str, comment: str, expected_version: int | None) -> None:
    if expected_version is not None and expected_version != inv.version:
        raise ApiError(409, "conflict", "The invoice changed since you opened it. Reload and review again.")
    if decision == "approved":
        chk = approval_check(s, ctx, inv)
        if not chk.ok:
            raise ApiError(403, "approval_not_allowed", chk.reason)
    else:
        if not comment.strip():
            raise ApiError(422, "reason_required", "A reason is required.")
        if inv.status not in ("awaiting_approval", "exception", "on_hold") or (decision == "returned" and inv.status != "awaiting_approval"):
            raise ApiError(409, "invalid_state", "Invoice cannot be decided in its current state.")
    workflow.assert_transition(inv.status, decision)
    inv.status = decision
    now = datetime.now(timezone.utc)
    if decision in ("approved", "rejected"):
        inv.decided_by, inv.decided_at = ctx.user_id, now
    s.add(ApprovalDecision(tenant_id=inv.tenant_id, invoice_id=inv.id, decision=decision, by=ctx.user_id, role=ctx.role,
                           comment=comment.strip()[:2000], amount_cents=inv.gross_cents, at=now))
    if comment.strip():
        inv.comments.append(Comment(tenant_id=inv.tenant_id, by=ctx.user_id, text=comment.strip()[:2000], at=now))
    audit.record(s, inv.tenant_id, f"invoice.{decision}", actor_id=ctx.user_id, actor_name=ctx.name, actor_role=ctx.role,
                 entity_type="invoice", entity_id=inv.display_id, correlation_id=ctx.correlation_id,
                 detail=f"{decision.capitalize()} ({cents_to_str(inv.gross_cents)} {inv.currency})" + (f": {comment}" if comment else "."))


def recheck_on_hold(s: Session, tenant_id: uuid.UUID, po_number: str) -> list[str]:
    """After a goods receipt is posted, re-route invoices that were waiting for it."""
    moved = []
    for inv in s.execute(select(Invoice).where(Invoice.tenant_id == tenant_id, Invoice.status == "on_hold",
                                               func.upper(Invoice.po_number) == po_number.upper())).scalars():
        _route(s, inv, None)
        moved.append(inv.display_id)
    return moved
