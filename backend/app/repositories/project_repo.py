from __future__ import annotations

from sqlalchemy import case, func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models import Project, ProjectMember, Task, Team, TeamMember, User


async def accessible_project_ids(db: AsyncSession, user_id: int) -> set[int]:
    """All project ids the user can access (owner, direct member, or via team)."""
    q_owner = select(Project.id).where(Project.owner_id == user_id)
    q_member = select(ProjectMember.project_id).where(ProjectMember.user_id == user_id)
    q_team = (
        select(Project.id)
        .join(TeamMember, TeamMember.team_id == Project.team_id)
        .where(TeamMember.user_id == user_id, Project.team_id.is_not(None))
    )
    rows = await db.execute(q_owner.union(q_member, q_team))
    return {int(r[0]) for r in rows.all()}


async def get_project(db: AsyncSession, project_id: int) -> Project | None:
    return await db.get(Project, project_id)


async def task_counts(db: AsyncSession, project_ids: list[int]) -> dict[int, tuple[int, int]]:
    """project_id -> (total_tasks, completed_tasks)."""
    if not project_ids:
        return {}
    rows = await db.execute(
        select(
            Task.project_id,
            func.count(Task.id),
            func.sum(case((Task.status == "completed", 1), else_=0)),
        )
        .where(Task.project_id.in_(project_ids))
        .group_by(Task.project_id)
    )
    return {int(pid): (int(total), int(completed or 0)) for pid, total, completed in rows.all()}


async def members_for_projects(
    db: AsyncSession, project_ids: list[int]
) -> dict[int, list[tuple[int, str, str | None, str]]]:
    """project_id -> [(user_id, username, avatar_url, role), ...]."""
    if not project_ids:
        return {}
    rows = await db.execute(
        select(ProjectMember.project_id, ProjectMember.user_id, ProjectMember.role, User.username, User.avatar_url)
        .join(User, User.id == ProjectMember.user_id)
        .where(ProjectMember.project_id.in_(project_ids))
        .order_by(ProjectMember.id)
    )
    out: dict[int, list[tuple[int, str, str | None, str]]] = {pid: [] for pid in project_ids}
    for pid, uid, role, username, avatar in rows.all():
        out.setdefault(int(pid), []).append((int(uid), str(username), avatar, str(role)))
    return out


async def teams_for_user(db: AsyncSession, user_id: int) -> list[Team]:
    rows = await db.execute(
        select(Team)
        .outerjoin(TeamMember, TeamMember.team_id == Team.id)
        .where((Team.owner_id == user_id) | (TeamMember.user_id == user_id))
        .order_by(Team.id)
    )
    # de-dup teams that appear via both owner and membership
    seen: dict[int, Team] = {}
    for t in rows.scalars().all():
        seen.setdefault(t.id, t)
    return list(seen.values())


async def team_members(db: AsyncSession, team_id: int) -> list[tuple[int, str, str, str | None, str, object]]:
    rows = await db.execute(
        select(TeamMember.user_id, TeamMember.role, TeamMember.joined_at, User.username, User.email, User.avatar_url)
        .join(User, User.id == TeamMember.user_id)
        .where(TeamMember.team_id == team_id)
        .order_by(TeamMember.id)
    )
    return [(int(uid), str(un), str(em), av, str(role), ja) for uid, role, ja, un, em, av in rows.all()]
