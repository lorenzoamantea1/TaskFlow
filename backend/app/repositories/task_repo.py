from __future__ import annotations

import math
from datetime import date
from typing import Any, cast

from sqlalchemy import TextClause, case, func, or_, select, text
from sqlalchemy.ext.asyncio import AsyncSession

from app.models import Attachment, Comment, Subtask, Tag, Task, TaskTag, User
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


# --- Kanban position management (IMPROVEMENT_PLAN 4.4) -----------------------
#
# `position` is a float ascending inside each (project, status) column. The
# client's move payload carries a *hint* only: the final position is recomputed
# server-side between the real neighbours of the destination column, so stale
# client caches can never corrupt ordering and repeated midpoint insertions
# cannot underflow the floats. All position writes for a column take a
# transaction-scoped advisory lock first, so concurrent creates/moves on the
# same column serialize end-to-end.

#: Default spacing between adjacent positions; new tasks append at max + gap.
POSITION_GAP = 1000.0

#: When the gap between adjacent positions in a column drops below this, the
#: column is renormalized to evenly spaced integers (1000, 2000, ...). Every
#: midpoint insertion halves the local gap, so without renormalization
#: positions would eventually collapse to equal floats (only the `id`
#: tiebreak would keep ordering deterministic).
POSITION_MIN_GAP = 1e-6


def _column_lock_key(project_id: int, status: str) -> str:
    return f"taskflow:task_position:{project_id}:{status}"


def column_lock_statement(key: str) -> TextClause:
    """Transaction-scoped PostgreSQL advisory lock on a text key.

    `pg_advisory_xact_lock` is held until the transaction commits/rolls back,
    which covers the whole read-recompute-write of the column. Exposed as a
    separate builder so tests can compile it against the Postgres dialect.
    """
    return text("SELECT pg_advisory_xact_lock(hashtext(:key))").bindparams(key=key)


async def lock_task_column(db: AsyncSession, project_id: int, status: str) -> None:
    """Serialize position writes for one (project, status) column.

    PostgreSQL only: takes `pg_advisory_xact_lock(hashtext(key))` for the rest
    of the transaction. On other dialects (SQLite in tests) this is a no-op —
    SQLite has no advisory locks and serializes writers at the database level;
    true cross-session concurrency therefore cannot be exercised in tests.
    """
    bind = db.bind
    if bind is None or bind.dialect.name != "postgresql":
        return
    await db.execute(column_lock_statement(_column_lock_key(project_id, status)))


async def lock_subtask_positions(db: AsyncSession, task_id: int) -> None:
    """Serialize subtask position writes for one task.

    Same pattern as ``lock_task_column``: a transaction-scoped advisory lock,
    a no-op on dialects without advisory locks (SQLite serializes writers at
    the database level). Concurrent subtask creates previously computed the
    same max+gap position — harmless ordering-wise thanks to the id tiebreak,
    but inconsistent with the board's rigor (audit L6).
    """
    bind = db.bind
    if bind is None or bind.dialect.name != "postgresql":
        return
    await db.execute(
        column_lock_statement(f"taskflow:subtask_position:{task_id}")
    )


async def column_tasks(
    db: AsyncSession, project_id: int, status: str, exclude_task_id: int | None = None
) -> list[Task]:
    """Tasks of one column in board order (position asc, id as tiebreak)."""
    stmt = select(Task).where(Task.project_id == project_id, Task.status == status)
    if exclude_task_id is not None:
        stmt = stmt.where(Task.id != exclude_task_id)
    rows = await db.execute(stmt.order_by(Task.position.asc(), Task.id.asc()))
    return list(rows.scalars().all())


async def next_column_position(db: AsyncSession, project_id: int, status: str) -> float:
    """Position for a new task appended to the column: max(position) + gap.

    Must be called while holding `lock_task_column` for (project, status) so
    concurrent creates cannot collide (the old `1000 * count` scheme reused
    positions after deletions and under concurrency).
    """
    top = (
        await db.execute(
            select(func.max(Task.position)).where(
                Task.project_id == project_id, Task.status == status
            )
        )
    ).scalar_one()
    return float(top) + POSITION_GAP if top is not None else POSITION_GAP


async def renormalize_column(
    db: AsyncSession, project_id: int, status: str, exclude_task_id: int | None = None
) -> None:
    """Rewrite the column's positions to evenly spaced integers (1000, 2000, ...).

    Preserves the current (position, id) ordering. Must be called while
    holding `lock_task_column` for (project, status).
    """
    tasks = await column_tasks(db, project_id, status, exclude_task_id)
    for i, t in enumerate(tasks, start=1):
        t.position = POSITION_GAP * i


def _min_gap(tasks: list[Task]) -> float:
    """Smallest adjacent-position gap in a board-ordered column (inf if <2)."""
    return min(
        (b.position - a.position for a, b in zip(tasks, tasks[1:], strict=False)),
        default=math.inf,
    )


async def recompute_move_position(
    db: AsyncSession, project_id: int, status: str, task_id: int, hint: float
) -> float:
    """Server-side position for a Kanban drop into (project, status).

    Takes the column's advisory lock, reads the real neighbours, renormalizes
    the column when the smallest adjacent gap collapsed below
    `POSITION_MIN_GAP`, then derives the final position between the neighbours
    bracketing `hint` (the client-supplied float, used only to pick the slot):

    * between two neighbours -> midpoint;
    * after the last neighbour -> last + POSITION_GAP (append);
    * before the first neighbour -> first - POSITION_GAP (prepend);
    * empty column -> POSITION_GAP.

    The moved task itself is excluded from the neighbour read, so in-column
    reorders work too.
    """
    await lock_task_column(db, project_id, status)
    tasks = await column_tasks(db, project_id, status, exclude_task_id=task_id)
    if _min_gap(tasks) < POSITION_MIN_GAP:
        await renormalize_column(db, project_id, status, exclude_task_id=task_id)
        # renormalize_column mutated the same ORM objects in place, preserving
        # their board order, so `tasks` is still correctly sorted.
    idx = len(tasks)
    for i, t in enumerate(tasks):
        if t.position > hint:
            idx = i
            break
    before = tasks[idx - 1] if idx > 0 else None
    after = tasks[idx] if idx < len(tasks) else None
    if before is not None and after is not None:
        return (before.position + after.position) / 2.0
    if before is not None:
        return before.position + POSITION_GAP
    if after is not None:
        return after.position - POSITION_GAP
    return POSITION_GAP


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

    # Assignee + both counts ride ONE statement (LEFT JOIN + two correlated
    # scalar subqueries — audit-5 P3-5/P2-2): three round-trips per request
    # collapsed into one, which also shrinks the advisory-lock window that
    # spans build_task_out on every task write.
    comment_count_sq = (
        select(func.count(Comment.id))
        .where(Comment.task_id == Task.id)
        .scalar_subquery()
    )
    attach_count_sq = (
        select(func.count(Attachment.id))
        .where(Attachment.task_id == Task.id)
        .scalar_subquery()
    )
    rows = await db.execute(
        select(Task.id, User, comment_count_sq, attach_count_sq)
        .outerjoin(User, User.id == Task.assigned_user_id)
        .where(Task.id.in_(task_ids))
    )
    for task_id, user, comment_count, attach_count in cast(
        "list[tuple[Any, Any, Any, Any]]", rows.tuples().all()
    ):
        comment_counts[int(task_id)] = int(comment_count)
        attach_counts[int(task_id)] = int(attach_count)
        if user is not None:
            assignees[int(cast(User, user).id)] = user

    rows = await db.execute(
        select(TaskTag.task_id, Tag.name)
        .join(Tag, Tag.id == TaskTag.tag_id)
        .where(TaskTag.task_id.in_(task_ids))
        .order_by(Tag.name)
    )
    for tid, name in cast("list[tuple[Any, Any]]", rows.tuples().all()):
        tag_map.setdefault(int(tid), []).append(str(name))

    return assignees, comment_counts, attach_counts, tag_map


# --- Subtasks (Batch 6) ------------------------------------------------------
#
# Checklist items of a single task, ordered by position then id (same float
# gap style as board columns: new items append at max + POSITION_GAP).


async def list_subtasks(db: AsyncSession, task_id: int) -> list[Subtask]:
    rows = await db.execute(
        select(Subtask)
        .where(Subtask.task_id == task_id)
        .order_by(Subtask.position.asc(), Subtask.id.asc())
    )
    return list(rows.scalars().all())


async def get_subtask(db: AsyncSession, task_id: int, subtask_id: int) -> Subtask | None:
    """The subtask only when it belongs to ``task_id`` (404 otherwise)."""
    return (
        await db.execute(
            select(Subtask).where(Subtask.id == subtask_id, Subtask.task_id == task_id)
        )
    ).scalar_one_or_none()


async def next_subtask_position(db: AsyncSession, task_id: int) -> float:
    """Position for a new subtask appended to the task: max + gap (1000 if none)."""
    top = (
        await db.execute(
            select(func.max(Subtask.position)).where(Subtask.task_id == task_id)
        )
    ).scalar_one()
    return float(top) + POSITION_GAP if top is not None else POSITION_GAP


async def commenter_ids_for_task(db: AsyncSession, task_id: int) -> list[int]:
    """Distinct user ids that commented on a task (notification fan-out).

    ``DISTINCT`` instead of loading every comment row: busy tasks would
    otherwise transfer one row per comment just to build a target set
    (audit-5 runner-up).
    """
    rows = await db.execute(
        select(Comment.user_id).where(Comment.task_id == task_id).distinct()
    )
    return [int(r[0]) for r in rows.all()]
