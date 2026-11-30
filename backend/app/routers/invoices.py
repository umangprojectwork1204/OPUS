"""Phases 3–7 — invoice intake, review, corrections, workflow decisions and export."""

import csv
import io
import uuid
from datetime import datetime, timezone
from typing import Literal

from fastapi import APIRouter, Depends, File, Query, UploadFile
from fastapi.responses import Response
from pydantic import BaseModel, Field
from sqlalchemy import func, or_, select
from sqlalchemy.orm import Session

from .. import audit, services
from ..deps import Ctx, get_db, require
from ..domain import workflow
from ..domain.money import cents_to_str
from ..errors import ApiError
from ..models import AuditEvent, Document, Invoice, User
from ..permissions import Perm
from ..storage import get_storage

router = APIRouter(prefix="/invoices", tags=["invoices"])


def _names(s: Session, ids: set) -> dict:
    ids = {i for i in ids if i}
    if not ids:
        return {}
    return {u.id: u.name for u in s.execute(select(User).where(User.id.in_(ids))).scalars()}


def summary(inv: Invoice, run=None) -> dict:
    return {
        "id": inv.display_id, "uuid": str(inv.id), "status": inv.status, "format": inv.format,
        "invoice_number": inv.invoice_number, "supplier_name": inv.supplier_name, "supplier_vat_id": inv.supplier_vat_id,
        "issue_date": inv.issue_date.isoformat() if inv.issue_date else None,
        "due_date": inv.due_date.isoformat() if inv.due_date else None,
        "currency": inv.currency, "po_number": inv.po_number,
        "net_cents": inv.net_cents, "vat_cents": inv.vat_cents, "gross_cents": inv.gross_cents,
        "received_at": inv.received_at.isoformat(), "version": inv.version,
        "match_outcome": run.match.get("outcome") if run else None,
        "errors": run.errors if run else None, "warnings": run.warnings if run else None,
    }


def actions(s: Session, ctx: Ctx, inv: Invoice) -> dict:
    out: dict[str, dict] = {}

    def put(name, perm_ok, state_ok, reason_state):
        out[name] = {"allowed": perm_ok and state_ok,
                     "reason": "" if perm_ok and state_ok else (reason_state if perm_ok else "Not permitted for your role.")}

    editable = inv.status in workflow.EDITABLE
    put("correct", ctx.can(Perm.INVOICE_CORRECT), editable, "Invoice is locked in its current state.")
    put("submit", ctx.can(Perm.INVOICE_SUBMIT), editable, "Invoice is not waiting for AP review.")
    chk = services.approval_check(s, ctx, inv)
    put("approve", ctx.can(Perm.INVOICE_DECIDE), chk.ok, chk.reason)
    put("return", ctx.can(Perm.INVOICE_DECIDE), inv.status == "awaiting_approval", "Only invoices awaiting approval can be returned.")
    put("reject", ctx.can(Perm.INVOICE_DECIDE), inv.status in ("awaiting_approval", "exception", "on_hold"), "Invoice is already decided.")
    put("export", ctx.can(Perm.INVOICE_EXPORT), inv.status == "approved", "Only approved invoices can be exported.")
    put("comment", ctx.can(Perm.INVOICE_COMMENT), True, "")
    return out


def detail(s: Session, ctx: Ctx, inv: Invoice) -> dict:
    run = services.latest_run(s, inv)
    names = _names(s, {inv.uploaded_by, inv.decided_by, inv.variance_by} | {c.by for c in inv.corrections} | {c.by for c in inv.comments})
    doc = s.get(Document, inv.document_id) if inv.document_id else None
    return summary(inv, run) | {
        "lines": [{"line_no": l.line_no, "sku": l.sku, "description": l.description, "quantity": str(l.quantity),
                   "unit": l.unit, "unit_price_cents": l.unit_price_cents, "vat_rate": str(l.vat_rate)} for l in inv.lines],
        "evidence": inv.evidence, "extraction_method": inv.extraction_method,
        "conformance": inv.conformance or [], "source_channel": inv.source_channel, "erp_reference": inv.erp_reference,
        "document": {"filename": doc.filename, "kind": doc.kind, "size_bytes": doc.size_bytes, "sha256": doc.sha256} if doc else None,
        "corrections": [{"field": c.field, "old_value": c.old_value, "new_value": c.new_value, "reason": c.reason,
                         "by": names.get(c.by, ""), "at": c.at.isoformat()} for c in inv.corrections],
        "comments": [{"by": names.get(c.by, ""), "text": c.text, "at": c.at.isoformat()} for c in inv.comments],
        "justification": {"text": inv.variance_justification, "by": names.get(inv.variance_by, "")} if inv.variance_justification else None,
        "uploaded_by": names.get(inv.uploaded_by, ""),
        "decided_by": names.get(inv.decided_by, "") if inv.decided_by else None,
        "decided_at": inv.decided_at.isoformat() if inv.decided_at else None,
        "exported_at": inv.exported_at.isoformat() if inv.exported_at else None,
        "validation": {"ruleset": run.ruleset_version, "results": run.results, "errors": run.errors,
                       "warnings": run.warnings, "checked_at": run.created_at.isoformat()} if run else None,
        "match": run.match if run else None,
        "reasons": services.reasons(run) if run else [],
        "actions": actions(s, ctx, inv),
        "history": _history(s, ctx, inv),
    }


def _history(s: Session, ctx: Ctx, inv: Invoice) -> list[dict]:
    rows = s.execute(select(AuditEvent).where(AuditEvent.tenant_id == ctx.tenant_id, AuditEvent.entity_type == "invoice",
                                              AuditEvent.entity_id == inv.display_id).order_by(AuditEvent.seq)).scalars()
    return [{"seq": e.seq, "at": e.at.isoformat(), "actor": e.actor_name, "role": e.actor_role, "action": e.action,
             "detail": e.detail, "hash": e.hash, "prev_hash": e.prev_hash} for e in rows]


@router.post("/upload", status_code=201)
async def upload(file: UploadFile = File(...), ctx: Ctx = Depends(require(Perm.INVOICE_UPLOAD)), s: Session = Depends(get_db)):
    from ..config import get_settings

    data = await file.read(get_settings().max_upload_bytes + 1)
    inv = services.ingest(s, ctx, file.filename or "upload", data)
    return detail(s, ctx, inv)


@router.get("")
def list_invoices(
    status: str | None = Query(default=None, description="Status, or 'open' for exception+returned+on_hold"),
    q: str | None = Query(default=None, max_length=100),
    limit: int = Query(default=50, ge=1, le=200),
    offset: int = Query(default=0, ge=0),
    expand: bool = Query(default=False, description="Return full invoice details (for UI clients)"),
    ctx: Ctx = Depends(require(Perm.INVOICE_READ)),
    s: Session = Depends(get_db),
):
    stmt = select(Invoice).where(Invoice.tenant_id == ctx.tenant_id)
    if status == "open":
        stmt = stmt.where(Invoice.status.in_(["exception", "returned", "on_hold"]))
    elif status:
        stmt = stmt.where(Invoice.status == status)
    if q:
        like = f"%{q.strip()}%"
        stmt = stmt.where(or_(Invoice.display_id.ilike(like), Invoice.invoice_number.ilike(like),
                              Invoice.supplier_name.ilike(like), Invoice.po_number.ilike(like)))
    total = s.execute(select(func.count()).select_from(stmt.subquery())).scalar_one()
    rows = s.execute(stmt.order_by(Invoice.received_at.desc()).limit(limit).offset(offset)).scalars().all()
    if expand:
        items = [detail(s, ctx, i) for i in rows]
    else:  # one query for all latest validation runs instead of one per invoice (avoids N+1)
        runs = services.latest_runs(s, [i.id for i in rows])
        items = [summary(i, runs.get(i.id)) for i in rows]
    return {"items": items, "total": total, "limit": limit, "offset": offset}


@router.get("/{ref}")
def get_one(ref: str, ctx: Ctx = Depends(require(Perm.INVOICE_READ)), s: Session = Depends(get_db)):
    return detail(s, ctx, services.get_invoice(s, ctx.tenant_id, ref))


@router.get("/{ref}/document")
def download_document(ref: str, ctx: Ctx = Depends(require(Perm.INVOICE_READ)), s: Session = Depends(get_db)):
    inv = services.get_invoice(s, ctx.tenant_id, ref)
    doc = s.get(Document, inv.document_id) if inv.document_id else None
    if not doc or doc.tenant_id != ctx.tenant_id:
        raise ApiError(404, "not_found", "No original document stored for this invoice.")
    return Response(get_storage().get(doc.storage_key), media_type=doc.content_type, headers={
        "Content-Disposition": f'attachment; filename="{doc.filename}"', "X-Content-Type-Options": "nosniff"})


class CorrectionIn(BaseModel):
    field: str
    value: str = Field(max_length=200)
    reason: str = Field(default="", max_length=1000)
    version: int | None = None


@router.patch("/{ref}/fields")
def correct_field(ref: str, body: CorrectionIn, ctx: Ctx = Depends(require(Perm.INVOICE_CORRECT)), s: Session = Depends(get_db)):
    inv = services.get_invoice(s, ctx.tenant_id, ref)
    if body.version is not None and body.version != inv.version:
        raise ApiError(409, "conflict", "The invoice changed since you opened it. Reload and try again.")
    services.correct(s, ctx, inv, body.field, body.value, body.reason)
    s.flush()
    return detail(s, ctx, inv)


class SubmitIn(BaseModel):
    justification: str = Field(default="", max_length=2000)


@router.post("/{ref}/submit")
def submit(ref: str, body: SubmitIn, ctx: Ctx = Depends(require(Perm.INVOICE_SUBMIT)), s: Session = Depends(get_db)):
    inv = services.get_invoice(s, ctx.tenant_id, ref)
    services.submit(s, ctx, inv, body.justification)
    s.flush()
    return detail(s, ctx, inv)


class DecisionIn(BaseModel):
    decision: Literal["approved", "rejected", "returned"]
    comment: str = Field(default="", max_length=2000)
    version: int | None = Field(default=None, description="Optimistic lock: version the reviewer saw")


@router.post("/{ref}/decision")
def decide(ref: str, body: DecisionIn, ctx: Ctx = Depends(require(Perm.INVOICE_DECIDE)), s: Session = Depends(get_db)):
    inv = services.get_invoice(s, ctx.tenant_id, ref)
    services.decide(s, ctx, inv, body.decision, body.comment, body.version)
    s.flush()
    return detail(s, ctx, inv)


class CommentIn(BaseModel):
    text: str = Field(min_length=1, max_length=2000)


@router.post("/{ref}/comments", status_code=201)
def add_comment(ref: str, body: CommentIn, ctx: Ctx = Depends(require(Perm.INVOICE_COMMENT)), s: Session = Depends(get_db)):
    from ..models import Comment

    inv = services.get_invoice(s, ctx.tenant_id, ref)
    inv.comments.append(Comment(tenant_id=ctx.tenant_id, by=ctx.user_id, text=body.text.strip()))
    audit.record(s, ctx.tenant_id, "comment.added", actor_id=ctx.user_id, actor_name=ctx.name, actor_role=ctx.role,
                 entity_type="invoice", entity_id=inv.display_id, detail=body.text.strip()[:200])
    s.flush()
    return detail(s, ctx, inv)


@router.get("/{ref}/history")
def history(ref: str, ctx: Ctx = Depends(require(Perm.INVOICE_READ)), s: Session = Depends(get_db)):
    inv = services.get_invoice(s, ctx.tenant_id, ref)
    rows = s.execute(select(AuditEvent).where(AuditEvent.tenant_id == ctx.tenant_id, AuditEvent.entity_type == "invoice",
                                              AuditEvent.entity_id == inv.display_id).order_by(AuditEvent.seq)).scalars()
    return [{"seq": e.seq, "at": e.at.isoformat(), "actor": e.actor_name, "role": e.actor_role, "action": e.action,
             "detail": e.detail, "hash": e.hash} for e in rows]


class ExportIn(BaseModel):
    ids: list[str] | None = Field(default=None, description="Display IDs; default: all approved")


def _cell(v: str) -> str:
    return "'" + v if v[:1] in ("=", "+", "-", "@", "\t", "\r") else v  # CSV formula-injection guard


@router.post("/export")
def export(body: ExportIn, ctx: Ctx = Depends(require(Perm.INVOICE_EXPORT)), s: Session = Depends(get_db)):
    stmt = select(Invoice).where(Invoice.tenant_id == ctx.tenant_id, Invoice.status == "approved")
    if body.ids:
        stmt = stmt.where(Invoice.display_id.in_([i.upper() for i in body.ids]))
    rows = s.execute(stmt.order_by(Invoice.display_id)).scalars().all()
    if not rows:
        raise ApiError(422, "nothing_to_export", "No approved invoices selected.")
    names = _names(s, {i.decided_by for i in rows})
    buf = io.StringIO()
    w = csv.writer(buf, delimiter=";", lineterminator="\r\n")
    w.writerow(["opus_id", "invoice_number", "supplier_name", "supplier_vat_id", "issue_date", "due_date", "currency",
                "net", "vat", "gross", "po_number", "approved_by", "approved_at"])
    now = datetime.now(timezone.utc)
    batch = uuid.uuid4().hex[:8]
    for i in rows:
        w.writerow([_cell(str(x)) for x in [
            i.display_id, i.invoice_number, i.supplier_name, i.supplier_vat_id, i.issue_date or "", i.due_date or "",
            i.currency, cents_to_str(i.net_cents).replace(".", ","), cents_to_str(i.vat_cents).replace(".", ","),
            cents_to_str(i.gross_cents).replace(".", ","), i.po_number, names.get(i.decided_by, ""),
            i.decided_at.isoformat() if i.decided_at else ""]])
        workflow.assert_transition(i.status, "exported")
        i.status, i.exported_at = "exported", now
        audit.record(s, ctx.tenant_id, "invoice.exported", actor_id=ctx.user_id, actor_name=ctx.name, actor_role=ctx.role,
                     entity_type="invoice", entity_id=i.display_id, detail=f"CSV export batch {batch}.")
    return Response("﻿" + buf.getvalue(), media_type="text/csv; charset=utf-8",
                    headers={"Content-Disposition": f'attachment; filename="opus-export-{now:%Y%m%d}-{batch}.csv"'})
