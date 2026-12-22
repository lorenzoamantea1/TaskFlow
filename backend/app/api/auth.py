from fastapi import APIRouter, Depends, Request
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import settings
from app.core.database import commit_and_outbox, get_db
from app.core.deps import get_current_user
from app.models import User
from app.schemas.auth import (
    ForgotPasswordRequest,
    LoginRequest,
    LogoutRequest,
    ProfileUpdate,
    RefreshRequest,
    RegisterRequest,
    ResetPasswordRequest,
)
from app.schemas.builders import user_out
from app.services import auth_service

router = APIRouter(prefix="/auth", tags=["auth"])


def _email_base(request: Request) -> str:
    """Origin of the browser that triggered the mail — the page URL the user
    is on right now — so verification/reset links follow wherever the app is
    served (localhost, LAN, tailnet, public host). Non-browser callers
    (MCP, CLI, scripts) send no Origin and get ``APP_URL`` instead."""
    origin = request.headers.get("origin") or ""
    if origin.startswith(("http://", "https://")):
        return origin.rstrip("/")
    return settings.APP_URL


@router.post("/register", status_code=201)
async def register(
    body: RegisterRequest,
    request: Request,
    db: AsyncSession = Depends(get_db),
):
    out = await auth_service.register(
        db, body.email, body.username, body.password, _email_base(request)
    )
    await commit_and_outbox(db)
    return out


@router.post("/login")
async def login(body: LoginRequest, db: AsyncSession = Depends(get_db)):
    out = await auth_service.login(db, body.email, body.password)
    await commit_and_outbox(db)
    return out


@router.post("/logout")
async def logout(
    body: LogoutRequest,
    db: AsyncSession = Depends(get_db),
    user: User = Depends(get_current_user),
):
    await auth_service.logout(db, body.refresh_token, user.id)
    await commit_and_outbox(db)
    return {"ok": True}


@router.post("/refresh")
async def refresh(body: RefreshRequest, db: AsyncSession = Depends(get_db)):
    out = await auth_service.refresh(db, body.refresh_token)
    await commit_and_outbox(db)
    return out


@router.post("/forgot-password")
async def forgot_password(
    body: ForgotPasswordRequest,
    request: Request,
    db: AsyncSession = Depends(get_db),
):
    out = await auth_service.forgot_password(db, body.email, _email_base(request))
    await commit_and_outbox(db)
    return out


@router.post("/reset-password")
async def reset_password(body: ResetPasswordRequest, db: AsyncSession = Depends(get_db)):
    await auth_service.reset_password(db, body.token, body.password)
    await commit_and_outbox(db)
    return {"ok": True}


@router.get("/verify-email")
async def verify_email(token: str, db: AsyncSession = Depends(get_db)):
    out = await auth_service.verify_email(db, token)
    await commit_and_outbox(db)
    return out


@router.get("/me")
async def me(user: User = Depends(get_current_user)):
    return user_out(user)


@router.patch("/me")
async def update_me(
    body: ProfileUpdate,
    db: AsyncSession = Depends(get_db),
    user: User = Depends(get_current_user),
):
    updated = await auth_service.update_profile(db, user, body)
    await commit_and_outbox(db)
    return user_out(updated)


@router.post("/resend-verification")
async def resend_verification(
    request: Request,
    db: AsyncSession = Depends(get_db),
    user: User = Depends(get_current_user),
):
    # Always {"ok": true} — no user enumeration (see auth_service).
    return await auth_service.resend_verification(db, user.id, _email_base(request))
