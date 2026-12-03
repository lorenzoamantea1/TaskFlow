from __future__ import annotations

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models import User


async def get_by_email(db: AsyncSession, email: str) -> User | None:
    return (
        await db.execute(select(User).where(func.lower(User.email) == email.strip().lower()))
    ).scalar_one_or_none()


async def get_by_username(db: AsyncSession, username: str) -> User | None:
    return (
        await db.execute(select(User).where(func.lower(User.username) == username.strip().lower()))
    ).scalar_one_or_none()
