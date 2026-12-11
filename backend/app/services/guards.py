"""Write-path guards shared across the task/comment/attachment domains.

Archived projects are read-only (Batch 6, DEVIATIONS.md item 6): history
stays reachable but every write fails with 409. The rule used to live
verbatim in three services; one home keeps the status code and message
consistent (tests assert the exact detail string).
"""
from __future__ import annotations

from fastapi import HTTPException
from sqlalchemy.ext.asyncio import AsyncSession

from app.models import Project, Task, User
from app.repositories import project_repo
from app.services.permissions import require_project_role

ARCHIVED_DETAIL = "This project is archived — unarchive it to make changes."


async def task_access(
    db: AsyncSession, task: Task, user: User, minimum: str = "viewer"
) -> Project:
    """Load the task's project and enforce the minimum role (404 if the task
    or its project is gone, so existence never leaks)."""
    project = await project_repo.get_project(db, task.project_id)
    if project is None:
        raise HTTPException(status_code=404, detail="Task not found")
    await require_project_role(db, project, user.id, minimum)
    return project


async def require_task_write(
    db: AsyncSession, task: Task, user: User, minimum: str = "member"
) -> Project:
    """Role gate + archive gate for task-scoped writes (tasks, comments,
    attachments). One call replaces the task_access + require_project_active
    pair that used to be repeated across three services (audit M5)."""
    project = await task_access(db, task, user, minimum)
    require_project_active(project)
    return project


def require_project_active(project: Project) -> None:
    """409 for every write when the project is archived.

    Call after the RBAC check (a non-member must not learn the project is
    archived) and wherever the project row is already loaded.
    """
    if project.status == "archived":
        raise HTTPException(status_code=409, detail=ARCHIVED_DETAIL)
