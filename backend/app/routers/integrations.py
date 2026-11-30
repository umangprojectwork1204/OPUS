"""Phase 11 — integration hub: API keys, machine intake (email/API), ERP connectors, export jobs, PO import."""

import uuid
from collections.abc import Iterator
from dataclasses import dataclass
from datetime import date, datetime, timezone
from decimal import Decimal

from fastapi import APIRouter, Depends, File, Header, Request, UploadFile
from pydantic import BaseModel, Field, field_validator
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from .. import audit, services
from ..config import get_settings
from ..db import tenant_session
from ..deps import Ctx, get_db, require
from ..domain import workflow
from ..domain.validation import is_valid_vat_id
from ..errors import ApiError
from ..integrations import adapters, email_intake, secrets
from ..models import (
    ApiKey, EmailMessage, ExportJob, IntegrationConnection, Invoice, POLine, PurchaseOrder, Supplier, User,
)
from ..permissions import Perm

router = APIRouter(tags=["integrations"])
SCOPES = {"intake:email", "intake:upload", "po:import"}


# ---------------------------------------------------------------- machine authentication
@dataclass
class Machine:
    ctx: Ctx
    key_id: uuid.UUID
    scopes: set[str]


def get_machine(request: Request, x_api_key: str = Header(default="", alias="X-API-Key")) -> Iterator[tuple[Machine, Session]]:
    tenant_id = secrets.parse_tenant(x_api_key) if x_api_key else None
    if tenant_id is None:
        raise ApiError(401, "invalid_api_key", "A valid X-API-Key header is required.")
    with tenant_session(tenant_id) as s:
        key = s.execute(select(ApiKey).where(ApiKey.key_hash == secrets.hash_key(x_api_key))).scalar_one_or_none()
        if key is None or key.revoked_at is not None or key.tenant_id != tenant_id:
            raise ApiError(401, "invalid_api_key", "API key is invalid or revoked.")
        key.last_used_at = datetime.now(timezone.utc)
        ctx = Ctx(key.created_by, tenant_id, "integration", f"API key '{key.name}'", "",
                  getattr(request.state, "correlation_id", ""))
        yield Machine(ctx, key.id, set(key.scopes)), s


def need(m: Machine, scope: str) -> None:
    if scope not in m.scopes:
        raise ApiError(403, "missing_scope", f"API key lacks scope '{scope}'.")


# ---------------------------------------------------------------- API keys (admin)
class ApiKeyIn(BaseModel):
    name: str = Field(min_length=3, max_length=120)
    scopes: list[str] = Field(min_length=1)

    @field_validator("scopes")
    @classmethod
    def _scopes(cls, v: list[str]) -> list[str]:
        bad = set(v) - SCOPES
        if bad:
            raise ValueError(f"Unknown scopes: {', '.join(sorted(bad))}")
        return sorted(set(v))


@router.get("/integrations/api-keys")
def list_keys(ctx: Ctx = Depends(require(Perm.USERS_MANAGE)), s: Session = Depends(get_db)):
    rows = s.execute(select(ApiKey).where(ApiKey.tenant_id == ctx.tenant_id).order_by(ApiKey.created_at.desc())).scalars()
    return [{"id": str(k.id), "name": k.name, "prefix": k.prefix, "scopes": k.scopes, "created_at": k.created_at.isoformat(),
             "last_used_at": k.last_used_at.isoformat() if k.last_used_at else None,
             "revoked": k.revoked_at is not None} for k in rows]


@router.post("/integrations/api-keys", status_code=201)
def create_key(body: ApiKeyIn, ctx: Ctx = Depends(require(Perm.USERS_MANAGE)), s: Session = Depends(get_db)):
    key, prefix, digest = secrets.new_api_key(ctx.tenant_id)
    k = ApiKey(tenant_id=ctx.tenant_id, name=body.name, prefix=prefix, key_hash=digest, scopes=body.scopes, created_by=ctx.user_id)
    s.add(k)
    s.flush()
    audit.record(s, ctx.tenant_id, "api_key.created", actor_id=ctx.user_id, actor_name=ctx.name, actor_role=ctx.role,
                 entity_type="api_key", entity_id=str(k.id), detail=f"{body.name} ({', '.join(body.scopes)})")
    return {"id": str(k.id), "key": key, "note": "Shown once. Store it in your secret manager."}


@router.post("/integrations/api-keys/{key_id}/revoke")
def revoke_key(key_id: uuid.UUID, ctx: Ctx = Depends(require(Perm.USERS_MANAGE)), s: Session = Depends(get_db)):
    k = s.execute(select(ApiKey).where(ApiKey.tenant_id == ctx.tenant_id, ApiKey.id == key_id)).scalar_one_or_none()
    if not k:
        raise ApiError(404, "not_found", "API key not found.")
    if k.revoked_at is None:
        k.revoked_at = datetime.now(timezone.utc)
        audit.record(s, ctx.tenant_id, "api_key.revoked", actor_id=ctx.user_id, actor_name=ctx.name, actor_role=ctx.role,
                     entity_type="api_key", entity_id=str(k.id), detail=k.name)
    return {"ok": True}


# ---------------------------------------------------------------- machine intake
def _result(inv: Invoice) -> dict:
    return {"invoice_id": inv.display_id, "status": inv.status}


@router.post("/intake/documents", status_code=201)
async def intake_document(file: UploadFile = File(...), machine: tuple[Machine, Session] = Depends(get_machine)):
    m, s = machine
    need(m, "intake:upload")
    data = await file.read(get_settings().max_upload_bytes + 1)
    return _result(services.ingest(s, m.ctx, file.filename or "upload", data, source="api"))


@router.post("/intake/email", status_code=201)
async def intake_email(request: Request, machine: tuple[Machine, Session] = Depends(get_machine)):
    """Accepts one raw RFC 822 message (Content-Type: message/rfc822) from a mail gateway."""
    m, s = machine
    need(m, "intake:email")
    raw = await request.body()
    return process_email(s, m.ctx, raw)


def process_email(s: Session, ctx: Ctx, raw: bytes) -> dict:
    try:
        mail = email_intake.parse_message(raw)
    except email_intake.MailError as e:
        raise ApiError(422, "invalid_message", str(e))
    if s.execute(select(EmailMessage).where(EmailMessage.tenant_id == ctx.tenant_id,
                                            EmailMessage.message_id == mail.message_id)).first():
        raise ApiError(409, "duplicate_message", "This e-mail was already processed.")
    ts = services.tenant_settings(s, ctx.tenant_id)
    rec = EmailMessage(tenant_id=ctx.tenant_id, message_id=mail.message_id, sender=mail.sender, subject=mail.subject,
                       status="processed", detail=[])
    s.add(rec)
    if not email_intake.sender_allowed(mail.sender, ts.email_allowed_domains or []):
        rec.status = "rejected"
        rec.detail = [{"file": "-", "result": "sender domain not on allowlist"}]
        audit.record(s, ctx.tenant_id, "email.rejected", actor_id=ctx.user_id, actor_name=ctx.name, actor_role=ctx.role,
                     entity_type="email", entity_id=mail.message_id[:64], detail=f"Sender {mail.sender} not allowed.")
        return {"status": "rejected", "reason": "Sender domain is not on the allowlist.", "invoices": []}
    results = []
    for name, data in mail.attachments:
        try:
            with s.begin_nested():  # one bad attachment does not discard the others
                inv = services.ingest(s, ctx, name, data, source="email", sender=mail.sender)
                results.append({"file": name, "result": "ok", **_result(inv)})
        except ApiError as e:
            results.append({"file": name, "result": "error", "code": e.code, "message": e.message})
    results += [{"file": n, "result": "skipped", "message": "Not an XML/PDF attachment."} for n in mail.skipped]
    ok = sum(1 for r in results if r["result"] == "ok")
    rec.status = "processed" if ok and ok == len(mail.attachments) else "partial" if ok else "rejected"
    rec.detail = results
    audit.record(s, ctx.tenant_id, "email.received", actor_id=ctx.user_id, actor_name=ctx.name, actor_role=ctx.role,
                 entity_type="email", entity_id=mail.message_id[:64],
                 detail=f"From {mail.sender}: {ok}/{len(mail.attachments)} attachment(s) processed, {len(mail.skipped)} skipped.")
    return {"status": rec.status, "invoices": results}


@router.get("/intake/emails")
def list_emails(ctx: Ctx = Depends(require(Perm.INVOICE_READ)), s: Session = Depends(get_db)):
    rows = s.execute(select(EmailMessage).where(EmailMessage.tenant_id == ctx.tenant_id)
                     .order_by(EmailMessage.received_at.desc()).limit(100)).scalars()
    return [{"message_id": e.message_id, "sender": e.sender, "subject": e.subject, "status": e.status,
             "received_at": e.received_at.isoformat(), "detail": e.detail} for e in rows]


# ---------------------------------------------------------------- PO import (ERP → OPUS)
class POLineIn(BaseModel):
    sku: str = Field(min_length=1, max_length=60)
    description: str = Field(min_length=1, max_length=300)
    quantity: Decimal = Field(gt=0, max_digits=14, decimal_places=3)
    unit_price: Decimal = Field(ge=0, max_digits=14, decimal_places=2)
    vat_rate: Decimal = Field(default=Decimal("19"), ge=0, le=100)
    unit: str = Field(default="H87", max_length=10)


class POIn(BaseModel):
    number: str = Field(min_length=3, max_length=40)
    supplier_name: str = Field(min_length=2, max_length=200)
    supplier_vat_id: str = Field(max_length=20)
    order_date: date
    buyer: str = Field(default="", max_length=200)
    lines: list[POLineIn] = Field(min_length=1, max_length=500)

    @field_validator("supplier_vat_id")
    @classmethod
    def _vat(cls, v: str) -> str:
        v = v.replace(" ", "").upper()
        if not is_valid_vat_id(v):
            raise ValueError("Invalid VAT ID format")
        return v


class POImportIn(BaseModel):
    purchase_orders: list[POIn] = Field(min_length=1, max_length=1000)


def import_pos(s: Session, ctx: Ctx, body: POImportIn) -> dict:
    created, skipped = [], []
    for p in body.purchase_orders:
        if s.execute(select(PurchaseOrder).where(PurchaseOrder.tenant_id == ctx.tenant_id,
                                                 func.upper(PurchaseOrder.number) == p.number.upper())).first():
            skipped.append({"number": p.number, "reason": "already exists (POs are immutable once imported)"})
            continue
        sup = s.execute(select(Supplier).where(Supplier.tenant_id == ctx.tenant_id, Supplier.vat_id == p.supplier_vat_id)).scalar_one_or_none()
        if not sup:
            sup = Supplier(tenant_id=ctx.tenant_id, name=p.supplier_name, vat_id=p.supplier_vat_id)
            s.add(sup)
            s.flush()
        s.add(PurchaseOrder(tenant_id=ctx.tenant_id, number=p.number, supplier_id=sup.id, order_date=p.order_date, buyer=p.buyer,
                            lines=[POLine(tenant_id=ctx.tenant_id, line_no=i, sku=l.sku, description=l.description, quantity=l.quantity,
                                          unit=l.unit, unit_price_cents=int(l.unit_price * 100), vat_rate=l.vat_rate)
                                   for i, l in enumerate(p.lines, start=1)]))
        created.append(p.number)
    s.flush()
    audit.record(s, ctx.tenant_id, "po.imported", actor_id=ctx.user_id, actor_name=ctx.name, actor_role=ctx.role,
                 entity_type="purchase_order", detail=f"{len(created)} created, {len(skipped)} skipped.")
    return {"created": created, "skipped": skipped}


@router.post("/integrations/purchase-orders", status_code=201)
def import_pos_machine(body: POImportIn, machine: tuple[Machine, Session] = Depends(get_machine)):
    m, s = machine
    need(m, "po:import")
    return import_pos(s, m.ctx, body)


@router.post("/purchase-orders/import", status_code=201)
def import_pos_user(body: POImportIn, ctx: Ctx = Depends(require(Perm.MASTERDATA_WRITE)), s: Session = Depends(get_db)):
    return import_pos(s, ctx, body)


# ---------------------------------------------------------------- connections & export jobs (OPUS → ERP)
class ConnectionIn(BaseModel):
    kind: str = Field(pattern="^(mock_erp|webhook)$")
    name: str = Field(min_length=3, max_length=120)
    config: dict = Field(default_factory=dict)
    secret: str = Field(default="", max_length=500)


def _conn_out(c: IntegrationConnection) -> dict:
    return {"id": str(c.id), "kind": c.kind, "name": c.name, "config": c.config, "active": c.active,
            "has_secret": bool(c.secret_enc), "last_success_at": c.last_success_at.isoformat() if c.last_success_at else None,
            "last_error": c.last_error}


@router.get("/integrations/connections")
def list_connections(ctx: Ctx = Depends(require(Perm.INVOICE_READ)), s: Session = Depends(get_db)):
    rows = s.execute(select(IntegrationConnection).where(IntegrationConnection.tenant_id == ctx.tenant_id)
                     .order_by(IntegrationConnection.name)).scalars()
    return [_conn_out(c) for c in rows]


@router.post("/integrations/connections", status_code=201)
def create_connection(body: ConnectionIn, ctx: Ctx = Depends(require(Perm.INTEGRATIONS_MANAGE)), s: Session = Depends(get_db)):
    config = {k: v for k, v in body.config.items() if k in ("url", "fail_first_attempts", "company_code")}
    if body.kind == "webhook":
        if err := adapters.check_outbound_url(str(config.get("url", ""))):
            raise ApiError(422, "invalid_url", err)
        if len(body.secret) < 16:
            raise ApiError(422, "weak_secret", "Webhook signing secret must have at least 16 characters.")
    c = IntegrationConnection(tenant_id=ctx.tenant_id, kind=body.kind, name=body.name, config=config,
                              secret_enc=secrets.encrypt(body.secret))
    s.add(c)
    s.flush()
    audit.record(s, ctx.tenant_id, "connection.created", actor_id=ctx.user_id, actor_name=ctx.name, actor_role=ctx.role,
                 entity_type="connection", entity_id=str(c.id), detail=f"{c.kind}: {c.name}")
    return _conn_out(c)


class ExportIn(BaseModel):
    connection_id: uuid.UUID
    idempotency_key: str = Field(min_length=8, max_length=80)
    invoice_ids: list[str] | None = None


def _job_out(j: ExportJob) -> dict:
    return {"id": str(j.id), "connection_id": str(j.connection_id), "idempotency_key": j.idempotency_key, "status": j.status,
            "attempts": j.attempts, "invoice_ids": j.invoice_ids, "last_error": j.last_error, "result": j.result,
            "created_at": j.created_at.isoformat(), "updated_at": j.updated_at.isoformat()}


def run_job(s: Session, ctx: Ctx, job: ExportJob, client=None) -> ExportJob:
    conn = s.get(IntegrationConnection, job.connection_id)
    invoices = s.execute(select(Invoice).where(Invoice.tenant_id == ctx.tenant_id, Invoice.display_id.in_(job.invoice_ids),
                                               Invoice.status == "approved")).scalars().all()
    if not invoices:
        job.status, job.last_error = "succeeded", ""
        job.result = job.result or {"note": "Nothing left to export."}
        return job
    names = {u.id: u.name for u in s.execute(select(User).where(User.id.in_({i.decided_by for i in invoices if i.decided_by}))).scalars()}
    items = [adapters.item_from_invoice(i, names.get(i.decided_by, "")) for i in invoices]
    adapter = adapters.build(conn.kind, conn.config, secrets.decrypt(conn.secret_enc), client)
    job.attempts += 1
    outcome = adapter.export(str(job.id), items, job.attempts)
    now = datetime.now(timezone.utc)
    job.updated_at = now
    if not outcome.ok:
        conn.last_error = outcome.error[:500]
        job.last_error = outcome.error[:1000]
        dead = not outcome.retryable or job.attempts >= get_settings().export_max_attempts
        job.status = "dead_letter" if dead else "failed"
        audit.record(s, ctx.tenant_id, f"export.{job.status}", actor_id=ctx.user_id, actor_name=ctx.name, actor_role=ctx.role,
                     entity_type="export_job", entity_id=str(job.id), detail=f"Attempt {job.attempts} via {conn.name}: {outcome.error}")
        return job
    for inv in invoices:
        ref = outcome.references.get(inv.display_id)
        if ref:
            workflow.assert_transition(inv.status, "exported")
            inv.status, inv.exported_at, inv.erp_reference = "exported", now, ref
            audit.record(s, ctx.tenant_id, "invoice.exported", actor_id=ctx.user_id, actor_name=ctx.name, actor_role=ctx.role,
                         entity_type="invoice", entity_id=inv.display_id, detail=f"Posted via {conn.name} as {ref} (job {str(job.id)[:8]}).")
    job.result = {"references": outcome.references, "rejected": outcome.rejected}
    job.status = "succeeded" if not outcome.rejected else "failed"
    job.last_error = "; ".join(f"{k}: {v}" for k, v in outcome.rejected.items())[:1000]
    conn.last_success_at, conn.last_error = now, ""
    return job


@router.post("/integrations/export", status_code=201)
def start_export(body: ExportIn, ctx: Ctx = Depends(require(Perm.INVOICE_EXPORT)), s: Session = Depends(get_db)):
    existing = s.execute(select(ExportJob).where(ExportJob.tenant_id == ctx.tenant_id,
                                                 ExportJob.idempotency_key == body.idempotency_key)).scalar_one_or_none()
    if existing:  # idempotent: same key → same job, no double posting
        return _job_out(existing)
    conn = s.execute(select(IntegrationConnection).where(IntegrationConnection.tenant_id == ctx.tenant_id,
                                                         IntegrationConnection.id == body.connection_id)).scalar_one_or_none()
    if not conn or not conn.active:
        raise ApiError(404, "not_found", "Connection not found or inactive.")
    q = select(Invoice.display_id).where(Invoice.tenant_id == ctx.tenant_id, Invoice.status == "approved")
    if body.invoice_ids:
        q = q.where(Invoice.display_id.in_([i.upper() for i in body.invoice_ids]))
    ids = sorted(s.execute(q).scalars())
    if not ids:
        raise ApiError(422, "nothing_to_export", "No approved invoices selected.")
    job = ExportJob(tenant_id=ctx.tenant_id, connection_id=conn.id, idempotency_key=body.idempotency_key, invoice_ids=ids,
                    created_by=ctx.user_id)
    s.add(job)
    s.flush()
    audit.record(s, ctx.tenant_id, "export.started", actor_id=ctx.user_id, actor_name=ctx.name, actor_role=ctx.role,
                 entity_type="export_job", entity_id=str(job.id), detail=f"{len(ids)} invoice(s) via {conn.name}.")
    return _job_out(run_job(s, ctx, job))


@router.get("/integrations/export-jobs")
def list_jobs(ctx: Ctx = Depends(require(Perm.INVOICE_READ)), s: Session = Depends(get_db)):
    rows = s.execute(select(ExportJob).where(ExportJob.tenant_id == ctx.tenant_id).order_by(ExportJob.created_at.desc()).limit(100)).scalars()
    return [_job_out(j) for j in rows]


@router.post("/integrations/export-jobs/{job_id}/retry")
def retry_job(job_id: uuid.UUID, ctx: Ctx = Depends(require(Perm.INVOICE_EXPORT)), s: Session = Depends(get_db)):
    job = s.execute(select(ExportJob).where(ExportJob.tenant_id == ctx.tenant_id, ExportJob.id == job_id)).scalar_one_or_none()
    if not job:
        raise ApiError(404, "not_found", "Export job not found.")
    if job.status not in ("failed", "dead_letter"):
        raise ApiError(409, "invalid_state", "Only failed or dead-lettered jobs can be retried.")
    if job.status == "dead_letter":
        job.attempts = 0  # manual re-drive after the cause was fixed; recorded in audit
        audit.record(s, ctx.tenant_id, "export.redriven", actor_id=ctx.user_id, actor_name=ctx.name, actor_role=ctx.role,
                     entity_type="export_job", entity_id=str(job.id), detail="Dead-lettered job re-driven manually.")
    return _job_out(run_job(s, ctx, job))
