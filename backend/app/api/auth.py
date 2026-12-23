from fastapi import APIRouter, Depends, HTTPException, Request, Response
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import settings
from app.core.database import commit_and_outbox, get_db
from app.core.deps import get_current_user
from app.models import User
from app.schemas.auth import (
    ChangePasswordRequest,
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

# Pentest #386: the 7-day refresh token also rides an httpOnly cookie so it
# sits outside JS reach at rest. SameSite=Lax rides the same-site fetch
# (:3000 → :8000, app → api on one registrable domain); the JSON body keeps
# carrying it for non-browser clients (scripts, MCP).
RT_COOKIE = "taskflow_rt"


def _set_rt_cookie(response: Response, token: str) -> None:
    response.set_cookie(
        RT_COOKIE,
        token,
        max_age=settings.REFRESH_TOKEN_EXPIRE_DAYS * 86400,
        httponly=True,
        samesite="lax",
        path="/",
    )


def _rt_cookie(request: Request) -> str | None:
    return request.cookies.get(RT_COOKIE)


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
    response: Response,
    db: AsyncSession = Depends(get_db),
):
    out = await auth_service.register(
        db, body.email, body.username, body.password, _email_base(request)
    )
    await commit_and_outbox(db)
    _set_rt_cookie(response, out["refresh_token"])
    return out


@router.post("/login")
async def login(
    body: LoginRequest,
    response: Response,
    db: AsyncSession = Depends(get_db),
):
    out = await auth_service.login(db, body.email, body.password)
    await commit_and_outbox(db)
    _set_rt_cookie(response, out["refresh_token"])
    return out


@router.post("/change-password")
async def change_password(
    body: ChangePasswordRequest,
    response: Response,
    db: AsyncSession = Depends(get_db),
    user: User = Depends(get_current_user),
):
    out = await auth_service.change_password(
        db, user, body.current_password, body.new_password
    )
    await commit_and_outbox(db)
    # The epoch bump rotated every session; the cookie follows the new pair.
    _set_rt_cookie(response, out["refresh_token"])
    return out


@router.post("/logout")
async def logout(
    body: LogoutRequest,
    request: Request,
    response: Response,
    db: AsyncSession = Depends(get_db),
    user: User = Depends(get_current_user),
):
    await auth_service.logout(db, _rt_cookie(request) or body.refresh_token, user.id)
    await commit_and_outbox(db)
    response.delete_cookie(RT_COOKIE, path="/")
    return {"ok": True}


@router.post("/refresh")
async def refresh(
    request: Request,
    response: Response,
    body: RefreshRequest | None = None,
    db: AsyncSession = Depends(get_db),
):
    # Body token first when present (non-browser clients, and the
    # single-use replay semantics the rotation tests pin); the cookie is
    # the carriage for browsers, whose store loses the token on reload.
    token = body.refresh_token if body is not None else _rt_cookie(request)
    if token is None:
        raise HTTPException(status_code=401, detail="Refresh token missing")
    out = await auth_service.refresh(db, token)
    await commit_and_outbox(db)
    _set_rt_cookie(response, out["refresh_token"])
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
