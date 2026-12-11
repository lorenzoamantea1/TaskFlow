"""Password hashing, JWT issuance/validation, refresh-token revocation and
single-use email tokens (stored hashed)."""
from __future__ import annotations

import hashlib
import logging
import secrets
import time
import uuid
from datetime import UTC, datetime, timedelta

import bcrypt
import jwt

from app.core.config import settings

# Re-export: the single utcnow definition lives with the models; existing
# import paths (api/, services/) keep resolving through this module.
from app.models.base import utcnow  # noqa: F401

logger = logging.getLogger("taskflow.security")

ACCESS = "access"
REFRESH = "refresh"
TOKEN_TYPE_VERIFICATION = "verification"
TOKEN_TYPE_PASSWORD_RESET = "password_reset"


class TokenError(Exception):
    """Raised for invalid/expired/revoked JWTs."""


def hash_password(password: str) -> str:
    return bcrypt.hashpw(password.encode("utf-8"), bcrypt.gensalt()).decode("utf-8")


def verify_password(password: str, hashed: str) -> bool:
    try:
        return bcrypt.checkpw(password.encode("utf-8"), hashed.encode("utf-8"))
    except ValueError:
        return False


def _create_token(
    user_id: int, token_type: str, ttl: timedelta, epoch: int | None = None
) -> tuple[str, str, datetime]:
    now_aware = datetime.now(UTC)
    exp_aware = now_aware + ttl
    jti = uuid.uuid4().hex
    payload = {
        "sub": str(user_id),
        "type": token_type,
        "iat": int(now_aware.timestamp()),
        "exp": int(exp_aware.timestamp()),
        "jti": jti,
    }
    if epoch is not None:
        # Refresh tokens carry the user's token_epoch so a password reset can
        # revoke all outstanding sessions at once (see auth_service.refresh).
        payload["epoch"] = epoch
    token = jwt.encode(payload, settings.SECRET_KEY, algorithm="HS256")
    # Return naive UTC expiry to match the naive DateTime columns used in the DB.
    return token, jti, exp_aware.replace(tzinfo=None)


def create_access_token(user_id: int, epoch: int = 0) -> str:
    token, _, _ = _create_token(
        user_id,
        ACCESS,
        timedelta(minutes=settings.ACCESS_TOKEN_EXPIRE_MINUTES),
        epoch=epoch,
    )
    return token


def create_refresh_token(user_id: int, epoch: int = 0) -> tuple[str, str, datetime]:
    """Returns (jwt, jti, expiry)."""
    return _create_token(
        user_id, REFRESH, timedelta(days=settings.REFRESH_TOKEN_EXPIRE_DAYS), epoch=epoch
    )


def decode_token(token: str, expected_type: str) -> dict:
    try:
        claims = jwt.decode(token, settings.SECRET_KEY, algorithms=["HS256"])
    except jwt.PyJWTError as exc:
        raise TokenError(str(exc)) from exc
    if claims.get("type") != expected_type:
        raise TokenError("wrong token type")
    if not claims.get("sub"):
        raise TokenError("missing subject")
    return claims


# ---------------------------------------------------------------------------
# Refresh-token revocation store (Redis when REDIS_URL set, else in-memory)
# ---------------------------------------------------------------------------
# Single-use semantics: consuming a refresh token (rotation) and revoking one
# (logout) write the same marker. Consumption is an atomic SET NX so two
# concurrent replays of a stolen token cannot both win (IMPROVEMENT_PLAN 2.1).
# Redis errors FAIL CLOSED for consumption: a refresh is rejected rather than
# silently double-spendable. The in-memory store is only used when Redis is
# not configured at all (tests / single-process dev), never as an outage
# fallback.
_mem_revoked: dict[str, float] = {}
_redis_client = None


async def _get_redis():
    global _redis_client
    if _redis_client is None:
        import redis.asyncio as aioredis

        _redis_client = aioredis.from_url(settings.REDIS_URL, decode_responses=True, socket_connect_timeout=2)
    return _redis_client


def _purge_memory(now: float) -> None:
    for jti, exp in list(_mem_revoked.items()):
        if exp <= now:
            _mem_revoked.pop(jti, None)


async def close_redis_clients() -> None:
    """Release the module-level Redis client on shutdown (IMPROVEMENT_PLAN 2.8)."""
    global _redis_client
    if _redis_client is not None:
        try:
            await _redis_client.aclose()
        except Exception:  # pragma: no cover - best effort on shutdown
            logger.warning("closing revocation Redis client failed", exc_info=True)
        _redis_client = None


async def consume_refresh_token(jti: str, expires_at_ts: float) -> bool:
    """Atomically mark a refresh token used/revoked.

    Returns True for the single caller that won the race; False means the
    token was already revoked or consumed (replay / double spend). Redis
    errors fail closed (False) with a loud log line.
    """
    now = time.time()
    ttl = max(1, int(expires_at_ts - now))
    key = f"taskflow:revoked:{jti}"
    if settings.REDIS_URL:
        try:
            r = await _get_redis()
            return bool(await r.set(key, "1", nx=True, ex=ttl))
        except Exception:
            logger.error(
                "refresh revocation store unreachable — rejecting refresh (fail closed)",
                exc_info=True,
            )
            return False
    _purge_memory(now)
    if jti in _mem_revoked:
        return False
    _mem_revoked[jti] = expires_at_ts
    return True


async def revoke_refresh_token(jti: str, expires_at_ts: float) -> None:
    """Idempotent revocation marker (logout path)."""
    now = time.time()
    ttl = max(1, int(expires_at_ts - now))
    if settings.REDIS_URL:
        try:
            r = await _get_redis()
            await r.setex(f"taskflow:revoked:{jti}", ttl, "1")
            return
        except Exception:
            # Logout also bumps the user's token_epoch (see auth_service), so
            # an unreachable revocation store still cannot be replayed beyond
            # the access-token TTL. Log loudly rather than swallow (2.1).
            logger.error("revocation store unreachable — logout not revoked server-side", exc_info=True)
            return
    _purge_memory(now)
    _mem_revoked[jti] = expires_at_ts


# ---------------------------------------------------------------------------
# Single-use email tokens (verification / password reset), stored hashed
# ---------------------------------------------------------------------------
def generate_email_token() -> tuple[str, str]:
    """Returns (raw_token, sha256_hash_hex)."""
    raw = secrets.token_urlsafe(32)
    return raw, hash_email_token(raw)


def hash_email_token(raw: str) -> str:
    return hashlib.sha256(raw.encode("utf-8")).hexdigest()
