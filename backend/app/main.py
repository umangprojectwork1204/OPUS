"""OPUS API application factory."""

import hmac
import logging
import re
import time
import uuid

from fastapi import FastAPI, Request
from fastapi.responses import PlainTextResponse
from fastapi.middleware.cors import CORSMiddleware
from sqlalchemy import text

from . import errors
from .config import get_settings
from .db import get_engine
from .observability import METRICS, configure_logging
from .routers import admin, ai, analytics, auth, integrations, invoices, masterdata

_RID = re.compile(r"^[A-Za-z0-9\-]{8,64}$")


def create_app() -> FastAPI:
    s = get_settings()
    configure_logging(s.log_format)
    access = logging.getLogger("opus.access")
    app = FastAPI(
        title="OPUS API",
        version="0.3.0",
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
        started = time.perf_counter()
        response = await call_next(request)
        elapsed = time.perf_counter() - started
        route = getattr(request.scope.get("route"), "path", "unmatched")  # template, never raw IDs
        METRICS.observe(request.method, route, response.status_code, elapsed)
        access.info("%s %s %s %.1fms", request.method, route, response.status_code, elapsed * 1000,
                    extra={"correlation_id": request.state.correlation_id, "method": request.method, "route": route,
                           "status": response.status_code, "duration_ms": round(elapsed * 1000, 1)})
        response.headers["X-Request-ID"] = request.state.correlation_id
        response.headers["X-Content-Type-Options"] = "nosniff"
        response.headers["X-Frame-Options"] = "DENY"
        response.headers["Referrer-Policy"] = "no-referrer"
        response.headers["Cache-Control"] = "no-store"
        return response

    api = "/api/v1"
    for r in (auth.router, invoices.router, masterdata.router, admin.router, analytics.router, ai.router, integrations.router):
        app.include_router(r, prefix=api)

    @app.get("/metrics", tags=["ops"], response_class=PlainTextResponse)
    def metrics(request: Request):
        token = s.metrics_token
        if token and not hmac.compare_digest(request.headers.get("Authorization", ""), f"Bearer {token}"):
            return PlainTextResponse("unauthorized\n", status_code=401)
        return METRICS.render()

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
