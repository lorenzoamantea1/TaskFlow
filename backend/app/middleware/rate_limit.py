"""Fixed-window rate limiting: 10 req/min/IP on auth endpoints,
120 req/min/user on write endpoints, 600 req/min/user on read endpoints
(audit-7 F6). Redis-backed when REDIS_URL is set, otherwise in-memory."""
from __future__ import annotations

import json
import logging
import time

from starlette.types import ASGIApp, Receive, Scope, Send

from app.core.config import settings
from app.core.security import TokenError, decode_token

logger = logging.getLogger("taskflow.rate_limit")

WRITE_METHODS = {"POST", "PUT", "PATCH", "DELETE"}
_redis_client = None
_buckets: dict[str, tuple[int, int]] = {}  # key -> (window_ts, count)
_last_fallback_log = 0.0


def _window() -> int:
    return int(time.time()) // 60


async def _redis():
    global _redis_client
    if _redis_client is None:
        import redis.asyncio as aioredis

        _redis_client = aioredis.from_url(settings.REDIS_URL, socket_connect_timeout=2)
    return _redis_client


async def close_rate_limit_redis() -> None:
    """Release the module-level bucket client on shutdown (IMPROVEMENT_PLAN 2.8)."""
    global _redis_client
    if _redis_client is not None:
        try:
            await _redis_client.aclose()
        except Exception:  # pragma: no cover - best effort on shutdown
            logger.warning("closing rate-limit Redis client failed", exc_info=True)
        _redis_client = None


async def _hit(bucket: str, key: str, limit: int) -> bool:
    """Return True when the request is allowed."""
    win = _window()
    if settings.REDIS_URL:
        try:
            r = await _redis()
            rkey = f"taskflow:rl:{bucket}:{key}:{win}"
            pipe = r.pipeline()
            pipe.incr(rkey)
            pipe.expire(rkey, 70)
            count = (await pipe.execute())[0]
            return int(count) <= limit
        except Exception:
            _log_redis_fallback()  # fall through to in-memory buckets
    ck = f"{bucket}:{key}:{win}"
    if len(_buckets) > 20000:  # basic pruning
        for k in [k for k, (w, _) in _buckets.items() if w != win]:
            _buckets.pop(k, None)
    w, c = _buckets.get(ck, (win, 0))
    _buckets[ck] = (w, c + 1)
    return c + 1 <= limit


def _log_redis_fallback() -> None:
    """Redis is configured but unreachable: log the fail-open fallback at most
    once a minute. The buckets stay per-worker in that mode, so an outage that
    silently disables cross-worker write limits must be visible in the logs
    (the refresh-token store fails CLOSED for comparison, security.py)."""
    global _last_fallback_log
    now = time.monotonic()
    if now - _last_fallback_log >= 60:
        _last_fallback_log = now
        logger.warning(
            "rate-limit Redis unreachable; falling back to per-worker in-memory buckets"
        )


def _client_ip(scope: Scope) -> str:
    client = scope.get("client")
    return client[0] if client else "unknown"


def _user_from_headers(scope: Scope) -> str | None:
    for name, value in scope.get("headers", []):
        if name.lower() == b"authorization":
            try:
                scheme, _, token = value.decode().partition(" ")
                if scheme.lower() == "bearer":
                    claims = decode_token(token.strip(), "access")
                    return claims["sub"]
            except TokenError:
                return None
    return None


class RateLimitMiddleware:
    def __init__(self, app: ASGIApp) -> None:
        self.app = app

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] != "http":
            await self.app(scope, receive, send)
            return

        method = scope["method"]
        path = scope["path"]
        bucket: str | None = None
        key: str | None = None
        limit = 0

        if path.startswith("/api/auth") and method == "POST":
            bucket, key, limit = "auth", _client_ip(scope), settings.RATE_LIMIT_AUTH_PER_MIN
        elif method in WRITE_METHODS and path.startswith("/api/"):
            bucket = "write"
            key = _user_from_headers(scope) or f"ip:{_client_ip(scope)}"
            limit = settings.RATE_LIMIT_WRITE_PER_MIN
        elif (
            method == "GET"
            and path.startswith("/api/")
            and path != "/api/health"  # ops probe stays free
        ):
            bucket = "read"
            key = _user_from_headers(scope) or f"ip:{_client_ip(scope)}"
            limit = settings.RATE_LIMIT_READ_PER_MIN

        if bucket is not None and key is not None:
            allowed = await _hit(bucket, key, limit)
            if not allowed:
                body = json.dumps({"detail": "Rate limit exceeded, try again later"}).encode()
                # Fixed 60 s windows: tell the client when the window rolls over.
                retry_after = max(1, 60 - int(time.time()) % 60)
                await send(
                    {
                        "type": "http.response.start",
                        "status": 429,
                        "headers": [
                            (b"content-type", b"application/json"),
                            (b"content-length", str(len(body)).encode()),
                            (b"retry-after", str(retry_after).encode()),
                        ],
                    }
                )
                await send({"type": "http.response.body", "body": body})
                return

        await self.app(scope, receive, send)
