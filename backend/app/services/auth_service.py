"""Registration, login, token rotation/revocation, email verification and
password reset."""
from __future__ import annotations

import asyncio
from datetime import timedelta

from fastapi import HTTPException
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import settings
from app.core.security import (
    REFRESH,
    TOKEN_TYPE_PASSWORD_RESET,
    TOKEN_TYPE_VERIFICATION,
    TokenError,
    consume_refresh_token,
    create_access_token,
    create_refresh_token,
    decode_token,
    generate_email_token,
    hash_email_token,
    hash_password,
    revoke_refresh_token,
    utcnow,
    verify_password,
)
from app.models import Token, User
from app.repositories import user_repo
from app.schemas.builders import user_out
from app.services import email_service


async def _create_email_token(db: AsyncSession, user: User, token_type: str) -> str:
    raw, hashed = generate_email_token()
    db.add(
        Token(
            user_id=user.id,
            token_hash=hashed,
            type=token_type,
            expires_at=utcnow().replace(microsecond=0)
            + timedelta(hours=settings.EMAIL_TOKEN_EXPIRE_HOURS),
        )
    )
    await db.flush()
    return raw


async def _find_valid_email_token(db: AsyncSession, raw: str, token_type: str) -> Token | None:
    hashed = hash_email_token(raw)
    candidates = (
        await db.execute(select(Token).where(Token.token_hash == hashed, Token.type == token_type))
    ).scalars().all()
    for t in candidates:
        if t.used_at is None and t.expires_at > utcnow():
            return t
    return None


async def register(db: AsyncSession, email: str, username: str, password: str) -> dict:
    email = email.strip().lower()
    # Usernames are stored lowercased (IMPROVEMENT_PLAN 4.1): the lookup and
    # the unique index then work on direct column equality, and "Bob"/"bob"
    # can never coexist. The display name is the lowercased form.
    username = username.strip().lower()
    # One unified message: per-field details would let anonymous callers
    # enumerate accounts (IMPROVEMENT_PLAN 2.8).
    if await user_repo.get_by_email(db, email) or await user_repo.get_by_username(db, username):
        raise HTTPException(status_code=409, detail="Email or username already in use")

    user = User(email=email, username=username, password_hash=hash_password(password))
    db.add(user)
    await db.flush()

    raw_verify = await _create_email_token(db, user, TOKEN_TYPE_VERIFICATION)
    # SMTP I/O must not block the event loop (smtplib is synchronous).
    await asyncio.to_thread(
        email_service.send_email,
        user.email,
        "Verify your TaskFlow email",
        f"Welcome {user.username}! Verify your email: /api/auth/verify-email?token={raw_verify}",
    )

    access = create_access_token(user.id, user.token_epoch)
    refresh, _, _ = create_refresh_token(user.id, user.token_epoch)
    result: dict = {"user": user_out(user), "access_token": access, "refresh_token": refresh}
    if settings.DEBUG:
        # Deviation (see DEVIATIONS.md): DEBUG-only verification token, mirroring
        # the contract's forgot-password debug_token, since tokens are stored hashed.
        result["debug_verification_token"] = raw_verify
    return result


async def login(db: AsyncSession, email: str, password: str) -> dict:
    user = await user_repo.get_by_email(db, email)
    if user is None or not verify_password(password, user.password_hash):
        raise HTTPException(status_code=401, detail="Invalid email or password")
    access = create_access_token(user.id, user.token_epoch)
    refresh, _, _ = create_refresh_token(user.id, user.token_epoch)
    return {"user": user_out(user), "access_token": access, "refresh_token": refresh}


async def refresh(db: AsyncSession, refresh_token: str) -> dict:
    try:
        claims = decode_token(refresh_token, REFRESH)
    except TokenError as err:
        raise HTTPException(
            status_code=401, detail="Invalid or expired refresh token"
        ) from err
    user = await db.get(User, int(claims["sub"]))
    if user is None:
        raise HTTPException(status_code=401, detail="User no longer exists")
    if int(claims.get("epoch", 0)) != user.token_epoch:
        # Password reset / logout after this token was issued.
        raise HTTPException(status_code=401, detail="Refresh token revoked")
    # Atomic single-use rotation: exactly one of two concurrent replays of a
    # stolen token wins (IMPROVEMENT_PLAN 2.1); the loser gets a 401.
    if not await consume_refresh_token(claims["jti"], float(claims["exp"])):
        raise HTTPException(status_code=401, detail="Refresh token revoked")
    access = create_access_token(user.id, user.token_epoch)
    new_refresh, _, _ = create_refresh_token(user.id, user.token_epoch)
    return {"access_token": access, "refresh_token": new_refresh}


async def logout(db: AsyncSession, refresh_token: str, user_id: int) -> None:
    try:
        claims = decode_token(refresh_token, REFRESH)
    except TokenError:
        return  # already invalid; logout is idempotent
    if int(claims["sub"]) != user_id:
        # Never revoke (or bump) another user's session (IMPROVEMENT_PLAN 2.8).
        raise HTTPException(status_code=403, detail="Not your refresh token")
    await revoke_refresh_token(claims["jti"], float(claims["exp"]))
    # Bump the epoch so outstanding ACCESS tokens die immediately as well
    # (IMPROVEMENT_PLAN 2.2). Trade-off (documented in DEVIATIONS.md): this
    # signs the user out on every device, not just this one.
    user = await db.get(User, user_id)
    if user is not None:
        user.token_epoch = (user.token_epoch or 0) + 1
        await db.flush()


async def forgot_password(db: AsyncSession, email: str) -> dict:
    result: dict = {"ok": True}
    user = await user_repo.get_by_email(db, email)
    if user is None:
        return result
    raw = await _create_email_token(db, user, TOKEN_TYPE_PASSWORD_RESET)
    await asyncio.to_thread(
        email_service.send_email,
        user.email,
        "Reset your TaskFlow password",
        f"Use this token to reset your password: {raw}",
    )
    if settings.DEBUG:
        result["debug_token"] = raw
    return result


async def reset_password(db: AsyncSession, token: str, password: str) -> None:
    tok = await _find_valid_email_token(db, token, TOKEN_TYPE_PASSWORD_RESET)
    if tok is None:
        raise HTTPException(status_code=400, detail="Invalid or expired token")
    user = await db.get(User, tok.user_id)
    if user is None:
        raise HTTPException(status_code=400, detail="Invalid or expired token")
    user.password_hash = hash_password(password)
    # Revoke every outstanding refresh token (epoch bump) and burn any other
    # unused reset/verification tokens so they cannot be replayed.
    user.token_epoch = (user.token_epoch or 0) + 1
    tok.used_at = utcnow().replace(microsecond=0)
    siblings = (
        await db.execute(
            select(Token).where(
                Token.user_id == user.id,
                Token.used_at.is_(None),
                Token.type.in_([TOKEN_TYPE_PASSWORD_RESET, TOKEN_TYPE_VERIFICATION]),
            )
        )
    ).scalars().all()
    for sibling in siblings:
        sibling.used_at = utcnow().replace(microsecond=0)
    await db.flush()


async def verify_email(db: AsyncSession, token: str) -> dict:
    tok = await _find_valid_email_token(db, token, TOKEN_TYPE_VERIFICATION)
    if tok is None:
        raise HTTPException(status_code=400, detail="Invalid or expired token")
    user = await db.get(User, tok.user_id)
    if user is None:
        raise HTTPException(status_code=400, detail="Invalid or expired token")
    user.is_verified = True
    tok.used_at = utcnow().replace(microsecond=0)
    await db.flush()
    return {"ok": True, "email": user.email}
