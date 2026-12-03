from __future__ import annotations

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models import ActivityLog, User


def build_log(
    user_id: int | None,
    project_id: int | None,
    task_id: int | None,
    action: str,
    metadata: dict | None = None,
) -> ActivityLog:
    return ActivityLog(
        user_id=user_id, project_id=project_id, task_id=task_id, action=action, extra=metadata
    )


async def log(
    db: AsyncSession,
    user_id: int | None,
    project_id: int | None,
    task_id: int | None,
    action: str,
    metadata: dict | None = None,
) -> ActivityLog:
    entry = build_log(user_id, project_id, task_id, action, metadata)
    db.add(entry)
    await db.flush()
    return entry


async def list_activity(
    db: AsyncSession, project_ids: set[int] | None, project_id: int | None, limit: int
) -> list[ActivityLog]:
    stmt = select(ActivityLog).order_by(ActivityLog.created_at.desc(), ActivityLog.id.desc())
    if project_id is not None:
        stmt = stmt.where(ActivityLog.project_id == project_id)
    elif project_ids is not None:
        stmt = stmt.where(ActivityLog.project_id.in_(project_ids) if project_ids else False)
    rows = await db.execute(stmt.limit(limit))
    return list(rows.scalars().all())


async def actors_for(db: AsyncSession, logs: list[ActivityLog]) -> dict[int, User]:
    ids = {l.user_id for l in logs if l.user_id is not None}
    if not ids:
        return {}
    rows = await db.execute(select(User).where(User.id.in_(ids)))
    return {u.id: u for u in rows.scalars().all()}
