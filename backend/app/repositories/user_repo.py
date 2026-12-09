from __future__ import annotations

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models import User


async def get_by_email(db: AsyncSession, email: str) -> User | None:
    # Emails are stored lowercased (registration normalizes via the Email
    # schema validator; migration a7c4e1f9d2b8 lowercased legacy rows), so a
    # direct comparison hits the unique index instead of forcing a full scan
    # with ``lower(email) = $1`` (IMPROVEMENT_PLAN 4.1). The input is still
    # lowercased here so callers passing mixed case keep working.
    # ``.limit(1).first()`` instead of ``scalar_one_or_none()``: historical
    # rows created before the normalization migration could (via a rare
    # registration race) still hold case-variant duplicates; a lookup must
    # never raise MultipleResultsFound (500) because of that.
    return (
        await db.execute(
            select(User).where(User.email == email.strip().lower()).limit(1)
        )
    ).scalars().first()


async def get_by_username(db: AsyncSession, username: str) -> User | None:
    # Usernames are stored lowercased (registration normalizes on write;
    # migration a7c4e1f9d2b8 lowercased legacy rows), so query the column
    # directly and let the unique index serve the lookup (IMPROVEMENT_PLAN
    # 4.1). Callers must pass the same normalization (``strip().lower()``).
    return (
        await db.execute(
            select(User).where(User.username == username.strip().lower()).limit(1)
        )
    ).scalars().first()