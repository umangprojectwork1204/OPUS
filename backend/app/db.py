"""Database engine, sessions and tenant context.

Tenant isolation has two layers:
1. Application layer: every repository query filters by tenant_id (see `scoped`).
2. Database layer (PostgreSQL): row-level security policies compare tenant_id with the
   transaction-local setting `app.tenant_id`, which `tenant_session` sets per request.
   The runtime role is not the table owner, so policies cannot be bypassed by the app.
"""

from collections.abc import Iterator
from contextlib import contextmanager
from uuid import UUID

from sqlalchemy import create_engine, event, select, text
from sqlalchemy.engine import Engine
from sqlalchemy.orm import DeclarativeBase, Session, sessionmaker

from .config import get_settings


class Base(DeclarativeBase):
    pass


_engines: dict[str, Engine] = {}


def get_engine(url: str | None = None) -> Engine:
    url = url or get_settings().database_url
    if url not in _engines:
        kwargs: dict = {"pool_pre_ping": True}
        if url.startswith("sqlite"):
            kwargs["connect_args"] = {"check_same_thread": False}
        engine = create_engine(url, **kwargs)
        if url.startswith("sqlite"):

            @event.listens_for(engine, "connect")
            def _fk_on(dbapi_conn, _):  # pragma: no cover - sqlite only
                dbapi_conn.execute("PRAGMA foreign_keys=ON")

        _engines[url] = engine
    return _engines[url]


def is_postgres(session: Session) -> bool:
    return session.get_bind().dialect.name == "postgresql"


def set_tenant(session: Session, tenant_id: UUID | None) -> None:
    """Bind the current transaction to a tenant for PostgreSQL RLS."""
    if is_postgres(session):
        session.execute(
            text("SELECT set_config('app.tenant_id', :t, true)"),
            {"t": str(tenant_id) if tenant_id else ""},
        )


_factories: dict[str, sessionmaker] = {}


def session_factory(url: str | None = None) -> sessionmaker:
    url = url or get_settings().database_url
    if url not in _factories:
        _factories[url] = sessionmaker(bind=get_engine(url), expire_on_commit=False)
    return _factories[url]


@contextmanager
def tenant_session(tenant_id: UUID | None, url: str | None = None) -> Iterator[Session]:
    session = session_factory(url)()
    try:
        session.begin()
        set_tenant(session, tenant_id)
        yield session
        session.commit()
    except Exception:
        session.rollback()
        raise
    finally:
        session.close()


def scoped(model, tenant_id: UUID):
    """SELECT for a tenant-owned model, always filtered by tenant (application-level isolation)."""
    return select(model).where(model.tenant_id == tenant_id)
