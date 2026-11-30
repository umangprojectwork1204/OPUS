"""Phase 10 — administration: tenant settings, users & roles, audit access and verification."""

import secrets
from decimal import Decimal

from fastapi import APIRouter, Depends, Query
import re

from pydantic import BaseModel, EmailStr, Field, field_validator
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from .. import audit, services
from ..deps import Ctx, get_db, require
from ..errors import ApiError
from ..models import AuditEvent, Membership, User
from ..permissions import ROLE_PERMS, Perm, Role
from ..security import hash_password

router = APIRouter(tags=["admin"])


def _settings_out(ts) -> dict:
    return {"price_tolerance_pct": str(ts.price_tolerance_pct), "qty_tolerance_pct": str(ts.qty_tolerance_pct),
            "approval_threshold_cents": ts.approval_threshold_cents, "low_confidence_pct": ts.low_confidence_pct,
            "require_goods_receipt": ts.require_goods_receipt, "retention_years": ts.retention_years,
            "email_allowed_domains": ts.email_allowed_domains or [], "version": ts.version}


@router.get("/settings")
def get_settings_(ctx: Ctx = Depends(require(Perm.INVOICE_READ)), s: Session = Depends(get_db)):
    return _settings_out(services.tenant_settings(s, ctx.tenant_id))


class SettingsIn(BaseModel):
    price_tolerance_pct: Decimal | None = Field(default=None, ge=0, le=20)
    qty_tolerance_pct: Decimal | None = Field(default=None, ge=0, le=20)
    approval_threshold_cents: int | None = Field(default=None, gt=0, le=10**12)
    low_confidence_pct: int | None = Field(default=None, ge=50, le=99)
    require_goods_receipt: bool | None = None
    retention_years: int | None = Field(default=None, ge=1, le=30)
    email_allowed_domains: list[str] | None = Field(default=None, max_length=50)
    version: int

    @field_validator("email_allowed_domains")
    @classmethod
    def _domains(cls, v: list[str] | None) -> list[str] | None:
        if v is None:
            return v
        out = []
        for d in v:
            d = d.strip().lower().lstrip("@")
            if not re.fullmatch(r"[a-z0-9-]+(\.[a-z0-9-]+)+", d):
                raise ValueError(f"Invalid domain: {d}")
            out.append(d)
        return sorted(set(out))


@router.put("/settings")
def put_settings(body: SettingsIn, ctx: Ctx = Depends(require(Perm.SETTINGS_WRITE)), s: Session = Depends(get_db)):
    ts = services.tenant_settings(s, ctx.tenant_id)
    if body.version != ts.version:
        raise ApiError(409, "conflict", "Settings were changed by someone else. Reload and try again.")
    changes = []
    for k, v in body.model_dump(exclude={"version"}, exclude_none=True).items():
        if getattr(ts, k) != v:
            changes.append(f"{k}: {getattr(ts, k)} → {v}")
            setattr(ts, k, v)
    if changes:
        ts.version += 1
        s.flush()
        s.refresh(ts)
        audit.record(s, ctx.tenant_id, "settings.changed", actor_id=ctx.user_id, actor_name=ctx.name, actor_role=ctx.role,
                     entity_type="settings", detail="; ".join(changes))
    return _settings_out(ts)


@router.get("/roles")
def roles(ctx: Ctx = Depends(require(Perm.INVOICE_READ))):
    return {r.value: sorted(p.value for p in perms) for r, perms in ROLE_PERMS.items()}


@router.get("/users")
def users(ctx: Ctx = Depends(require(Perm.INVOICE_READ)), s: Session = Depends(get_db)):
    rows = s.execute(select(Membership, User).join(User, User.id == Membership.user_id)
                     .where(Membership.tenant_id == ctx.tenant_id).order_by(User.name)).all()
    show_email = ctx.can(Perm.USERS_MANAGE)
    return [{"id": str(u.id), "name": u.name, "email": u.email if show_email else None, "role": m.role, "title": m.title,
             "active": u.is_active} for m, u in rows]


class UserIn(BaseModel):
    email: EmailStr
    name: str = Field(min_length=2, max_length=200)
    role: Role
    title: str = Field(default="", max_length=120)


@router.post("/users", status_code=201)
def invite_user(body: UserIn, ctx: Ctx = Depends(require(Perm.USERS_MANAGE)), s: Session = Depends(get_db)):
    email = body.email.lower()
    user = s.execute(select(User).where(User.email == email)).scalar_one_or_none()
    temp = None
    if not user:
        temp = secrets.token_urlsafe(12) + "Aa1"
        user = User(email=email, name=body.name, password_hash=hash_password(temp))
        s.add(user)
        s.flush()
    if s.execute(select(Membership).where(Membership.tenant_id == ctx.tenant_id, Membership.user_id == user.id)).first():
        raise ApiError(409, "exists", "User is already a member of this organisation.")
    s.add(Membership(tenant_id=ctx.tenant_id, user_id=user.id, role=body.role.value, title=body.title))
    audit.record(s, ctx.tenant_id, "user.invited", actor_id=ctx.user_id, actor_name=ctx.name, actor_role=ctx.role,
                 entity_type="user", entity_id=str(user.id), detail=f"{body.name} as {body.role.value}")
    # In production the temporary password is sent by e-mail, never returned by the API.
    return {"id": str(user.id), "temporary_password": temp}


class RoleIn(BaseModel):
    role: Role


@router.put("/users/{user_id}/role")
def change_role(user_id: str, body: RoleIn, ctx: Ctx = Depends(require(Perm.USERS_MANAGE)), s: Session = Depends(get_db)):
    m = s.execute(select(Membership).where(Membership.tenant_id == ctx.tenant_id, Membership.user_id == user_id)).scalar_one_or_none()
    if not m:
        raise ApiError(404, "not_found", "User not found in this organisation.")
    if str(m.user_id) == str(ctx.user_id):
        raise ApiError(409, "self_change", "You cannot change your own role.")
    old, m.role = m.role, body.role.value
    user = s.get(User, m.user_id)
    user.token_version += 1  # force re-login with new permissions
    audit.record(s, ctx.tenant_id, "user.role_changed", actor_id=ctx.user_id, actor_name=ctx.name, actor_role=ctx.role,
                 entity_type="user", entity_id=str(m.user_id), detail=f"{user.name}: {old} → {m.role}")
    return {"ok": True}


@router.get("/audit")
def audit_log(
    action: str | None = Query(default=None, max_length=60),
    entity_id: str | None = Query(default=None, max_length=64),
    limit: int = Query(default=100, ge=1, le=500),
    before_seq: int | None = None,
    ctx: Ctx = Depends(require(Perm.AUDIT_READ)),
    s: Session = Depends(get_db),
):
    q = select(AuditEvent).where(AuditEvent.tenant_id == ctx.tenant_id)
    if action:
        q = q.where(AuditEvent.action.startswith(action))
    if entity_id:
        q = q.where(AuditEvent.entity_id == entity_id)
    if before_seq:
        q = q.where(AuditEvent.seq < before_seq)
    rows = s.execute(q.order_by(AuditEvent.seq.desc()).limit(limit)).scalars()
    total = s.execute(select(func.count()).select_from(AuditEvent).where(AuditEvent.tenant_id == ctx.tenant_id)).scalar_one()
    return {"total": total, "items": [{"seq": e.seq, "at": e.at.isoformat(), "actor": e.actor_name, "role": e.actor_role,
                                       "action": e.action, "entity_type": e.entity_type, "entity_id": e.entity_id,
                                       "detail": e.detail, "hash": e.hash, "prev_hash": e.prev_hash} for e in rows]}


@router.get("/audit/verify")
def audit_verify(ctx: Ctx = Depends(require(Perm.AUDIT_READ)), s: Session = Depends(get_db)):
    ok, broken, count = audit.verify_chain(s, ctx.tenant_id)
    return {"ok": ok, "broken_at_seq": broken, "events": count, "algorithm": "SHA-256 chain per tenant"}
