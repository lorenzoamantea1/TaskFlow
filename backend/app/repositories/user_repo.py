from __future__ import annotations

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models import User


async def get_by_email(db: AsyncSession, email: str) -> User | None:
    # `.limit(1).first()` instead of `scalar_one_or_none()`: the unique index
    # is case-sensitive while this lookup is case-insensitive, so a rare
    # concurrent registration ("Sam"/"sam") can leave two rows. Matching
    # lookups must never raise MultipleResultsFound (500) because of that.
    return (
        await db.execute(
            select(User)
            .where(func.lower(User.email) == email.strip().lower())
            .limit(1)
        )
    ).scalars().first()


async def get_by_username(db: AsyncSession, username: str) -> User | None:
    return (
        await db.execute(
            select(User)
            .where(func.lower(User.username) == username.strip().lower())
            .limit(1)
        )
    ).scalars().first()