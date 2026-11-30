"""OPUS API application factory."""

import logging
import re
import uuid

from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from sqlalchemy import text

from . import errors
from .config import get_settings
from .db import get_engine
from .routers import admin, ai, analytics, auth, integrations, invoices, masterdata

logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s %(message)s")
_RID = re.compile(r"^[A-Za-z0-9\-]{8,64}$")


def create_app() -> FastAPI:
    s = get_settings()
    app = FastAPI(
        title="OPUS API",
        version="0.2.0",
        description="Invoice intake, deterministic validation, three-way matching, human approvals and audit. "
                    "Independent project — not affiliated with any ERP vendor; no compliance certification claimed.",
        docs_url=None if s.is_production() else "/docs",
        redoc_url=None,
    )
    errors.install(app)
    app.add_middleware(CORSMiddleware, allow_origins=s.cors_origins, allow_credentials=False,
                       allow_methods=["GET", "POST", "PUT", "PATCH"], allow_headers=["Authorization", "Content-Type", "X-Request-ID", "X-API-Key", "Idempotency-Key"],
                       expose_headers=["X-Request-ID", "Content-Disposition"])

    @app.middleware("http")
    async def context(request: Request, call_next):
        rid = request.headers.get("X-Request-ID", "")
        request.state.correlation_id = rid if _RID.match(rid) else uuid.uuid4().hex
        response = await call_next(request)
        response.headers["X-Request-ID"] = request.state.correlation_id
        response.headers["X-Content-Type-Options"] = "nosniff"
        response.headers["X-Frame-Options"] = "DENY"
        response.headers["Referrer-Policy"] = "no-referrer"
        response.headers["Cache-Control"] = "no-store"
        return response

    api = "/api/v1"
    for r in (auth.router, invoices.router, masterdata.router, admin.router, analytics.router, ai.router, integrations.router):
        app.include_router(r, prefix=api)

    @app.get("/health", tags=["ops"])
    def health():
        db_ok = True
        try:
            with get_engine().connect() as c:
                c.execute(text("SELECT 1"))
        except Exception:
            db_ok = False
        return {"status": "ok" if db_ok else "degraded", "database": db_ok, "version": app.version}

    return app


app = create_app()
