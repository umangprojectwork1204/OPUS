from fastapi import Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from sqlalchemy.orm.exc import StaleDataError


class ApiError(Exception):
    def __init__(self, status: int, code: str, message: str, details: dict | None = None):
        self.status, self.code, self.message, self.details = status, code, message, details or {}


def _body(request: Request, code: str, message: str, details: dict | None = None) -> dict:
    return {"error": {"code": code, "message": message, "details": details or {},
                      "correlation_id": getattr(request.state, "correlation_id", "")}}


def install(app) -> None:
    @app.exception_handler(ApiError)
    async def _api(request: Request, exc: ApiError):
        return JSONResponse(_body(request, exc.code, exc.message, exc.details), status_code=exc.status)

    @app.exception_handler(RequestValidationError)
    async def _validation(request: Request, exc: RequestValidationError):
        errs = [{"field": ".".join(str(p) for p in e["loc"][1:]), "message": e["msg"]} for e in exc.errors()]
        return JSONResponse(_body(request, "validation_error", "Request validation failed.", {"fields": errs}), status_code=422)

    @app.exception_handler(StaleDataError)
    async def _stale(request: Request, exc: StaleDataError):
        return JSONResponse(_body(request, "conflict", "The record was changed by someone else. Reload and try again."), status_code=409)

    @app.exception_handler(Exception)
    async def _unhandled(request: Request, exc: Exception):  # never leak internals
        import logging

        logging.getLogger("opus").exception("Unhandled error", extra={"correlation_id": getattr(request.state, "correlation_id", "")})
        return JSONResponse(_body(request, "internal_error", "Something went wrong. Please try again."), status_code=500)
