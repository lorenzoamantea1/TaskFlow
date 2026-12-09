from __future__ import annotations

from datetime import date
from typing import Any, cast

from sqlalchemy import case, func, or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models import Attachment, Comment, Tag, Task, TaskTag, User
from app.repositories._search import (
    LIKE_ESCAPE,
    fts_match,
    fts_rank,
    like_pattern,
)

STATUS_ORDER = case(
    *(
        (Task.status == s, i)
        for i, s in enumerate(["backlog", "todo", "in_progress", "in_review", "completed"])
    ),
    else_=99,
)

PRIORITY_ORDER = case(
    *(
        (Task.priority == p, i)
        for i, p in enumerate(["urgent", "high", "medium", "low"])
    ),
    else_=99,
)

SORT_COLUMNS = {
    "created_at": Task.created_at,
    "updated_at": Task.updated_at,
    "due_date": Task.due_date,
    "position": Task.position,
    "title": Task.title,
}


async def get_task(db: AsyncSession, task_id: int) -> Task | None:
    return await db.get(Task, task_id)


async def list_project_tasks(db: AsyncSession, project_id: int) -> list[Task]:
    rows = await db.execute(
        select(Task)
        .where(Task.project_id == project_id)
        .order_by(STATUS_ORDER, Task.position.asc(), Task.id.asc())
    )
    return list(rows.scalars().all())


async def column_task_count(db: AsyncSession, project_id: int, status: str) -> int:
    return (
        await db.execute(
            select(func.count(Task.id)).where(Task.project_id == project_id, Task.status == status)
        )
    ).scalar_one()


def _apply_filters(stmt, filters: dict, dialect: str):
    if filters.get("q"):
        if dialect == "postgresql":
            # Full-text match against the generated tsvector column
            # (migration a7c2e9f41b83) — GIN-indexed, no seq scan.
            stmt = stmt.where(fts_match(str(filters["q"])))
        else:
            # SQLite (tests) and any dialect without FTS: LIKE fallback.
            q = like_pattern(filters["q"])
            stmt = stmt.where(
                or_(
                    func.lower(Task.title).like(q, escape=LIKE_ESCAPE),
                    func.lower(func.coalesce(Task.description, "")).like(q, escape=LIKE_ESCAPE),
                )
            )
    if filters.get("project_id") is not None:
        stmt = stmt.where(Task.project_id == filters["project_id"])
    if filters.get("assignee_none"):
        stmt = stmt.where(Task.assigned_user_id.is_(None))
    elif filters.get("assignee_id") is not None:
        stmt = stmt.where(Task.assigned_user_id == filters["assignee_id"])
    if filters.get("status"):
        stmt = stmt.where(Task.status.in_(filters["status"]))
    if filters.get("priority"):
        stmt = stmt.where(Task.priority.in_(filters["priority"]))
    if filters.get("due_before") is not None:
        stmt = stmt.where(Task.due_date <= filters["due_before"])
    if filters.get("due_after") is not None:
        stmt = stmt.where(Task.due_date >= filters["due_after"])
    if filters.get("overdue"):
        today: date = filters["today"]
        stmt = stmt.where(Task.due_date < today, Task.status != "completed")
    if filters.get("tag"):
        stmt = stmt.where(
            Task.id.in_(
                select(TaskTag.task_id)
                .join(Tag, Tag.id == TaskTag.tag_id)
                .where(func.lower(Tag.name) == str(filters["tag"]).lower())
            )
        )
    return stmt


async def list_tasks_paginated(
    db: AsyncSession, project_ids: set[int], filters: dict, page: int, page_size: int,
    sort: str, order: str,
) -> tuple[list[Task], int]:
    dialect = db.bind.dialect.name if db.bind is not None else ""
    base = select(Task).where(Task.project_id.in_(project_ids))
    base = _apply_filters(base, filters, dialect)
    total = (await db.execute(select(func.count()).select_from(base.subquery()))).scalar_one()

    col: Any = SORT_COLUMNS.get(sort, Task.created_at)
    if sort == "priority":
        col = PRIORITY_ORDER
    ordering = col.desc() if order == "desc" else col.asc()
    tiebreak = Task.id.desc() if order == "desc" else Task.id.asc()

    # Relevance ranking (PostgreSQL only): when a text query is present, order
    # by ts_rank against the weighted tsvector column first, then fall back to
    # the requested sort/tiebreak so pagination stays deterministic. SQLite has
    # no tsvector, so it keeps the plain ordering (LIKE path).
    if filters.get("q") and dialect == "postgresql":
        stmt = base.order_by(fts_rank(str(filters["q"])), ordering, tiebreak)
    else:
        stmt = base.order_by(ordering, tiebreak)
    stmt = stmt.offset((page - 1) * page_size).limit(page_size)
    rows = await db.execute(stmt)
    return list(rows.scalars().all()), int(total)


async def attach_info_for(db: AsyncSession, tasks: list[Task]) -> tuple[dict[int, User], dict[int, int], dict[int, int], dict[int, list[str]]]:
    """Batch fetch assignees, comment counts, attachment counts and tag names."""
    task_ids = [t.id for t in tasks]
    assignees: dict[int, User] = {}
    comment_counts: dict[int, int] = {}
    attach_counts: dict[int, int] = {}
    tag_map: dict[int, list[str]] = {tid: [] for tid in task_ids}
    if not task_ids:
        return assignees, comment_counts, attach_counts, tag_map

    user_ids = {t.assigned_user_id for t in tasks if t.assigned_user_id is not None}
    if user_ids:
        rows = await db.execute(select(User).where(User.id.in_(user_ids)))
        assignees = {u.id: u for u in rows.scalars().all()}

    rows = await db.execute(
        select(Comment.task_id, func.count(Comment.id)).where(Comment.task_id.in_(task_ids)).group_by(Comment.task_id)
    )
    count_pairs = cast("list[tuple[Any, Any]]", rows.tuples().all())
    comment_counts = {int(a): int(b) for a, b in count_pairs}

    rows = await db.execute(
        select(Attachment.task_id, func.count(Attachment.id)).where(Attachment.task_id.in_(task_ids)).group_by(Attachment.task_id)
    )
    count_pairs = cast("list[tuple[Any, Any]]", rows.tuples().all())
    attach_counts = {int(a): int(b) for a, b in count_pairs}

    rows = await db.execute(
        select(TaskTag.task_id, Tag.name)
        .join(Tag, Tag.id == TaskTag.tag_id)
        .where(TaskTag.task_id.in_(task_ids))
        .order_by(Tag.name)
    )
    for tid, name in cast("list[tuple[Any, Any]]", rows.tuples().all()):
        tag_map.setdefault(int(tid), []).append(str(name))

    return assignees, comment_counts, attach_counts, tag_map


async def comments_for_task(db: AsyncSession, task_id: int) -> list[tuple[int, int]]:
    """(comment_id, user_id) for a task."""
    rows = await db.execute(
        select(Comment.id, Comment.user_id).where(Comment.task_id == task_id).order_by(Comment.id)
    )
    return [(int(r[0]), int(r[1])) for r in rows.all()]
