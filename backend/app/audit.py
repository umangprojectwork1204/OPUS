"""Append-only, tamper-evident audit trail (SHA-256 hash chain per tenant)."""

import hashlib
import uuid
from datetime import datetime, timezone

from sqlalchemy import select, text
from sqlalchemy.orm import Session

from .db import is_postgres
from .models import AuditEvent, Tenant

GENESIS = "0" * 64


def _utc(dt: datetime) -> datetime:
    return dt.replace(tzinfo=timezone.utc) if dt.tzinfo is None else dt.astimezone(timezone.utc)


def _payload(e: AuditEvent) -> str:
    return "|".join(
        [
            str(e.tenant_id),
            str(e.seq),
            _utc(e.at).isoformat(timespec="microseconds"),
            str(e.actor_id or ""),
            e.actor_role,
            e.action,
            e.entity_type,
            e.entity_id,
            e.detail,
            e.prev_hash,
        ]
    )


def compute_hash(e: AuditEvent) -> str:
    return hashlib.sha256(_payload(e).encode()).hexdigest()


def _ensure_tenant(session: Session, tenant_id: uuid.UUID) -> None:
    """Auth flows start without a tenant; bind it once. Never allow writing into another tenant's chain."""
    if not is_postgres(session):
        return
    current = session.execute(text("SELECT current_setting('app.tenant_id', true)")).scalar() or ""
    if not current:
        session.execute(text("SELECT set_config('app.tenant_id', :t, true)"), {"t": str(tenant_id)})
    elif current != str(tenant_id):
        raise PermissionError("Audit write for a different tenant than the bound session.")


def record(
    session: Session,
    tenant_id: uuid.UUID,
    action: str,
    *,
    actor_id: uuid.UUID | None = None,
    actor_name: str = "OPUS system",
    actor_role: str = "system",
    entity_type: str = "",
    entity_id: str = "",
    detail: str = "",
    correlation_id: str = "",
    at: datetime | None = None,
) -> AuditEvent:
    _ensure_tenant(session, tenant_id)
    # Serialise appends per tenant so the chain cannot fork under concurrency.
    lock = select(Tenant.id).where(Tenant.id == tenant_id)
    if is_postgres(session):
        lock = lock.with_for_update()
    session.execute(lock)
    last = session.execute(
        select(AuditEvent).where(AuditEvent.tenant_id == tenant_id).order_by(AuditEvent.seq.desc()).limit(1)
    ).scalar_one_or_none()
    ev = AuditEvent(
        id=uuid.uuid4(),
        tenant_id=tenant_id,
        seq=(last.seq + 1) if last else 1,
        at=at or datetime.now(timezone.utc),
        actor_id=actor_id,
        actor_name=actor_name,
        actor_role=actor_role,
        action=action,
        entity_type=entity_type,
        entity_id=entity_id,
        detail=detail[:4000],
        correlation_id=correlation_id,
        prev_hash=last.hash if last else GENESIS,
        hash="",
    )
    ev.hash = compute_hash(ev)
    session.add(ev)
    session.flush()
    return ev


def verify_chain(session: Session, tenant_id: uuid.UUID) -> tuple[bool, int | None, int]:
    """Returns (ok, first_broken_seq, count)."""
    prev = GENESIS
    count = 0
    events = session.execute(
        select(AuditEvent).where(AuditEvent.tenant_id == tenant_id).order_by(AuditEvent.seq)
    ).scalars()
    for e in events:
        count += 1
        if e.prev_hash != prev or compute_hash(e) != e.hash or e.seq != count:
            return False, e.seq, count
        prev = e.hash
    return True, None, count
