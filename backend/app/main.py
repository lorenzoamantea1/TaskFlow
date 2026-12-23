"""TaskFlow API application assembly."""
from __future__ import annotations

import logging
import math
from contextlib import asynccontextmanager
from pathlib import Path
from typing import Any
from urllib.parse import quote_plus

from fastapi import FastAPI, HTTPException, Request
from fastapi.encoders import jsonable_encoder
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.openapi.docs import get_swagger_ui_html
from fastapi.responses import HTMLResponse, JSONResponse
from sqlalchemy import text
from sqlalchemy.exc import IntegrityError

from app.api import (
    activity,
    admin,
    analytics,
    attachments,
    auth,
    comments,
    notifications,
    projects,
    tags,
    tasks,
    teams,
    ws,
)
from app.core.config import settings
from app.core.database import engine, shutdown_outbox
from app.core.log_sanitizing import install_log_scrubbing
from app.core.security import ACCESS, TokenError, decode_token
from app.middleware import RateLimitMiddleware, RequestLogMiddleware, SecurityHeadersMiddleware
from app.services.attachment_service import MAX_SIZE as _ATTACHMENT_MAX_SIZE

logging.basicConfig(level=logging.DEBUG if settings.DEBUG else logging.INFO)
logger = logging.getLogger("taskflow")

# Redact `token=…` (WS credentials ride in the query string) from any log
# record uvicorn or a library might emit.
install_log_scrubbing()


@asynccontextmanager
async def lifespan(app: FastAPI):
    Path(settings.MEDIA_DIR).mkdir(parents=True, exist_ok=True)
    logger.info("TaskFlow API starting (DEBUG=%s)", settings.DEBUG)
    if settings.DEBUG:
        # audit-7 F2: DEBUG mode returns raw password-reset / verification
        # tokens in API responses (the test suites rely on it). That is an
        # unauthenticated account-takeover vector if ever enabled in
        # production — make the exposure impossible to miss at startup.
        logger.warning(
            "DEBUG mode is ON: forgot-password and resend-verification "
            "responses include raw reset/verification tokens. Never run "
            "with DEBUG=true in production (docs/DEPLOYMENT.md)."
        )
    # Background deadline/overdue notification scan for ALL users
    # (IMPROVEMENT_PLAN 2.3). The notifications list endpoint is read-only
    # (DEVIATIONS #1), so the scheduled sweep is the only scan path.
    from app.core.database import SessionLocal
    from app.services.admin_service import ensure_admin
    from app.services.notification_scheduler import start_scheduler, stop_scheduler

    # Seeded platform admin (idempotent): the first boot creates the
    # administration account, later boots only repair its flag.
    async with SessionLocal() as session:
        await ensure_admin(session)
        await session.commit()

    start_scheduler()
    yield
    # Graceful shutdown: stop the scheduler first (its shutdown callback runs
    # at the next await point; any in-flight scan is cancelled — the scan is
    # idempotent, so nothing is lost), then stop fanning out WS events, close
    # live sockets, and release the connection pool.
    stop_scheduler()
    await shutdown_outbox()
    from app.services.ws_manager import manager

    await manager.close_all()
    # Module-level Redis clients (revocation store, rate-limit buckets) are
    # otherwise never closed (IMPROVEMENT_PLAN 2.8).
    from app.core.security import close_redis_clients
    from app.middleware.rate_limit import close_rate_limit_redis

    await close_redis_clients()
    await close_rate_limit_redis()
    await engine.dispose()
    logger.info("TaskFlow API stopped")


# audit-7 F1: hard request-body cap at the ASGI level. FastAPI's
# max_body_size wraps `receive` and counts STREAMED bytes, so even a
# chunked multi-GB multipart body is cut off (413) before Starlette's
# parser spools it to disk — the in-handler 413 in _stream_to_temp alone
# fired only after the whole body had already been written to a temp
# file. Sized for the largest legitimate body: one 10 MiB attachment +
# multipart envelope + margin. Derived from the upload cap so the two
# can't drift apart.
_MAX_REQUEST_BODY_BYTES = _ATTACHMENT_MAX_SIZE + 1024 * 1024

app = FastAPI(
    title="TaskFlow API",
    version="1.0.0",
    lifespan=lifespan,
    max_body_size=_MAX_REQUEST_BODY_BYTES,
    # The docs routes are re-declared below with an auth gate (pentest
    # 2026-12-22 F1); the FastAPI defaults would hand the full spec and
    # Swagger UI to anonymous callers.
    docs_url=None,
    redoc_url=None,
    openapi_url=None,
)

# Middleware order — added later = runs first (outermost). Desired execution:
#   CORS → request log → security headers → rate limit → app
# so that even rate-limited (429) and error responses carry CORS + security
# headers and appear in the request log.
app.add_middleware(RateLimitMiddleware)
app.add_middleware(SecurityHeadersMiddleware)
app.add_middleware(RequestLogMiddleware)
if settings.cors_origins_list:
    app.add_middleware(
        CORSMiddleware,
        allow_origins=settings.cors_origins_list,
        allow_origin_regex=settings.cors_origin_regex,
        # The refresh token rides an httpOnly cookie (pentest #386), so
        # cross-origin fetches carry credentials; origins stay explicit
        # (no wildcard) which keeps the combination safe.
        allow_credentials=True,
        allow_methods=["*"],
        allow_headers=["*"],
    )

app.include_router(auth.router, prefix="/api")
app.include_router(projects.router, prefix="/api")
app.include_router(tasks.router, prefix="/api")
app.include_router(teams.router, prefix="/api")
app.include_router(comments.router, prefix="/api")
app.include_router(notifications.router, prefix="/api")
app.include_router(attachments.router, prefix="/api")
app.include_router(analytics.router, prefix="/api")
app.include_router(activity.router, prefix="/api")
app.include_router(admin.router, prefix="/api")
app.include_router(tags.router, prefix="/api")
app.include_router(ws.router)


# Pentest 2026-12-22 F1: /docs and /openapi.json disclose the full route
# matrix and every schema. Open in DEBUG (dev/test); behind a bearer token
# otherwise. The token may ride in the Authorization header or in
# `?token=` — the WS query-param precedent — and /docs embeds it in its
# spec URL so Swagger UI still loads the spec behind the gate.
_DOCS_DENIED = HTTPException(
    status_code=401,
    detail="API docs need a bearer token (Authorization header or ?token=)",
)


def _docs_token(request: Request) -> str | None:
    header = request.headers.get("authorization") or ""
    if header[:7].lower() == "bearer ":
        return header[7:].strip() or None
    return request.query_params.get("token")


def _require_docs_token(request: Request) -> str | None:
    """The token to embed in the spec URL; None when docs are open (DEBUG)."""
    token = _docs_token(request)
    if settings.DEBUG:
        return token
    if token is None:
        raise _DOCS_DENIED
    try:
        decode_token(token, ACCESS)
    except TokenError as err:
        raise HTTPException(status_code=401, detail="Invalid or expired token") from err
    return token


@app.get("/openapi.json", include_in_schema=False)
async def openapi_json(request: Request) -> JSONResponse:
    _require_docs_token(request)
    return JSONResponse(app.openapi())


@app.get("/docs", include_in_schema=False)
async def swagger_docs(request: Request) -> HTMLResponse:
    token = _require_docs_token(request)
    spec_url = "/openapi.json" + (f"?token={quote_plus(token)}" if token else "")
    return get_swagger_ui_html(openapi_url=spec_url, title="TaskFlow API")


@app.get("/api/health")
async def health():
    """Liveness + readiness probe.

    Checks the database (SELECT 1) so orchestrators do not mark the backend
    healthy — and route traffic to it — while Postgres is unreachable. Redis
    is intentionally NOT probed: the app degrades gracefully without it.
    """
    try:
        async with engine.connect() as conn:
            await conn.execute(text("SELECT 1"))
    except Exception:
        logger.warning("health probe: database unreachable", exc_info=True)
        return JSONResponse(status_code=503, content={"ok": False, "detail": "database unreachable"})
    return {"ok": True}


def _finite_safe(value: Any) -> Any:
    """Replace non-finite floats with readable strings so error bodies stay
    JSON-serializable (json.dumps rejects NaN/Infinity with a ValueError)."""
    if isinstance(value, float) and not math.isfinite(value):
        return repr(value)
    if isinstance(value, dict):
        return {k: _finite_safe(v) for k, v in value.items()}
    if isinstance(value, (list, tuple)):
        return [_finite_safe(v) for v in value]
    return value


@app.exception_handler(RequestValidationError)
async def validation_exception_handler(request: Request, exc: RequestValidationError):
    # Default FastAPI behavior echoes the rejected input back in the 422 body;
    # a raw NaN/Infinity literal would crash JSON rendering (ValueError → 500).
    return JSONResponse(
        status_code=422,
        content={"detail": jsonable_encoder([_finite_safe(e) for e in exc.errors()])},
    )


@app.exception_handler(IntegrityError)
async def integrity_error_handler(request: Request, exc: IntegrityError):
    logger.warning("IntegrityError on %s %s: %s", request.method, request.url.path, exc)
    return JSONResponse(status_code=409, content={"detail": "Resource conflict"})


@app.exception_handler(Exception)
async def unhandled_exception_handler(request: Request, exc: Exception):
    logger.exception("Unhandled error on %s %s", request.method, request.url.path)
    return JSONResponse(status_code=500, content={"detail": "Internal server error"})