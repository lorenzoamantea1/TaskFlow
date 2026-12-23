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
from app.schemas.auth import ProfileUpdate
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


async def register(
    db: AsyncSession,
    email: str,
    username: str,
    password: str,
    email_base: str | None = None,
) -> dict:
    email = email.strip().lower()
    # Usernames are stored lowercased (IMPROVEMENT_PLAN 4.1): the lookup and
    # the unique index then work on direct column equality, and "Bob"/"bob"
    # can never coexist. The display name is the lowercased form.
    username = username.strip().lower()
    # Create-or-login (pentest #365 + #411): a collision returns the same
    # body as a fresh register and resends the verification mail, so the
    # response never says whether the account already existed — but it only
    # hands out a session when the password matches. The old behaviour gave
    # the existing user to anyone who knew the email (passwordless session);
    # a mismatch is the same 401 login returns, which leaks existence no
    # harder than login itself does.
    existing = await user_repo.get_by_email(db, email) or await user_repo.get_by_username(
        db, username
    )
    if existing is not None:
        if not verify_password(password, existing.password_hash):
            raise HTTPException(status_code=401, detail="Invalid email or password")
        raw_verify = await _create_email_token(db, existing, TOKEN_TYPE_VERIFICATION)
        await asyncio.to_thread(
            email_service.send_verification,
            existing.email,
            existing.username,
            raw_verify,
            email_base,
        )
        access = create_access_token(existing.id, existing.token_epoch)
        refresh, _, _ = create_refresh_token(existing.id, existing.token_epoch)
        duplicate_out: dict = {
            "user": user_out(existing),
            "access_token": access,
            "refresh_token": refresh,
        }
        if settings.DEBUG:
            duplicate_out["debug_verification_token"] = raw_verify
        return duplicate_out

    user = User(email=email, username=username, password_hash=hash_password(password))
    db.add(user)
    await db.flush()

    raw_verify = await _create_email_token(db, user, TOKEN_TYPE_VERIFICATION)
    # SMTP I/O must not block the event loop (smtplib is synchronous).
    await asyncio.to_thread(
        email_service.send_verification,
        user.email,
        user.username,
        raw_verify,
        email_base,
    )

    access = create_access_token(user.id, user.token_epoch)
    refresh, _, _ = create_refresh_token(user.id, user.token_epoch)
    result: dict = {"user": user_out(user), "access_token": access, "refresh_token": refresh}
    if settings.DEBUG:
        # Deviation (see DEVIATIONS.md): DEBUG-only verification token, mirroring
        # the contract's forgot-password debug_token, since tokens are stored hashed.
        result["debug_verification_token"] = raw_verify
    return result


# audit-7 F3: verifying against this fixed dummy hash when the email is
# unknown keeps the bcrypt cost — and thus the response timing — equal to a
# known-email login, closing the account-existence timing oracle. The result
# is always discarded (the hash is of a random string nobody knows).
_DUMMY_PASSWORD_HASH = "$2b$12$ofdzHqmJsqi0i3TFh/JHSe6/YZiiuwxlnTbM7sqw.M/oAJdtqOAx2"


async def login(db: AsyncSession, email: str, password: str) -> dict:
    user = await user_repo.get_by_email(db, email)
    if user is None:
        verify_password(password, _DUMMY_PASSWORD_HASH)  # timing equalizer
        raise HTTPException(status_code=401, detail="Invalid email or password")
    if user.closed_at is not None:
        # Closed by an administrator: the credentials may be right, the door
        # is shut until someone reopens the account.
        raise HTTPException(status_code=403, detail="This account is closed")
    now = utcnow()
    if user.locked_until is not None and user.locked_until > now:
        # Pentest #365: bounded guessing — a locked account refuses even a
        # correct password until the window passes. The failure branches
        # commit themselves: the route only commits on success.
        raise HTTPException(
            status_code=423,
            detail=(
                "Account locked after too many failed attempts — try again in "
                f"{max(1, int((user.locked_until - now).total_seconds() // 60))} minutes"
            ),
        )
    if not verify_password(password, user.password_hash):
        user.failed_logins += 1
        if user.failed_logins >= settings.LOGIN_MAX_FAILURES:
            user.locked_until = now + timedelta(minutes=settings.LOGIN_LOCK_MINUTES)
            user.failed_logins = 0
        await db.commit()
        raise HTTPException(status_code=401, detail="Invalid email or password")
    user.failed_logins = 0
    user.locked_until = None
    access = create_access_token(user.id, user.token_epoch)
    refresh, _, _ = create_refresh_token(user.id, user.token_epoch)
    return {"user": user_out(user), "access_token": access, "refresh_token": refresh}


async def change_password(
    db: AsyncSession, user: User, current: str, new: str
) -> dict:
    """Self-service password change: prove the old one, mint a new pair.

    The epoch bump revokes every other session at once; the pair returned
    here carries the new epoch so the caller stays signed in instead of
    bouncing to the login screen mid-flow.
    """
    if not verify_password(current, user.password_hash):
        # 403, not 401: the session is fine, the proof is wrong. A 401 here
        # would trip the client's session-expired handler and sign the user
        # out for a typo.
        raise HTTPException(status_code=403, detail="Current password is incorrect")
    user.password_hash = hash_password(new)
    user.token_epoch = int(user.token_epoch or 0) + 1
    access = create_access_token(user.id, user.token_epoch)
    refresh, _, _ = create_refresh_token(user.id, user.token_epoch)
    await db.flush()
    return {"access_token": access, "refresh_token": refresh}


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
    if user.closed_at is not None:
        raise HTTPException(status_code=401, detail="This account is closed")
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


async def logout(db: AsyncSession, refresh_token: str | None, user_id: int) -> None:
    claims = None
    if refresh_token:
        try:
            claims = decode_token(refresh_token, REFRESH)
        except TokenError:
            claims = None
    if claims is not None:
        if int(claims["sub"]) != user_id:
            # Never revoke (or bump) another user's session (IMPROVEMENT_PLAN 2.8).
            raise HTTPException(status_code=403, detail="Not your refresh token")
        await revoke_refresh_token(claims["jti"], float(claims["exp"]))
    # Bump the epoch UNCONDITIONALLY: the caller is already authenticated, so
    # even a stale/garbage/already-revoked refresh token must kill every
    # outstanding ACCESS token immediately. The old code returned early here
    # when the refresh token failed to decode, leaving access tokens working
    # for up to the 30-minute access TTL. (Trade-off, documented in
    # DEVIATIONS.md: this signs the user out on every device, not just this
    # one.) An undecodable token carries no jti to revoke server-side — the
    # epoch bump is what actually revokes the session in that case.
    user = await db.get(User, user_id)
    if user is not None:
        user.token_epoch = (user.token_epoch or 0) + 1
        await db.flush()


async def forgot_password(
    db: AsyncSession, email: str, email_base: str | None = None
) -> dict:
    result: dict = {"ok": True}
    user = await user_repo.get_by_email(db, email)
    if user is None:
        return result
    raw = await _create_email_token(db, user, TOKEN_TYPE_PASSWORD_RESET)
    await asyncio.to_thread(
        email_service.send_password_reset,
        user.email,
        raw,
        email_base,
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


async def resend_verification(
    db: AsyncSession, user_id: int, email_base: str | None = None
) -> dict:
    """Re-send the verification email for an authenticated user.

    Always ``{"ok": true}`` — the response never reveals whether the account
    exists or is already verified (no user enumeration). Already-verified
    users are a no-op (a consumed verification token implies verification
    completed, since verify_email sets both in one transaction). Everyone
    else gets a fresh single-use hashed verification token with the same
    expiry as registration, emailed through the same path as register.
    Note: unverified users whose old tokens were burned (e.g. by a password
    reset, which consumes sibling verification tokens) still get a fresh
    token — otherwise they could never complete verification. The auth rate
    limit (POST /api/auth/*) applies at the middleware layer.
    """
    result: dict = {"ok": True}
    user = await db.get(User, user_id)
    if user is None or user.is_verified:
        return result
    raw_verify = await _create_email_token(db, user, TOKEN_TYPE_VERIFICATION)
    # SMTP I/O must not block the event loop (smtplib is synchronous).
    await asyncio.to_thread(
        email_service.send_verification,
        user.email,
        user.username,
        raw_verify,
        email_base,
    )
    if settings.DEBUG:
        # Mirror of register's debug_verification_token (DEVIATIONS.md):
        # tokens are stored hashed, so this response is the only way to
        # complete verification without SMTP.
        result["debug_verification_token"] = raw_verify
    return result


async def update_profile(db: AsyncSession, user: User, updates: ProfileUpdate) -> User:
    """PATCH /api/auth/me: update username and/or avatar_url.

    Username follows the registration rules (shared ``Username`` schema:
    3–60 chars, ``[a-zA-Z0-9_.-]``, stored lowercased like register) and a
    collision with ANOTHER account is a 409 with a clear detail (the caller
    is authenticated and already sees their own username, so there is no
    enumeration concern here). Presence — including an explicit null for
    avatar_url — is driven by ``model_fields_set``, so fields omitted from
    the body are left untouched.
    """
    fields = updates.model_fields_set
    if "username" in fields and updates.username is not None:
        new_username = updates.username.strip().lower()
        existing = await user_repo.get_by_username(db, new_username)
        if existing is not None and existing.id != user.id:
            raise HTTPException(status_code=409, detail="Username already in use")
        user.username = new_username
    if "avatar_url" in fields:
        user.avatar_url = updates.avatar_url
    await db.flush()
    return user
