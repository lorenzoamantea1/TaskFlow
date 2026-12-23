"""Platform administration: overview counters, the user directory and the
two row controls (the admin flag, the lock release).

Nothing here touches team or project roles — `users.is_admin` is orthogonal
to them, so promoting someone changes the administration surface and nothing
inside a project.
"""
from __future__ import annotations

from datetime import timedelta

from fastapi import HTTPException
from sqlalchemy import func, or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import settings
from app.core.security import hash_password
from app.models import Comment, Project, Task, Team, User
from app.models.base import utcnow
from app.repositories import user_repo
from app.schemas.common import iso_utc

# Sort whitelist for the directory (same reasoning as the task list: the
# column comes from a fixed mapping, never from the query string).
_SORT_COLUMNS = {
    "created_at": User.created_at,
    "username": User.username,
    "email": User.email,
}

_SIGNUP_WINDOW_DAYS = 14


def admin_user_out(u: User) -> dict:
    return {
        "id": u.id,
        "username": u.username,
        "email": u.email,
        "avatar_url": u.avatar_url,
        "is_admin": u.is_admin,
        "is_verified": u.is_verified,
        "failed_logins": u.failed_logins,
        "locked_until": iso_utc(u.locked_until) if u.locked_until else None,
        "closed_at": iso_utc(u.closed_at) if u.closed_at else None,
        "created_at": iso_utc(u.created_at),
    }


async def ensure_admin(db: AsyncSession) -> User:
    """Idempotent first-boot seed for the administration account.

    Runs from app.main.lifespan: while the configured admin email is unused
    the account is created (verified, admin); once it exists the function
    only repairs the flag, so an existing volume upgrades cleanly.
    """
    existing = await user_repo.get_by_email(db, settings.ADMIN_EMAIL)
    if existing is not None:
        if not existing.is_admin:
            existing.is_admin = True
            await db.flush()
        return existing
    user = User(
        email=settings.ADMIN_EMAIL.strip().lower(),
        username=settings.ADMIN_USERNAME.strip().lower(),
        password_hash=hash_password(settings.ADMIN_PASSWORD),
        is_admin=True,
        is_verified=True,
    )
    db.add(user)
    await db.flush()
    return user


async def overview(db: AsyncSession) -> dict:
    """Platform counters for the administration dashboard."""
    now = utcnow()
    # One scalar count per table: a single multi-count select would
    # cross-join the five tables (cartesian product) and report zeros.
    async def count(model) -> int:
        return int(await db.scalar(select(func.count()).select_from(model)) or 0)

    users = await count(User)
    projects = await count(Project)
    tasks = await count(Task)
    teams = await count(Team)
    comments = await count(Comment)
    locked = await db.scalar(
        select(func.count(User.id)).where(
            User.locked_until.is_not(None), User.locked_until > now
        )
    )
    unverified = await db.scalar(
        select(func.count(User.id)).where(User.is_verified.is_(False))
    )
    recent = await db.scalars(
        select(User.created_at).where(User.created_at >= now - timedelta(days=_SIGNUP_WINDOW_DAYS))
    )
    buckets: dict[str, int] = {}
    for day in range(_SIGNUP_WINDOW_DAYS):
        date = (now - timedelta(days=day)).date()
        buckets[date.isoformat()] = 0
    for created in recent:
        key = created.date().isoformat()
        if key in buckets:
            buckets[key] += 1
    signups = [{"date": date, "count": count} for date, count in sorted(buckets.items())]
    return {
        "counts": {
            "users": users,
            "projects": projects,
            "tasks": tasks,
            "teams": teams,
            "comments": comments,
        },
        "locked_accounts": int(locked or 0),
        "unverified_accounts": int(unverified or 0),
        "signups": signups,
    }


async def list_users(
    db: AsyncSession,
    page: int,
    page_size: int,
    q: str = "",
    sort: str = "created_at",
    order: str = "asc",
) -> tuple[list[dict], int]:
    """One page of the user directory, plus the total."""
    column = _SORT_COLUMNS.get(sort, _SORT_COLUMNS["created_at"])
    direction = column.asc() if order == "asc" else column.desc()
    stmt = select(User)
    count_stmt = select(func.count(User.id))
    if q.strip():
        pattern = f"%{q.strip().lower()}%"
        match = or_(
            func.lower(User.username).like(pattern),
            func.lower(User.email).like(pattern),
        )
        stmt = stmt.where(match)
        count_stmt = count_stmt.where(match)
    total = int(await db.scalar(count_stmt) or 0)
    # created_at ties (same-second seeds) would make pages overlap; id is
    # the stable tiebreaker, same reasoning as project_repo.teams_page.
    rows = await db.scalars(
        stmt.order_by(direction, User.id)
        .offset((page - 1) * page_size)
        .limit(page_size)
    )
    users = list(rows)
    return [admin_user_out(u) for u in users], total


async def set_admin(db: AsyncSession, actor: User, user_id: int, is_admin: bool) -> dict:
    target = await db.get(User, user_id)
    if target is None:
        raise HTTPException(status_code=404, detail="User not found")
    if target.id == actor.id and not is_admin:
        # Otherwise the last admin can demote themselves into a platform
        # with no administration surface left.
        raise HTTPException(
            status_code=422, detail="You cannot remove your own admin access"
        )
    target.is_admin = is_admin
    await db.flush()
    return admin_user_out(target)


async def unlock(db: AsyncSession, user_id: int) -> dict:
    target = await db.get(User, user_id)
    if target is None:
        raise HTTPException(status_code=404, detail="User not found")
    target.failed_logins = 0
    target.locked_until = None
    await db.flush()
    return admin_user_out(target)


async def _target(db: AsyncSession, user_id: int) -> User:
    target = await db.get(User, user_id)
    if target is None:
        raise HTTPException(status_code=404, detail="User not found")
    return target


async def close(db: AsyncSession, actor: User, user_id: int) -> dict:
    """Shut the door: login refuses, live sessions die with the flag."""
    target = await _target(db, user_id)
    if target.id == actor.id:
        raise HTTPException(status_code=422, detail="You cannot close your own account")
    target.closed_at = utcnow()
    await db.flush()
    return admin_user_out(target)


async def reopen(db: AsyncSession, user_id: int) -> dict:
    target = await _target(db, user_id)
    target.closed_at = None
    await db.flush()
    return admin_user_out(target)


async def delete(db: AsyncSession, actor: User, user_id: int) -> dict:
    """Hard delete: the schema cascades everything the account owns."""
    target = await _target(db, user_id)
    if target.id == actor.id:
        raise HTTPException(status_code=422, detail="You cannot delete your own account")
    await db.delete(target)
    await db.flush()
    return {"ok": True}


async def force_password_reset(
    db: AsyncSession, user_id: int, email_base: str | None = None
) -> dict:
    """Kick every session now (epoch bump) and mail a fresh reset link."""
    from app.services import auth_service

    target = await _target(db, user_id)
    target.token_epoch = int(target.token_epoch or 0) + 1
    await auth_service.forgot_password(db, target.email, email_base)
    await db.flush()
    return {"ok": True}


async def resend_verification(
    db: AsyncSession, user_id: int, email_base: str | None = None
) -> dict:
    """Re-mail the verification link (no-op for verified accounts)."""
    from app.services import auth_service

    await _target(db, user_id)
    await auth_service.resend_verification(db, user_id, email_base)
    return {"ok": True}