"""FastAPI dependencies: authenticated context, tenant-bound DB session, permission guards."""

import uuid
from collections.abc import Iterator
from dataclasses import dataclass

import jwt
from fastapi import Depends, Request
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from sqlalchemy import select
from sqlalchemy.orm import Session

from .db import session_factory, tenant_session
from .errors import ApiError
from .models import Membership, User
from .permissions import Perm, has_perm
from .security import decode_access_token

bearer = HTTPBearer(auto_error=False)


@dataclass(frozen=True)
class Ctx:
    user_id: uuid.UUID
    tenant_id: uuid.UUID
    role: str
    name: str
    email: str
    correlation_id: str = ""

    def can(self, perm: Perm) -> bool:
        return has_perm(self.role, perm)


def get_ctx(request: Request, creds: HTTPAuthorizationCredentials | None = Depends(bearer)) -> Ctx:
    if creds is None or creds.scheme.lower() != "bearer":
        raise ApiError(401, "unauthenticated", "Sign in required.")
    try:
        claims = decode_access_token(creds.credentials)
        user_id, tenant_id = uuid.UUID(claims["sub"]), uuid.UUID(claims["tid"])
    except (jwt.PyJWTError, ValueError, KeyError):
        raise ApiError(401, "invalid_token", "Session is invalid or expired. Please sign in again.")
    # Identity tables are not tenant-scoped; verify the user and membership are still valid (revocation).
    with session_factory()() as s:
        user = s.get(User, user_id)
        if not user or not user.is_active or user.token_version != claims.get("tv"):
            raise ApiError(401, "invalid_token", "Session has been revoked. Please sign in again.")
        m = s.execute(
            select(Membership).where(Membership.user_id == user_id, Membership.tenant_id == tenant_id)
        ).scalar_one_or_none()
        if not m:
            raise ApiError(403, "no_membership", "You no longer have access to this organisation.")
        return Ctx(user.id, tenant_id, m.role, user.name, user.email, getattr(request.state, "correlation_id", ""))


def get_db(ctx: Ctx = Depends(get_ctx)) -> Iterator[Session]:
    with tenant_session(ctx.tenant_id) as s:
        yield s


def require(perm: Perm):
    def dep(ctx: Ctx = Depends(get_ctx)) -> Ctx:
        if not ctx.can(perm):
            raise ApiError(403, "forbidden", f"Your role ({ctx.role}) is not allowed to perform this action.")
        return ctx

    return dep
