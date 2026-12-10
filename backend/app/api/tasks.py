from datetime import date

from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.database import commit_and_outbox, get_db
from app.core.deps import get_current_user
from app.core.security import utcnow
from app.models import User
from app.repositories import project_repo, task_repo
from app.schemas.builders import task_out
from app.schemas.common import PRIORITIES, TASK_STATUSES, envelope, paginate_params
from app.schemas.subtask import SubtaskCreate, SubtaskUpdate
from app.schemas.task import (
    TaskAssignRequest,
    TaskCreate,
    TaskMoveRequest,
    TaskStatusRequest,
    TaskUpdate,
)
from app.services import task_service
from app.services.permissions import require_project_role

router = APIRouter(tags=["tasks"])


@router.get("/tasks")
async def list_tasks(
    q: str | None = Query(default=None),
    project_id: int | None = Query(default=None),
    assignee_id: str | None = Query(default=None, description="user id or 'none'"),
    status: str | None = Query(default=None, description="csv of statuses"),
    priority: str | None = Query(default=None, description="csv of priorities"),
    due_before: date | None = Query(default=None),
    due_after: date | None = Query(default=None),
    overdue: bool | None = Query(default=None),
    tag: str | None = Query(default=None),
    sort: str = Query(default="created_at"),
    order: str = Query(default="desc"),
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=20, ge=1, le=100),
    db: AsyncSession = Depends(get_db),
    user: User = Depends(get_current_user),
):
    if sort not in {"created_at", "updated_at", "due_date", "priority", "position", "title"}:
        raise HTTPException(status_code=422, detail=f"invalid sort '{sort}'")
    if order not in {"asc", "desc"}:
        raise HTTPException(status_code=422, detail=f"invalid order '{order}'")
    status_values: list[str] = []
    if status:
        status_values = [s.strip() for s in status.split(",") if s.strip()]
        bad = [s for s in status_values if s not in TASK_STATUSES]
        if bad:
            raise HTTPException(status_code=422, detail=f"invalid status values: {bad}")
    priority_values: list[str] = []
    if priority:
        priority_values = [p.strip() for p in priority.split(",") if p.strip()]
        bad = [p for p in priority_values if p not in PRIORITIES]
        if bad:
            raise HTTPException(status_code=422, detail=f"invalid priority values: {bad}")

    assignee_none = assignee_id == "none"
    assignee_val: int | None = None
    if assignee_id is not None and not assignee_none:
        try:
            assignee_val = int(assignee_id)
        except ValueError as err:
            raise HTTPException(
                status_code=422,
                detail="assignee_id must be an integer or 'none'",
            ) from err

    accessible = await project_repo.accessible_project_ids(db, user.id)
    if project_id is not None:
        project = await project_repo.get_project(db, project_id)
        if project is None:
            raise HTTPException(status_code=404, detail="Project not found")
        await require_project_role(db, project, user.id, "viewer")
        accessible = {project_id}

    page, page_size = paginate_params(page, page_size)
    filters = {
        "q": q,
        "project_id": None,  # project scoping handled via accessible set
        "assignee_id": assignee_val,
        "assignee_none": assignee_none,
        "status": status_values,
        "priority": priority_values,
        "due_before": due_before,
        "due_after": due_after,
        "overdue": bool(overdue) if overdue is not None else False,
        "today": utcnow().date(),
        "tag": tag,
    }
    if project_id is not None:
        filters["project_id"] = project_id

    tasks, total = await task_repo.list_tasks_paginated(
        db, accessible, filters, page, page_size, sort, order
    )
    assignees, comment_counts, attach_counts, tag_map = await task_repo.attach_info_for(db, tasks)
    items = [
        task_out(
            t,
            assignees.get(t.assigned_user_id or -1),
            tag_map.get(t.id, []),
            comment_counts.get(t.id, 0),
            attach_counts.get(t.id, 0),
        )
        for t in tasks
    ]
    return envelope(items, total, page, page_size)


@router.post("/tasks", status_code=201)
async def create_task(
    body: TaskCreate,
    db: AsyncSession = Depends(get_db),
    user: User = Depends(get_current_user),
):
    out = await task_service.create_task(db, user, body.model_dump())
    await commit_and_outbox(db)
    return out


@router.get("/tasks/{task_id}")
async def get_task(
    task_id: int,
    db: AsyncSession = Depends(get_db),
    user: User = Depends(get_current_user),
):
    task = await task_service.get_task_or_404(db, task_id)
    await task_service.task_access(db, task, user, "viewer")
    return await task_service.build_task_out(db, task)


@router.put("/tasks/{task_id}")
async def update_task(
    task_id: int,
    body: TaskUpdate,
    db: AsyncSession = Depends(get_db),
    user: User = Depends(get_current_user),
):
    task = await task_service.get_task_or_404(db, task_id)
    data = body.model_dump(exclude_unset=True)
    out = await task_service.update_task(db, task, user, data, set(data.keys()))
    await commit_and_outbox(db)
    return out


@router.delete("/tasks/{task_id}")
async def delete_task(
    task_id: int,
    db: AsyncSession = Depends(get_db),
    user: User = Depends(get_current_user),
):
    task = await task_service.get_task_or_404(db, task_id)
    await task_service.delete_task(db, task, user)
    await commit_and_outbox(db)
    return {"ok": True}


@router.patch("/tasks/{task_id}/status")
async def set_task_status(
    task_id: int,
    body: TaskStatusRequest,
    db: AsyncSession = Depends(get_db),
    user: User = Depends(get_current_user),
):
    task = await task_service.get_task_or_404(db, task_id)
    out = await task_service.set_status(db, task, user, body.status)
    await commit_and_outbox(db)
    return out


@router.patch("/tasks/{task_id}/assign")
async def assign_task(
    task_id: int,
    body: TaskAssignRequest,
    db: AsyncSession = Depends(get_db),
    user: User = Depends(get_current_user),
):
    task = await task_service.get_task_or_404(db, task_id)
    out = await task_service.assign(db, task, user, body.user_id)
    await commit_and_outbox(db)
    return out


@router.patch("/tasks/{task_id}/move")
async def move_task(
    task_id: int,
    body: TaskMoveRequest,
    db: AsyncSession = Depends(get_db),
    user: User = Depends(get_current_user),
):
    task = await task_service.get_task_or_404(db, task_id)
    out = await task_service.move(db, task, user, body.status, body.position)
    await commit_and_outbox(db)
    return out


@router.post("/tasks/{task_id}/duplicate", status_code=201)
async def duplicate_task(
    task_id: int,
    db: AsyncSession = Depends(get_db),
    user: User = Depends(get_current_user),
):
    task = await task_service.get_task_or_404(db, task_id)
    out = await task_service.duplicate_task(db, task, user)
    await commit_and_outbox(db)
    return out


# --- Subtasks (Batch 6) -------------------------------------------------------


@router.get("/tasks/{task_id}/subtasks")
async def list_subtasks(
    task_id: int,
    db: AsyncSession = Depends(get_db),
    user: User = Depends(get_current_user),
):
    items = await task_service.list_subtasks(db, task_id, user)
    return {"items": items}


@router.post("/tasks/{task_id}/subtasks", status_code=201)
async def create_subtask(
    task_id: int,
    body: SubtaskCreate,
    db: AsyncSession = Depends(get_db),
    user: User = Depends(get_current_user),
):
    out = await task_service.create_subtask(db, task_id, user, body.model_dump())
    await commit_and_outbox(db)
    return out


@router.patch("/tasks/{task_id}/subtasks/{subtask_id}")
async def update_subtask(
    task_id: int,
    subtask_id: int,
    body: SubtaskUpdate,
    db: AsyncSession = Depends(get_db),
    user: User = Depends(get_current_user),
):
    out = await task_service.update_subtask(
        db, task_id, subtask_id, user, body.model_dump(exclude_unset=True)
    )
    await commit_and_outbox(db)
    return out


@router.delete("/tasks/{task_id}/subtasks/{subtask_id}")
async def delete_subtask(
    task_id: int,
    subtask_id: int,
    db: AsyncSession = Depends(get_db),
    user: User = Depends(get_current_user),
):
    await task_service.delete_subtask(db, task_id, subtask_id, user)
    await commit_and_outbox(db)
    return {"ok": True}
