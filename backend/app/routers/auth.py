"""Phase 2 — authentication, sessions and organisation selection."""

import time
import uuid
from collections import defaultdict, deque
from datetime import datetime, timedelta, timezone

from fastapi import APIRouter, Depends, Request
from pydantic import BaseModel, EmailStr, Field
from sqlalchemy import select

from .. import audit
from ..config import get_settings
from ..db import tenant_session
from ..deps import Ctx, get_ctx
from ..errors import ApiError
from ..models import Membership, Tenant, User
from ..permissions import ROLE_PERMS, Role
from ..security import create_access_token, hash_password, validate_password_policy, verify_password

router = APIRouter(prefix="/auth", tags=["auth"])

_ip_attempts: dict[str, deque] = defaultdict(deque)
IP_WINDOW_S, IP_MAX = 300, 30


def _ip_limited(ip: str) -> bool:
    now = time.monotonic()
    q = _ip_attempts[ip]
    while q and now - q[0] > IP_WINDOW_S:
        q.popleft()
    q.append(now)
    return len(q) > IP_MAX


class LoginIn(BaseModel):
    email: EmailStr
    password: str = Field(min_length=1, max_length=200)
    tenant: str | None = Field(default=None, description="Organisation slug; defaults to the first membership")


class MembershipOut(BaseModel):
    tenant_id: uuid.UUID
    tenant_slug: str
    tenant_name: str
    role: str


class SessionOut(BaseModel):
    access_token: str
    token_type: str = "bearer"  # noqa: S105 - OAuth token type, not a secret
    expires_in: int
    user: dict
    tenant: MembershipOut
    permissions: list[str]
    memberships: list[MembershipOut]


def _memberships(s, user_id: uuid.UUID) -> list[MembershipOut]:
    rows = s.execute(
        select(Membership, Tenant).join(Tenant, Tenant.id == Membership.tenant_id)
        .where(Membership.user_id == user_id).order_by(Tenant.name)
    ).all()
    return [MembershipOut(tenant_id=t.id, tenant_slug=t.slug, tenant_name=t.name, role=m.role) for m, t in rows]


def _session(user: User, chosen: MembershipOut, all_m: list[MembershipOut]) -> SessionOut:
    return SessionOut(
        access_token=create_access_token(user.id, chosen.tenant_id, chosen.role, user.token_version),
        expires_in=get_settings().access_token_minutes * 60,
        user={"id": str(user.id), "email": user.email, "name": user.name, "locale": user.locale},
        tenant=chosen,
        permissions=sorted(p.value for p in ROLE_PERMS[Role(chosen.role)]),
        memberships=all_m,
    )


@router.post("/login", response_model=SessionOut)
def login(body: LoginIn, request: Request):
    s_cfg = get_settings()
    ip = request.client.host if request.client else "unknown"
    if _ip_limited(ip):
        raise ApiError(429, "rate_limited", "Too many sign-in attempts. Please wait a few minutes.")
    generic = ApiError(401, "invalid_credentials", "E-mail or password is incorrect.")
    now = datetime.now(timezone.utc)
    with tenant_session(None) as s:
        user = s.execute(select(User).where(User.email == body.email.lower())).scalar_one_or_none()
        if user and user.locked_until and user.locked_until.replace(tzinfo=user.locked_until.tzinfo or timezone.utc) > now:
            raise ApiError(423, "account_locked", "Account temporarily locked after repeated failed sign-ins. Try again later.")
        if not verify_password(body.password, user.password_hash if user else None) or not user or not user.is_active:
            if user:
                user.failed_logins += 1
                locked = user.failed_logins >= s_cfg.login_max_failures
                if locked:
                    user.locked_until = now + timedelta(minutes=s_cfg.login_lock_minutes)
                    user.failed_logins = 0
                for m in _memberships(s, user.id)[:1]:  # one tenant per transaction (RLS)
                    audit.record(s, m.tenant_id, "auth.account_locked" if locked else "auth.login_failed",
                                 actor_id=user.id, actor_name=user.name, actor_role=m.role, entity_type="user",
                                 entity_id=str(user.id), detail=f"Failed sign-in from {ip}.")
                s.commit()
            raise generic
        all_m = _memberships(s, user.id)
        if not all_m:
            raise ApiError(403, "no_membership", "Your account is not assigned to any organisation.")
        chosen = next((m for m in all_m if m.tenant_slug == body.tenant), None) if body.tenant else all_m[0]
        if chosen is None:
            raise ApiError(403, "no_membership", "You are not a member of that organisation.")
        user.failed_logins = 0
        user.locked_until = None
        audit.record(s, chosen.tenant_id, "auth.login", actor_id=user.id, actor_name=user.name, actor_role=chosen.role,
                     entity_type="user", entity_id=str(user.id), detail=f"Signed in from {ip}.",
                     correlation_id=getattr(request.state, "correlation_id", ""))
        return _session(user, chosen, all_m)


@router.get("/me")
def me(ctx: Ctx = Depends(get_ctx)):
    return {"user_id": str(ctx.user_id), "name": ctx.name, "email": ctx.email, "tenant_id": str(ctx.tenant_id),
            "role": ctx.role, "permissions": sorted(p.value for p in ROLE_PERMS[Role(ctx.role)])}


class SwitchIn(BaseModel):
    tenant: str


@router.post("/switch-tenant", response_model=SessionOut)
def switch_tenant(body: SwitchIn, ctx: Ctx = Depends(get_ctx)):
    with tenant_session(None) as s:
        user = s.get(User, ctx.user_id)
        all_m = _memberships(s, ctx.user_id)
        chosen = next((m for m in all_m if m.tenant_slug == body.tenant), None)
        if not chosen:
            raise ApiError(403, "no_membership", "You are not a member of that organisation.")
        audit.record(s, chosen.tenant_id, "auth.tenant_switched", actor_id=user.id, actor_name=user.name, actor_role=chosen.role)
        return _session(user, chosen, all_m)


@router.post("/logout-all", status_code=204)
def logout_all(ctx: Ctx = Depends(get_ctx)):
    """Revokes every token of the user by bumping the token version."""
    with tenant_session(ctx.tenant_id) as s:
        user = s.get(User, ctx.user_id)
        user.token_version += 1
        audit.record(s, ctx.tenant_id, "auth.sessions_revoked", actor_id=ctx.user_id, actor_name=ctx.name, actor_role=ctx.role)


class PasswordIn(BaseModel):
    current_password: str
    new_password: str = Field(max_length=200)


@router.post("/change-password", status_code=204)
def change_password(body: PasswordIn, ctx: Ctx = Depends(get_ctx)):
    if msg := validate_password_policy(body.new_password):
        raise ApiError(422, "weak_password", msg)
    with tenant_session(ctx.tenant_id) as s:
        user = s.get(User, ctx.user_id)
        if not verify_password(body.current_password, user.password_hash):
            raise ApiError(401, "invalid_credentials", "Current password is incorrect.")
        user.password_hash = hash_password(body.new_password)
        user.token_version += 1
        audit.record(s, ctx.tenant_id, "auth.password_changed", actor_id=ctx.user_id, actor_name=ctx.name, actor_role=ctx.role)
