"""Shared RBAC: effective project role resolution + enforcement helpers.

Resolution order (contract): project owner -> explicit project_members role ->
team-derived role (role in project.team).
"""
from __future__ import annotations

from fastapi import HTTPException
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models import Project, ProjectMember, TeamMember

ROLE_ORDER = {"viewer": 0, "member": 1, "admin": 2, "owner": 3}


def has_role(role: str | None, minimum: str) -> bool:
    if role is None:
        return False
    return ROLE_ORDER.get(role, -1) >= ROLE_ORDER[minimum]


async def get_project_role(db: AsyncSession, project: Project, user_id: int) -> str | None:
    if project.owner_id == user_id:
        return "owner"
    row = (
        await db.execute(
            select(ProjectMember).where(
                ProjectMember.project_id == project.id, ProjectMember.user_id == user_id
            )
        )
    ).scalar_one_or_none()
    if row is not None:
        return row.role
    if project.team_id is not None:
        tm = (
            await db.execute(
                select(TeamMember).where(
                    TeamMember.team_id == project.team_id, TeamMember.user_id == user_id
                )
            )
        ).scalar_one_or_none()
        if tm is not None:
            return tm.role
    return None


async def require_project_role(
    db: AsyncSession, project: Project, user_id: int, minimum: str
) -> str:
    """403 when the user cannot access the project or lacks the minimum role."""
    role = await get_project_role(db, project, user_id)
    if role is None:
        raise HTTPException(status_code=403, detail="You do not have access to this project")
    if not has_role(role, minimum):
        raise HTTPException(status_code=403, detail=f"Requires '{minimum}' role or higher")
    return role
