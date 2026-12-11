from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.database import commit_and_outbox, get_db
from app.core.deps import get_current_user
from app.models import ActivityLog, User
from app.repositories import activity_repo, tag_repo
from app.schemas.builders import activity_out
from app.schemas.common import PRIORITIES, PROJECT_STATUSES, envelope
from app.schemas.project import (
    ArchiveRequest,
    MemberAddRequest,
    MemberRoleRequest,
    ProjectCreate,
    ProjectUpdate,
)
from app.services import project_service, task_service
from app.services.permissions import require_project_role

router = APIRouter(prefix="/projects", tags=["projects"])


@router.get("")
async def list_projects(
    status: str | None = Query(default=None),
    priority: str | None = Query(default=None),
    team_id: int | None = Query(default=None),
    q: str | None = Query(default=None),
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=20, ge=1, le=100),
    db: AsyncSession = Depends(get_db),
    user: User = Depends(get_current_user),
):
    if status is not None and status not in PROJECT_STATUSES:
        raise HTTPException(status_code=422, detail=f"invalid status '{status}'")
    if priority is not None and priority not in PRIORITIES:
        raise HTTPException(status_code=422, detail=f"invalid priority '{priority}'")
    items, total = await project_service.list_projects(
        db, user, status, priority, team_id, q, page, page_size
    )
    return envelope(items, total, page, page_size)


@router.post("", status_code=201)
async def create_project(
    body: ProjectCreate,
    db: AsyncSession = Depends(get_db),
    user: User = Depends(get_current_user),
):
    out = await project_service.create_project(db, user, body.model_dump())
    await commit_and_outbox(db)
    return out


@router.get("/{project_id}")
async def get_project(
    project_id: int,
    db: AsyncSession = Depends(get_db),
    user: User = Depends(get_current_user),
):
    project = await project_service.get_project_or_404(db, project_id)
    return await project_service.get_project_detail(db, project, user)


@router.put("/{project_id}")
async def update_project(
    project_id: int,
    body: ProjectUpdate,
    db: AsyncSession = Depends(get_db),
    user: User = Depends(get_current_user),
):
    project = await project_service.get_project_or_404(db, project_id)
    data = body.model_dump(exclude_unset=True)
    out = await project_service.update_project(db, project, user, data, set(data.keys()))
    await commit_and_outbox(db)
    return out


@router.delete("/{project_id}")
async def delete_project(
    project_id: int,
    db: AsyncSession = Depends(get_db),
    user: User = Depends(get_current_user),
):
    project = await project_service.get_project_or_404(db, project_id)
    await project_service.delete_project(db, project, user)
    await commit_and_outbox(db)
    return {"ok": True}


@router.post("/{project_id}/archive")
async def archive_project(
    project_id: int,
    body: ArchiveRequest,
    db: AsyncSession = Depends(get_db),
    user: User = Depends(get_current_user),
):
    project = await project_service.get_project_or_404(db, project_id)
    out = await project_service.archive_project(db, project, user, body.archived)
    await commit_and_outbox(db)
    return out


@router.post("/{project_id}/members", status_code=201)
async def add_member(
    project_id: int,
    body: MemberAddRequest,
    db: AsyncSession = Depends(get_db),
    user: User = Depends(get_current_user),
):
    project = await project_service.get_project_or_404(db, project_id)
    out = await project_service.add_member(db, project, user, body.email, body.role)
    await commit_and_outbox(db)
    return out


@router.delete("/{project_id}/members/{user_id}")
async def remove_member(
    project_id: int,
    user_id: int,
    db: AsyncSession = Depends(get_db),
    user: User = Depends(get_current_user),
):
    project = await project_service.get_project_or_404(db, project_id)
    await project_service.remove_member(db, project, user, user_id)
    await commit_and_outbox(db)
    return {"ok": True}


@router.patch("/{project_id}/members/{user_id}")
async def update_member_role(
    project_id: int,
    user_id: int,
    body: MemberRoleRequest,
    db: AsyncSession = Depends(get_db),
    user: User = Depends(get_current_user),
):
    project = await project_service.get_project_or_404(db, project_id)
    out = await project_service.update_member_role(db, project, user, user_id, body.role)
    await commit_and_outbox(db)
    return out


@router.get("/{project_id}/tasks")
async def project_tasks(
    project_id: int,
    db: AsyncSession = Depends(get_db),
    user: User = Depends(get_current_user),
):
    project = await project_service.get_project_or_404(db, project_id)
    items = await task_service.list_project_tasks(db, project, user)
    return {"items": items}


@router.get("/{project_id}/tags")
async def project_tags(
    project_id: int,
    db: AsyncSession = Depends(get_db),
    user: User = Depends(get_current_user),
):
    project = await project_service.get_project_or_404(db, project_id)
    await require_project_role(db, project, user.id, "viewer")
    tags = await tag_repo.tags_for_project(db, project.id)
    return {"items": [{"id": tid, "name": name} for tid, name in tags]}


@router.get("/{project_id}/activity")
async def project_activity(
    project_id: int,
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=20, ge=1, le=100),
    db: AsyncSession = Depends(get_db),
    user: User = Depends(get_current_user),
):
    project = await project_service.get_project_or_404(db, project_id)
    await require_project_role(db, project, user.id, "viewer")
    total = (
        await db.execute(
            select(func.count(ActivityLog.id)).where(ActivityLog.project_id == project.id)
        )
    ).scalar_one()
    rows = await db.execute(
        select(ActivityLog)
        .where(ActivityLog.project_id == project.id)
        .order_by(ActivityLog.created_at.desc(), ActivityLog.id.desc())
        .offset((page - 1) * page_size)
        .limit(page_size)
    )
    logs = list(rows.scalars().all())
    actors = await activity_repo.actors_for(db, logs)
    items = [
        activity_out(a, actors.get(a.user_id) if a.user_id is not None else None)
        for a in logs
    ]
    return envelope(items, int(total), page, page_size)
