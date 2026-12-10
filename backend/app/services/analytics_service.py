"""Analytics endpoints scoped to projects the caller can access.

Scoping decision (see DEVIATIONS.md): archived projects are excluded.

Aggregations run in SQL (``repositories/analytics_repo.py``) — one grouped or
scalar pass per endpoint instead of loading full task rows into Python.  The
service layer only formats repository rows into the API response shapes.
"""
from __future__ import annotations

from datetime import date, timedelta
from typing import Any

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.security import utcnow
from app.models import Project, ProjectMember, TeamMember, User
from app.repositories import activity_repo, analytics_repo, project_repo
from app.schemas.builders import activity_out
from app.schemas.common import PRIORITIES, TASK_STATUSES

UPCOMING_WINDOW_DAYS = 7
UPCOMING_LIMIT = 10
WEEK_BUCKETS = 12


async def _scope_projects(db: AsyncSession, user: User) -> list[Project]:
    ids = await project_repo.accessible_project_ids(db, user.id)
    if not ids:
        return []
    rows = await db.execute(
        select(Project).where(Project.id.in_(ids), Project.status != "archived")
    )
    return list(rows.scalars().all())


def _week_start(d: date) -> date:
    return d - timedelta(days=d.weekday())


def _week_buckets(today: date, weeks: int = WEEK_BUCKETS) -> list[date]:
    start = _week_start(today) - timedelta(weeks=weeks - 1)
    return [start + timedelta(weeks=i) for i in range(weeks)]


def _rounded_hours(value: float | None) -> float:
    return round(value, 1) if value is not None else 0.0


async def overview(db: AsyncSession, user: User) -> dict[str, Any]:
    now = utcnow()
    today = now.date()
    projects = await _scope_projects(db, user)
    pids = [p.id for p in projects]

    if pids:
        counts = await analytics_repo.overview_counts(
            db, pids, today, now - timedelta(days=7), now - timedelta(days=30)
        )
        avg_hours = await analytics_repo.avg_completion_hours(db, pids)
        upcoming_rows = await analytics_repo.upcoming_deadlines(
            db, pids, today, UPCOMING_WINDOW_DAYS, UPCOMING_LIMIT
        )
    else:
        counts = {
            "total": 0,
            "completed": 0,
            "active": 0,
            "overdue": 0,
            "completed_7": 0,
            "completed_30": 0,
        }
        avg_hours = None
        upcoming_rows = []

    upcoming = [
        {
            "task_id": row[0],
            "title": row[1],
            "due_date": row[2].isoformat(),
            "project_id": row[3],
            "project_name": row[4],
            "assignee": (
                {"id": row[5], "username": row[6], "avatar_url": row[7]}
                if row[5] is not None
                else None
            ),
        }
        for row in upcoming_rows
    ]

    # Mirror the team scoping of GET /api/activity (api/activity.py): rows
    # tagged with a team the viewer belongs to, plus the viewer's own
    # project-less audit rows. Without team_ids/viewer_id the dashboard's
    # recent_activity silently dropped every team.* row that the global
    # feed shows. (Project scoping stays pids — archived projects are
    # excluded from analytics, DEVIATIONS.md #8.)
    team_ids = set(
        (
            await db.execute(
                select(TeamMember.team_id).where(TeamMember.user_id == user.id)
            )
        ).scalars().all()
    )
    logs = await activity_repo.list_activity(
        db, set(pids), None, 10, team_ids=team_ids, viewer_id=user.id
    )
    actors = await activity_repo.actors_for(db, logs)

    total = counts["total"]
    completed = counts["completed"]
    return {
        "total_projects": len(projects),
        "active_tasks": counts["active"],
        "completed_tasks": completed,
        "overdue_tasks": counts["overdue"],
        "upcoming_deadlines": upcoming,
        "recent_activity": [
            activity_out(a, actors.get(a.user_id) if a.user_id is not None else None)
            for a in logs
        ],
        "tasks_completed_last_7_days": counts["completed_7"],
        "tasks_completed_last_30_days": counts["completed_30"],
        "avg_completion_hours": _rounded_hours(avg_hours),
        "completion_rate": round(completed / total, 2) if total else 0.0,
    }


async def task_analytics(db: AsyncSession, user: User) -> dict[str, Any]:
    now = utcnow()
    today = now.date()
    projects = await _scope_projects(db, user)
    pids = [p.id for p in projects]
    weeks = _week_buckets(today)

    summary: dict[str, int] = {"total": 0, "overdue": 0, "created_30": 0, "completed_30": 0}
    status_counts: dict[str, int] = {}
    priority_counts: dict[str, int] = {}
    week_counts: dict[date, int] = {}
    avg_hours: float | None = None
    if pids:
        summary = await analytics_repo.task_summary(
            db, pids, today, now - timedelta(days=30)
        )
        status_counts = await analytics_repo.status_counts(db, pids)
        priority_counts = await analytics_repo.priority_counts(db, pids)
        week_counts = await analytics_repo.completed_per_week(
            db, pids, weeks[0], weeks[-1]
        )
        avg_hours = await analytics_repo.avg_completion_hours(db, pids)

    by_status = {s: status_counts.get(s, 0) for s in TASK_STATUSES}
    by_priority = {p: priority_counts.get(p, 0) for p in PRIORITIES}
    per_week = {ws: week_counts.get(ws, 0) for ws in weeks}

    total = summary["total"]
    return {
        "completed_per_week": [
            {"week_start": ws.isoformat(), "count": c} for ws, c in per_week.items()
        ],
        "created_per_status": [{"status": s, "count": c} for s, c in by_status.items()],
        "tasks_by_priority": [{"priority": p, "count": c} for p, c in by_priority.items()],
        "overdue_percentage": round(summary["overdue"] / total, 2) if total else 0.0,
        "avg_completion_hours": _rounded_hours(avg_hours),
        "total_created_last_30_days": summary["created_30"],
        "total_completed_last_30_days": summary["completed_30"],
    }


async def project_analytics(db: AsyncSession, user: User) -> dict[str, Any]:
    today = utcnow().date()
    projects = await _scope_projects(db, user)
    pids = [p.id for p in projects]
    rollup = await analytics_repo.project_rollup(db, pids, today) if pids else {}
    items = []
    for p in projects:
        total, completed, overdue = rollup.get(p.id, (0, 0, 0))
        items.append(
            {
                "project_id": p.id,
                "name": p.name,
                "status": p.status,
                "total_tasks": total,
                "completed_tasks": completed,
                "completion_percentage": round(completed / total, 2) if total else 0.0,
                "overdue_percentage": round(overdue / total, 2) if total else 0.0,
                "deadline": p.deadline.isoformat() if p.deadline else None,
            }
        )
    return {"items": items}


async def team_analytics(db: AsyncSession, user: User) -> dict[str, Any]:
    today = utcnow().date()
    projects = await _scope_projects(db, user)
    pids = {p.id for p in projects}
    if not pids:
        return {"members": [], "team_avg_completion_hours": 0.0, "completed_per_user_per_week": []}

    member_ids: set[int] = {p.owner_id for p in projects}
    rows = await db.execute(select(ProjectMember.user_id).where(ProjectMember.project_id.in_(pids)))
    member_ids.update(int(r[0]) for r in rows.all())
    rows = await db.execute(
        select(TeamMember.user_id)
        .join(Project, Project.team_id == TeamMember.team_id)
        .where(Project.id.in_(pids))
    )
    member_ids.update(int(r[0]) for r in rows.all())

    users = (
        await db.execute(select(User).where(User.id.in_(member_ids)))
    ).scalars().all()

    pid_list = sorted(pids)
    # One GROUP BY assigned_user_id pass each instead of rescanning the task
    # list per member.
    user_rollup = await analytics_repo.team_user_rollup(db, pid_list, today)
    weeks = _week_buckets(today)
    week_by_user = await analytics_repo.team_weekly(db, pid_list, weeks[0], weeks[-1])
    team_avg_hours = await analytics_repo.avg_completion_hours(db, pid_list)

    members: list[dict[str, Any]] = []
    for u in users:
        stats = user_rollup.get(
            u.id, {"assigned": 0, "completed": 0, "overdue": 0, "avg_hours": None}
        )
        members.append(
            {
                "user_id": u.id,
                "username": u.username,
                "tasks_assigned": stats["assigned"],
                "tasks_completed": stats["completed"],
                "overdue": stats["overdue"],
                "avg_completion_hours": _rounded_hours(stats["avg_hours"]),
            }
        )
    members.sort(key=lambda m: (-m["tasks_completed"], m["user_id"]))

    per_user_per_week = []
    for ws in weeks:
        entry: dict[str, int] = {}
        for u in users:
            c = week_by_user.get(u.id, {}).get(ws, 0)
            if c:
                entry[str(u.id)] = c
        per_user_per_week.append({"week_start": ws.isoformat(), "per_user": entry})

    return {
        "members": members,
        "team_avg_completion_hours": _rounded_hours(team_avg_hours),
        "completed_per_user_per_week": per_user_per_week,
    }