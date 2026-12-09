"""SQL-side aggregations for the analytics endpoints (IMPROVEMENT_PLAN 4.2).

All task counting/bucketing happens in the database — the service layer only
formats rows.  Dialect notes:

* Tests run on SQLite, production on PostgreSQL.  The two aggregations that
  are not spelled identically on both dialects are the "Monday of the week"
  bucket and the completion-time delta, so both are expressed per dialect
  (``date_trunc`` / ``extract`` on Postgres; ``date(..., 'weekday 0',
  '-6 days')`` / ``julianday`` on SQLite).
* ``completed_at`` stores naive UTC datetimes (``core.security.utcnow``), so
  week buckets are UTC dates — the same semantics the previous Python
  aggregation had (``completed_at.date()`` minus its weekday offset).  No
  timezone conversion happens in either dialect.
"""
from __future__ import annotations

from datetime import date, datetime, timedelta
from typing import Any

from sqlalchemy import and_, case, extract, func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models import Project, Task, User

COMPLETED = "completed"


def _dialect(db: AsyncSession) -> str:
    return db.get_bind().dialect.name


def _week_start(col: Any, dialect: str) -> Any:
    """Monday 00:00 of the week containing ``col`` (UTC-date semantics)."""
    if dialect == "postgresql":
        return func.date_trunc("week", col)
    # SQLite: advance to the next Sunday (no-op when already Sunday), then
    # step back six days -> the Monday of the same ISO week.
    return func.date(col, "weekday 0", "-6 days")


def _hours_delta(dialect: str) -> Any:
    """Completion time in hours (``completed_at - created_at``), NULL-safe."""
    if dialect == "postgresql":
        return extract("epoch", Task.completed_at - Task.created_at) / 3600.0
    return (func.julianday(Task.completed_at) - func.julianday(Task.created_at)) * 24.0


def _as_date(value: Any) -> date:
    if isinstance(value, datetime):
        return value.date()
    if isinstance(value, date):
        return value
    return date.fromisoformat(str(value))


def _completed_cond() -> Any:
    return Task.status == COMPLETED


def _overdue_cond(today: date) -> Any:
    return and_(Task.due_date.is_not(None), Task.due_date < today, Task.status != COMPLETED)


async def overview_counts(
    db: AsyncSession, pids: list[int], today: date, cutoff_7: datetime, cutoff_30: datetime
) -> dict[str, int]:
    """One-pass scalar counts for ``/analytics/overview``."""
    completed = _completed_cond()
    row = (
        await db.execute(
            select(
                func.count(Task.id),
                func.sum(case((completed, 1), else_=0)),
                func.sum(case((Task.status != COMPLETED, 1), else_=0)),
                func.sum(case((_overdue_cond(today), 1), else_=0)),
                func.sum(case((and_(completed, Task.completed_at >= cutoff_7), 1), else_=0)),
                func.sum(case((and_(completed, Task.completed_at >= cutoff_30), 1), else_=0)),
            ).where(Task.project_id.in_(pids))
        )
    ).one()
    return {
        "total": int(row[0]),
        "completed": int(row[1] or 0),
        "active": int(row[2] or 0),
        "overdue": int(row[3] or 0),
        "completed_7": int(row[4] or 0),
        "completed_30": int(row[5] or 0),
    }


async def task_summary(
    db: AsyncSession, pids: list[int], today: date, cutoff_30: datetime
) -> dict[str, int]:
    """One-pass counts for ``/analytics/tasks`` (total/overdue/last-30-days)."""
    completed = _completed_cond()
    row = (
        await db.execute(
            select(
                func.count(Task.id),
                func.sum(case((_overdue_cond(today), 1), else_=0)),
                func.sum(case((Task.created_at >= cutoff_30, 1), else_=0)),
                func.sum(case((and_(completed, Task.completed_at >= cutoff_30), 1), else_=0)),
            ).where(Task.project_id.in_(pids))
        )
    ).one()
    return {
        "total": int(row[0]),
        "overdue": int(row[1] or 0),
        "created_30": int(row[2] or 0),
        "completed_30": int(row[3] or 0),
    }


async def avg_completion_hours(db: AsyncSession, pids: list[int]) -> float | None:
    """Mean completion time in hours over completed tasks (None when none).

    Mirrors the old Python helper: tasks without ``completed_at`` and
    negative deltas are excluded; rounding happens in the service layer.
    """
    hours = _hours_delta(_dialect(db))
    value = (
        await db.execute(
            select(
                func.avg(
                    case(
                        (
                            and_(
                                _completed_cond(),
                                Task.completed_at.is_not(None),
                                hours >= 0,
                            ),
                            hours,
                        )
                    )
                )
            ).where(Task.project_id.in_(pids))
        )
    ).scalar_one()
    return None if value is None else float(value)


async def upcoming_deadlines(
    db: AsyncSession, pids: list[int], today: date, window_days: int, limit: int
) -> list[Any]:
    """Non-completed tasks due within ``[today, today + window_days]``.

    Fetches only the columns the endpoint needs (plus assignee identity for
    ``user_min``), ordered by due date — replacing a full-row fetch + sort.
    Rows are ``(task_id, title, due_date, project_id, project_name,
    assignee_id, assignee_username, assignee_avatar_url)`` tuples.
    """
    rows = (
        await db.execute(
            select(
                Task.id,
                Task.title,
                Task.due_date,
                Task.project_id,
                Project.name,
                User.id,
                User.username,
                User.avatar_url,
            )
            .join(Project, Project.id == Task.project_id)
            .outerjoin(User, User.id == Task.assigned_user_id)
            .where(
                Task.project_id.in_(pids),
                Task.status != COMPLETED,
                Task.due_date.is_not(None),
                Task.due_date >= today,
                Task.due_date <= today + timedelta(days=window_days),
            )
            .order_by(Task.due_date, Task.id)
            .limit(limit)
        )
    ).all()
    return list(rows)


async def count_group_by(db: AsyncSession, pids: list[int], column: Any) -> dict[str, int]:
    """``{value: count}`` over all scoped tasks grouped by ``column``."""
    rows = (
        await db.execute(
            select(column, func.count(Task.id))
            .where(Task.project_id.in_(pids))
            .group_by(column)
        )
    ).all()
    return {str(value): int(count) for value, count in rows}


async def status_counts(db: AsyncSession, pids: list[int]) -> dict[str, int]:
    return await count_group_by(db, pids, Task.status)


async def priority_counts(db: AsyncSession, pids: list[int]) -> dict[str, int]:
    return await count_group_by(db, pids, Task.priority)


async def completed_per_week(
    db: AsyncSession, pids: list[int], first_week: date, last_week: date
) -> dict[date, int]:
    """Completed tasks per Monday-week bucket, one GROUP BY pass.

    Only buckets inside ``[first_week, last_week]`` are returned; the caller
    zero-fills the fixed window.  Weeks outside the window are excluded in
    SQL, matching the old ``if ws in per_week`` Python check.
    """
    dialect = _dialect(db)
    week = _week_start(Task.completed_at, dialect)
    rows = (
        await db.execute(
            select(week, func.count(Task.id))
            .where(
                Task.project_id.in_(pids),
                _completed_cond(),
                Task.completed_at.is_not(None),
                week >= first_week,
                week <= last_week,
            )
            .group_by(week)
        )
    ).all()
    return {_as_date(w): int(count) for w, count in rows}


async def project_rollup(db: AsyncSession, pids: list[int], today: date) -> dict[int, tuple[int, int, int]]:
    """``{project_id: (total, completed, overdue)}`` in one GROUP BY pass."""
    completed = _completed_cond()
    overdue = _overdue_cond(today)
    rows = (
        await db.execute(
            select(
                Task.project_id,
                func.count(Task.id),
                func.sum(case((completed, 1), else_=0)),
                func.sum(case((overdue, 1), else_=0)),
            )
            .where(Task.project_id.in_(pids))
            .group_by(Task.project_id)
        )
    ).all()
    return {
        int(pid): (int(total), int(comp or 0), int(over or 0))
        for pid, total, comp, over in rows
    }


async def team_user_rollup(
    db: AsyncSession, pids: list[int], today: date
) -> dict[int, dict[str, Any]]:
    """Per-assignee task roll-up in ONE ``GROUP BY assigned_user_id`` pass.

    Replaces the old O(users x tasks) rescan of the full task list.  Only
    assigned tasks are included (unassigned tasks belong to no member row).
    """
    completed = _completed_cond()
    overdue = _overdue_cond(today)
    hours = _hours_delta(_dialect(db))
    rows = (
        await db.execute(
            select(
                Task.assigned_user_id,
                func.count(Task.id),
                func.sum(case((completed, 1), else_=0)),
                func.sum(case((overdue, 1), else_=0)),
                func.avg(
                    case(
                        (
                            and_(
                                completed,
                                Task.completed_at.is_not(None),
                                hours >= 0,
                            ),
                            hours,
                        )
                    )
                ),
            )
            .where(Task.project_id.in_(pids), Task.assigned_user_id.is_not(None))
            .group_by(Task.assigned_user_id)
        )
    ).all()
    return {
        int(user_id): {
            "assigned": int(assigned),
            "completed": int(comp or 0),
            "overdue": int(over or 0),
            "avg_hours": None if avg is None else float(avg),
        }
        for user_id, assigned, comp, over, avg in rows
    }


async def team_weekly(
    db: AsyncSession, pids: list[int], first_week: date, last_week: date
) -> dict[int, dict[date, int]]:
    """``{user_id: {week_start: completed_count}}`` in one grouped pass."""
    dialect = _dialect(db)
    week = _week_start(Task.completed_at, dialect)
    rows = (
        await db.execute(
            select(Task.assigned_user_id, week, func.count(Task.id))
            .where(
                Task.project_id.in_(pids),
                Task.assigned_user_id.is_not(None),
                _completed_cond(),
                Task.completed_at.is_not(None),
                week >= first_week,
                week <= last_week,
            )
            .group_by(Task.assigned_user_id, week)
        )
    ).all()
    out: dict[int, dict[date, int]] = {}
    for user_id, week_start, count in rows:
        out.setdefault(int(user_id), {})[_as_date(week_start)] = int(count)
    return out