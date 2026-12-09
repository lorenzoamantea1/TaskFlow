"""Task CRUD, Kanban move, assignment, notifications and WS events."""
from __future__ import annotations

import math
from typing import Any

from fastapi import HTTPException
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.security import utcnow
from app.models import Project, Task, User
from app.repositories import activity_repo, project_repo, tag_repo, task_repo
from app.schemas.builders import task_out
from app.services import notification_service
from app.services.outbox import enqueue
from app.services.permissions import get_project_role, has_role, require_project_role


async def get_task_or_404(db: AsyncSession, task_id: int) -> Task:
    task = await task_repo.get_task(db, task_id)
    if task is None:
        raise HTTPException(status_code=404, detail="Task not found")
    return task


async def task_access(db: AsyncSession, task: Task, user: User, minimum: str = "viewer") -> Project:
    project = await project_repo.get_project(db, task.project_id)
    if project is None:
        raise HTTPException(status_code=404, detail="Task not found")
    await require_project_role(db, project, user.id, minimum)
    return project


async def build_task_out(db: AsyncSession, task: Task) -> dict[str, Any]:
    assignees, comment_counts, attach_counts, tag_map = await task_repo.attach_info_for(db, [task])
    return task_out(
        task,
        assignees.get(task.assigned_user_id or -1),
        tag_map.get(task.id, []),
        comment_counts.get(task.id, 0),
        attach_counts.get(task.id, 0),
    )


def _emit_task_event(db: AsyncSession, etype: str, payload: dict[str, Any]) -> None:
    enqueue(db, {"type": etype, "project_id": payload["project_id"], "payload": payload})


async def _validate_assignee(db: AsyncSession, project: Project, user_id: int) -> None:
    role = await get_project_role(db, project, user_id)
    if role is None:
        raise HTTPException(status_code=400, detail="Task assignee must be a member of the project")


def _apply_status(task: Task, new_status: str) -> bool:
    """Set status; manage completed_at. Returns True when the status changed."""
    changed = task.status != new_status
    if changed:
        task.status = new_status
        if new_status == "completed":
            if task.completed_at is None:
                task.completed_at = utcnow().replace(microsecond=0)
        else:
            task.completed_at = None
    return changed


async def _notify_status_change(db: AsyncSession, task: Task, actor: User, old_status: str) -> None:
    if task.assigned_user_id and task.assigned_user_id != actor.id:
        await notification_service.create(
            db,
            task.assigned_user_id,
            "status_change",
            "Status changed",
            f"{actor.username} changed '{task.title}' status from {old_status} to {task.status}",
            link=f"/projects/{task.project_id}/tasks/{task.id}",
        )


async def _notify_assignment(db: AsyncSession, task: Task, actor: User) -> None:
    if task.assigned_user_id and task.assigned_user_id != actor.id:
        await notification_service.create(
            db,
            task.assigned_user_id,
            "assignment",
            "Task assigned",
            f"{actor.username} assigned '{task.title}' to you",
            link=f"/projects/{task.project_id}/tasks/{task.id}",
        )


async def create_task(db: AsyncSession, user: User, data: dict[str, Any]) -> dict[str, Any]:
    project = await project_repo.get_project(db, data["project_id"])
    if project is None:
        raise HTTPException(status_code=404, detail="Project not found")
    await require_project_role(db, project, user.id, "member")

    status = data.get("status") or "todo"
    assignee_id = data.get("assigned_user_id")
    if assignee_id is not None:
        await _validate_assignee(db, project, assignee_id)

    # IMPROVEMENT_PLAN 4.4: serialize position assignment per (project, status)
    # and append at max(position) + gap, so concurrent creates cannot collide
    # (the old `1000 * count` scheme also reused positions after deletions).
    await task_repo.lock_task_column(db, project.id, status)
    position = await task_repo.next_column_position(db, project.id, status)
    task = Task(
        project_id=project.id,
        title=data["title"],
        description=data.get("description"),
        status=status,
        priority=data.get("priority") or "medium",
        due_date=data.get("due_date"),
        assigned_user_id=assignee_id,
        created_by_id=user.id,
        position=position,
    )
    if status == "completed":
        task.completed_at = utcnow().replace(microsecond=0)
    db.add(task)
    await db.flush()

    if data.get("tags"):
        tags = await tag_repo.get_or_create_tags(db, data["tags"])
        await tag_repo.set_task_tags(db, task.id, tags)

    await activity_repo.log(
        db, user.id, project.id, task.id, "task.created", {"title": task.title, "status": status}
    )
    if assignee_id:
        await _notify_assignment(db, task, user)
    payload = await build_task_out(db, task)
    _emit_task_event(db, "task.created", payload)
    return payload


async def update_task(
    db: AsyncSession, task: Task, user: User, data: dict[str, Any], changed: set[str]
) -> dict[str, Any]:
    project = await task_access(db, task, user, "member")

    status_changed = False
    old_status = task.status
    if "status" in changed and data.get("status") is not None:
        status_changed = _apply_status(task, data["status"])

    assignee_changed = False
    if "assigned_user_id" in changed:
        new_assignee = data.get("assigned_user_id")
        if new_assignee != task.assigned_user_id:
            if new_assignee is not None:
                await _validate_assignee(db, project, new_assignee)
            task.assigned_user_id = new_assignee
            assignee_changed = True

    for field in ("title", "description", "priority", "due_date"):
        if field in changed:
            setattr(task, field, data.get(field))

    if "tags" in changed and data.get("tags") is not None:
        tags = await tag_repo.get_or_create_tags(db, data["tags"])
        await tag_repo.set_task_tags(db, task.id, tags)

    await db.flush()

    other_fields = sorted(changed & {"title", "description", "priority", "due_date", "tags"})
    if other_fields:
        await activity_repo.log(
            db, user.id, project.id, task.id, "task.updated", {"fields": other_fields}
        )
    if status_changed:
        await activity_repo.log(
            db, user.id, project.id, task.id, "task.status_changed",
            {"from": old_status, "to": task.status},
        )
        await _notify_status_change(db, task, user, old_status)
    if assignee_changed:
        if task.assigned_user_id is None:
            await activity_repo.log(db, user.id, project.id, task.id, "task.unassigned", {})
        else:
            await activity_repo.log(
                db, user.id, project.id, task.id, "task.assigned", {"user_id": task.assigned_user_id}
            )
            await _notify_assignment(db, task, user)

    payload = await build_task_out(db, task)
    _emit_task_event(db, "task.updated", payload)
    return payload


async def delete_task(db: AsyncSession, task: Task, user: User) -> None:
    project = await task_access(db, task, user, "member")
    if not has_role(await get_project_role(db, project, user.id), "admin"):
        if task.created_by_id != user.id and task.assigned_user_id != user.id:
            raise HTTPException(
                status_code=403, detail="Members can only delete tasks they created or are assigned to"
            )
    task_id = task.id
    # Audit row keeps task_id=None so it survives the FK cascade.
    await activity_repo.log(
        db, user.id, project.id, None, "task.deleted", {"task_id": task_id, "title": task.title}
    )
    enqueue(db, {"type": "task.deleted", "project_id": project.id, "payload": {"task_id": task_id}})
    await db.delete(task)
    await db.flush()


async def set_status(db: AsyncSession, task: Task, user: User, status: str) -> dict[str, Any]:
    project = await task_access(db, task, user, "member")
    old_status = task.status
    changed = _apply_status(task, status)
    await db.flush()
    if changed:
        await activity_repo.log(
            db, user.id, project.id, task.id, "task.status_changed",
            {"from": old_status, "to": status},
        )
        await _notify_status_change(db, task, user, old_status)
    payload = await build_task_out(db, task)
    _emit_task_event(db, "task.updated", payload)
    return payload


async def assign(db: AsyncSession, task: Task, user: User, user_id: int | None) -> dict[str, Any]:
    project = await task_access(db, task, user, "member")
    if user_id is not None:
        await _validate_assignee(db, project, user_id)
    if user_id != task.assigned_user_id:
        task.assigned_user_id = user_id
        await db.flush()
        if user_id is None:
            await activity_repo.log(db, user.id, project.id, task.id, "task.unassigned", {})
        else:
            await activity_repo.log(
                db, user.id, project.id, task.id, "task.assigned", {"user_id": user_id}
            )
            await _notify_assignment(db, task, user)
    payload = await build_task_out(db, task)
    _emit_task_event(db, "task.updated", payload)
    return payload


async def move(db: AsyncSession, task: Task, user: User, status: str, position: float) -> dict[str, Any]:
    # Defense in depth: the schema rejects NaN/Infinity via allow_inf_nan=False,
    # but a non-finite position must never reach the row (serialization 500s and
    # the WS outbox would broadcast invalid JSON).
    if not math.isfinite(position):
        raise HTTPException(status_code=422, detail="position must be a finite number")
    project = await task_access(db, task, user, "member")
    old_status = task.status
    changed = _apply_status(task, status)
    # IMPROVEMENT_PLAN 4.4: the client float is a *hint* for slot selection
    # only. The persisted position is recomputed server-side between the real
    # neighbours of the destination column under a (project, status) advisory
    # lock, with renormalization when gaps collapse. The request/response
    # shape ({status, position} in, task out) is unchanged.
    task.position = await task_repo.recompute_move_position(
        db, project.id, status, task.id, float(position)
    )
    await db.flush()
    await activity_repo.log(
        db, user.id, project.id, task.id, "task.moved",
        {"from": old_status, "to": status, "position": task.position},
    )
    if changed:
        await _notify_status_change(db, task, user, old_status)
    payload = await build_task_out(db, task)
    _emit_task_event(db, "task.moved", payload)
    return payload


async def list_project_tasks(db: AsyncSession, project: Project, user: User) -> list[dict[str, Any]]:
    await require_project_role(db, project, user.id, "viewer")
    tasks = await task_repo.list_project_tasks(db, project.id)
    assignees, comment_counts, attach_counts, tag_map = await task_repo.attach_info_for(db, tasks)
    return [
        task_out(
            t,
            assignees.get(t.assigned_user_id or -1),
            tag_map.get(t.id, []),
            comment_counts.get(t.id, 0),
            attach_counts.get(t.id, 0),
        )
        for t in tasks
    ]
