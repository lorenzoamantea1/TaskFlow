"""Analytics aggregations scoped to projects the caller can access.

Scoping decision (see DEVIATIONS.md): archived projects are excluded.
Aggregations run in Python over scoped rows for SQLite/Postgres portability.
"""
from __future__ import annotations

from datetime import date, timedelta
from typing import Any

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.security import utcnow
from app.models import Project, ProjectMember, Task, TeamMember, User
from app.repositories import activity_repo, project_repo
from app.schemas.builders import activity_out, user_min
from app.schemas.common import PRIORITIES, TASK_STATUSES

UPCOMING_WINDOW_DAYS = 7


async def _scope_projects(db: AsyncSession, user: User) -> list[Project]:
    ids = await project_repo.accessible_project_ids(db, user.id)
    if not ids:
        return []
    rows = await db.execute(
        select(Project).where(Project.id.in_(ids), Project.status != "archived")
    )
    return list(rows.scalars().all())


def _hours(task: Task) -> float | None:
    if task.completed_at is None:
        return None
    return (task.completed_at - task.created_at).total_seconds() / 3600.0


def _avg_hours(tasks: list[Task]) -> float:
    values = [h for h in (_hours(t) for t in tasks) if h is not None and h >= 0]
    if not values:
        return 0.0
    return round(sum(values) / len(values), 1)


def _week_start(d: date) -> date:
    return d - timedelta(days=d.weekday())


def _week_buckets(today: date, weeks: int = 12) -> list[date]:
    start = _week_start(today) - timedelta(weeks=weeks - 1)
    return [start + timedelta(weeks=i) for i in range(weeks)]


def _is_overdue(t: Task, today: date) -> bool:
    return t.due_date is not None and t.due_date < today and t.status != "completed"


async def _all_tasks(db: AsyncSession, pids: list[int]) -> list[Task]:
    if not pids:
        return []
    return list((await db.execute(select(Task).where(Task.project_id.in_(pids)))).scalars().all())


async def overview(db: AsyncSession, user: User) -> dict[str, Any]:
    now = utcnow()
    today = now.date()
    projects = await _scope_projects(db, user)
    pids = [p.id for p in projects]
    name_by_pid = {p.id: p.name for p in projects}

    tasks = await _all_tasks(db, pids)

    assignees = {}
    if any(t.assigned_user_id for t in tasks):
        rows = await db.execute(select(User).where(User.id.in_({t.assigned_user_id for t in tasks if t.assigned_user_id})))
        assignees = {u.id: u for u in rows.scalars().all()}

    total = len(tasks)
    completed = [t for t in tasks if t.status == "completed"]
    active = [t for t in tasks if t.status != "completed"]
    overdue = [t for t in tasks if _is_overdue(t, today)]

    # Pair each task with its (already filtered non-null) due date so the
    # comprehension type carries `date` instead of `date | None`.
    dated_upcoming = [
        (t, t.due_date)
        for t in tasks
        if t.status != "completed"
        and t.due_date is not None
        and today <= t.due_date <= today + timedelta(days=UPCOMING_WINDOW_DAYS)
    ]
    dated_upcoming.sort(key=lambda pair: pair[1])
    upcoming = [
        {
            "task_id": t.id,
            "title": t.title,
            "due_date": due.isoformat(),
            "project_id": t.project_id,
            "project_name": name_by_pid.get(t.project_id, ""),
            "assignee": user_min(assignees.get(t.assigned_user_id)) if t.assigned_user_id else None,
        }
        for t, due in dated_upcoming[:10]
    ]

    logs = await activity_repo.list_activity(db, set(pids), None, 10)
    actors = await activity_repo.actors_for(db, logs)

    def completed_since(days: int) -> int:
        cutoff = now - timedelta(days=days)
        return sum(1 for t in completed if t.completed_at and t.completed_at >= cutoff)

    return {
        "total_projects": len(projects),
        "active_tasks": len(active),
        "completed_tasks": len(completed),
        "overdue_tasks": len(overdue),
        "upcoming_deadlines": upcoming,
        "recent_activity": [
            activity_out(a, actors.get(a.user_id) if a.user_id is not None else None)
            for a in logs
        ],
        "tasks_completed_last_7_days": completed_since(7),
        "tasks_completed_last_30_days": completed_since(30),
        "avg_completion_hours": _avg_hours(completed),
        "completion_rate": round(len(completed) / total, 2) if total else 0.0,
    }


async def task_analytics(db: AsyncSession, user: User) -> dict[str, Any]:
    now = utcnow()
    today = now.date()
    projects = await _scope_projects(db, user)
    pids = [p.id for p in projects]
    tasks = await _all_tasks(db, pids)

    completed = [t for t in tasks if t.status == "completed"]
    overdue = [t for t in tasks if _is_overdue(t, today)]

    per_week = {ws: 0 for ws in _week_buckets(today)}
    for t in completed:
        if t.completed_at:
            ws = _week_start(t.completed_at.date())
            if ws in per_week:
                per_week[ws] += 1

    by_status = {s: 0 for s in TASK_STATUSES}
    by_priority = {p: 0 for p in PRIORITIES}
    for t in tasks:
        by_status[t.status] = by_status.get(t.status, 0) + 1
        by_priority[t.priority] = by_priority.get(t.priority, 0) + 1

    created_30 = sum(1 for t in tasks if t.created_at >= now - timedelta(days=30))
    completed_30 = sum(1 for t in completed if t.completed_at and t.completed_at >= now - timedelta(days=30))

    total = len(tasks)
    return {
        "completed_per_week": [{"week_start": ws.isoformat(), "count": c} for ws, c in per_week.items()],
        "created_per_status": [{"status": s, "count": c} for s, c in by_status.items()],
        "tasks_by_priority": [{"priority": p, "count": c} for p, c in by_priority.items()],
        "overdue_percentage": round(len(overdue) / total, 2) if total else 0.0,
        "avg_completion_hours": _avg_hours(completed),
        "total_created_last_30_days": created_30,
        "total_completed_last_30_days": completed_30,
    }


async def project_analytics(db: AsyncSession, user: User) -> dict[str, Any]:
    today = utcnow().date()
    projects = await _scope_projects(db, user)
    pids = [p.id for p in projects]
    tasks = await _all_tasks(db, pids)
    by_pid: dict[int, list[Task]] = {}
    for t in tasks:
        by_pid.setdefault(t.project_id, []).append(t)
    items = []
    for p in projects:
        pt = by_pid.get(p.id, [])
        total = len(pt)
        completed = sum(1 for t in pt if t.status == "completed")
        overdue = sum(1 for t in pt if _is_overdue(t, today))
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

    tasks = (await db.execute(select(Task).where(Task.project_id.in_(pids)))).scalars().all()
    assigned = [t for t in tasks if t.assigned_user_id is not None]

    weeks = _week_buckets(today)
    week_index = {ws: i for i, ws in enumerate(weeks)}
    per_user_week: dict[int, list[int]] = {u.id: [0] * len(weeks) for u in users}

    members: list[dict[str, Any]] = []
    for u in users:
        ut = [t for t in assigned if t.assigned_user_id == u.id]
        completed = [t for t in ut if t.status == "completed"]
        overdue = [t for t in ut if _is_overdue(t, today)]
        for t in completed:
            if t.completed_at:
                ws = _week_start(t.completed_at.date())
                idx = week_index.get(ws)
                if idx is not None:
                    per_user_week[u.id][idx] += 1
        members.append(
            {
                "user_id": u.id,
                "username": u.username,
                "tasks_assigned": len(ut),
                "tasks_completed": len(completed),
                "overdue": len(overdue),
                "avg_completion_hours": _avg_hours(completed),
            }
        )
    members.sort(key=lambda m: (-m["tasks_completed"], m["user_id"]))

    all_completed = [t for t in tasks if t.status == "completed"]
    per_user_per_week = []
    for i, ws in enumerate(weeks):
        entry: dict[str, int] = {}
        for u in users:
            c = per_user_week[u.id][i]
            if c:
                entry[str(u.id)] = c
        per_user_per_week.append({"week_start": ws.isoformat(), "per_user": entry})

    return {
        "members": members,
        "team_avg_completion_hours": _avg_hours(all_completed),
        "completed_per_user_per_week": per_user_per_week,
    }
