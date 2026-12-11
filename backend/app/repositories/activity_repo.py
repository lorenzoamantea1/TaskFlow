from __future__ import annotations

from typing import Any

from sqlalchemy import and_, false, func, or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models import ActivityLog, User


def build_log(
    user_id: int | None,
    project_id: int | None,
    task_id: int | None,
    action: str,
    metadata: dict | None = None,
    team_id: int | None = None,
) -> ActivityLog:
    return ActivityLog(
        user_id=user_id,
        project_id=project_id,
        task_id=task_id,
        action=action,
        extra=metadata,
        team_id=team_id,
    )


async def log(
    db: AsyncSession,
    user_id: int | None,
    project_id: int | None,
    task_id: int | None,
    action: str,
    metadata: dict | None = None,
    *,
    team_id: int | None = None,
) -> ActivityLog:
    entry = build_log(user_id, project_id, task_id, action, metadata, team_id=team_id)
    db.add(entry)
    await db.flush()
    return entry


async def list_activity(
    db: AsyncSession,
    project_ids: set[int] | None,
    project_id: int | None,
    limit: int,
    team_ids: set[int] | None = None,
    viewer_id: int | None = None,
    task_id: int | None = None,
    offset: int = 0,
) -> list[ActivityLog]:
    """Audit feed for the global endpoint.

    Besides rows of accessible projects, the global feed surfaces:
      - rows tagged with a team the viewer belongs to (team.* / team member.*
        events are logged without a project reference), and
      - rows with no project/team reference at all (e.g. `project.deleted`,
        which must survive the FK cascade) — visible to their actor only.
    Without this, deliberately project-less audit rows were invisible from
    every endpoint.

    ``task_id`` is an additional narrowing filter (served by
    ix_activity_task): the project/team scoping above still applies, so a
    caller only ever sees rows for that task from projects they can access.

    ``offset`` supports page-based feeds (the project-scoped endpoint);
    the global feed stays limit-only.
    """
    stmt = select(ActivityLog).order_by(ActivityLog.created_at.desc(), ActivityLog.id.desc())
    if project_id is not None:
        stmt = stmt.where(ActivityLog.project_id == project_id)
    elif project_ids is not None:
        conditions: list[Any] = []
        if project_ids:
            conditions.append(ActivityLog.project_id.in_(project_ids))
        if team_ids:
            conditions.append(ActivityLog.team_id.in_(team_ids))
        if viewer_id is not None:
            conditions.append(
                and_(
                    ActivityLog.project_id.is_(None),
                    ActivityLog.team_id.is_(None),
                    ActivityLog.user_id == viewer_id,
                )
            )
        stmt = stmt.where(or_(*conditions) if conditions else false())
    if task_id is not None:
        stmt = stmt.where(ActivityLog.task_id == task_id)
    rows = await db.execute(stmt.limit(limit).offset(offset))
    return list(rows.scalars().all())


async def count_activity(
    db: AsyncSession,
    project_id: int | None = None,
    task_id: int | None = None,
) -> int:
    """Row count for the project/task-scoped feed (page totals).

    Mirrors ``list_activity``'s ``project_id``/``task_id`` narrowing; the
    global feed stays limit-only and never needs a total.
    """
    stmt = select(func.count(ActivityLog.id))
    if project_id is not None:
        stmt = stmt.where(ActivityLog.project_id == project_id)
    if task_id is not None:
        stmt = stmt.where(ActivityLog.task_id == task_id)
    return int((await db.execute(stmt)).scalar_one())


async def actors_for(db: AsyncSession, logs: list[ActivityLog]) -> dict[int, User]:
    ids = {log.user_id for log in logs if log.user_id is not None}
    if not ids:
        return {}
    rows = await db.execute(select(User).where(User.id.in_(ids)))
    return {u.id: u for u in rows.scalars().all()}