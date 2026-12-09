"""Password hashing, JWT issuance/validation, refresh-token revocation and
single-use email tokens (stored hashed)."""
from __future__ import annotations

import hashlib
import secrets
import time
import uuid
from datetime import datetime, timedelta, timezone

import bcrypt
import jwt  # noqa: F401  (used in _create_token/decode_token)

from app.core.config import settings

ACCESS = "access"
REFRESH = "refresh"
TOKEN_TYPE_VERIFICATION = "verification"
TOKEN_TYPE_PASSWORD_RESET = "password_reset"


class TokenError(Exception):
    """Raised for invalid/expired/revoked JWTs."""


def utcnow() -> datetime:
    """Naive UTC now (portable across SQLite/Postgres)."""
    return datetime.now(timezone.utc).replace(tzinfo=None)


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
    now_aware = datetime.now(timezone.utc)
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


def create_access_token(user_id: int) -> str:
    token, _, _ = _create_token(user_id, ACCESS, timedelta(minutes=settings.ACCESS_TOKEN_EXPIRE_MINUTES))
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


async def revoke_refresh_token(jti: str, expires_at_ts: float) -> None:
    now = time.time()
    ttl = max(1, int(expires_at_ts - now))
    if settings.REDIS_URL:
        try:
            r = await _get_redis()
            await r.setex(f"taskflow:revoked:{jti}", ttl, "1")
            return
        except Exception:  # pragma: no cover - fall back to memory on redis failure
            pass
    _purge_memory(now)
    _mem_revoked[jti] = expires_at_ts


async def is_refresh_revoked(jti: str) -> bool:
    if settings.REDIS_URL:
        try:
            r = await _get_redis()
            return bool(await r.get(f"taskflow:revoked:{jti}"))
        except Exception:  # pragma: no cover
            pass
    _purge_memory(time.time())
    return jti in _mem_revoked


# ---------------------------------------------------------------------------
# Single-use email tokens (verification / password reset), stored hashed
# ---------------------------------------------------------------------------
def generate_email_token() -> tuple[str, str]:
    """Returns (raw_token, sha256_hash_hex)."""
    raw = secrets.token_urlsafe(32)
    return raw, hash_email_token(raw)


def hash_email_token(raw: str) -> str:
    return hashlib.sha256(raw.encode("utf-8")).hexdigest()
