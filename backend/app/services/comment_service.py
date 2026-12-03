"""Task comments: creation with fan-out notifications, listing, deletion."""
from __future__ import annotations

from typing import Any

from fastapi import HTTPException
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models import Comment, User
from app.repositories import activity_repo, task_repo
from app.schemas.builders import comment_out
from app.services import notification_service
from app.services.outbox import enqueue
from app.services.permissions import get_project_role, has_role
from app.services.task_service import task_access


async def list_comments(
    db: AsyncSession, task_id: int, user: User, page: int, page_size: int
) -> tuple[list[dict[str, Any]], int]:
    task = await task_repo.get_task(db, task_id)
    if task is None:
        raise HTTPException(status_code=404, detail="Task not found")
    await task_access(db, task, user, "viewer")
    total = (
        await db.execute(select(func.count(Comment.id)).where(Comment.task_id == task_id))
    ).scalar_one()
    rows = await db.execute(
        select(Comment, User)
        .join(User, User.id == Comment.user_id)
        .where(Comment.task_id == task_id)
        .order_by(Comment.created_at.asc(), Comment.id.asc())
        .offset((page - 1) * page_size)
        .limit(page_size)
    )
    return [comment_out(c, u) for c, u in rows.all()], int(total)


async def create_comment(db: AsyncSession, task_id: int, user: User, content: str) -> dict[str, Any]:
    task = await task_repo.get_task(db, task_id)
    if task is None:
        raise HTTPException(status_code=404, detail="Task not found")
    project = await task_access(db, task, user, "member")

    comment = Comment(task_id=task.id, user_id=user.id, content=content)
    db.add(comment)
    await db.flush()

    # Notify assignee + other commenters (not the author), deduplicated.
    targets: set[int] = set()
    if task.assigned_user_id:
        targets.add(task.assigned_user_id)
    targets.update(uid for _, uid in await task_repo.comments_for_task(db, task.id) if uid != user.id)
    targets.discard(user.id)
    for uid in sorted(targets):
        await notification_service.create(
            db,
            uid,
            "comment",
            "New comment",
            f"{user.username} commented on '{task.title}'",
            link=f"/projects/{project.id}/tasks/{task.id}",
        )

    await activity_repo.log(
        db, user.id, project.id, task.id, "comment.added",
        {"comment_id": comment.id, "task_id": task.id},
    )
    enqueue(
        db,
        {
            "type": "comment.new",
            "project_id": project.id,
            "payload": comment_out(comment, user),
        },
    )
    return comment_out(comment, user)


async def delete_comment(db: AsyncSession, comment_id: int, user: User) -> None:
    comment = await db.get(Comment, comment_id)
    if comment is None:
        raise HTTPException(status_code=404, detail="Comment not found")
    task = await task_repo.get_task(db, comment.task_id)
    if task is None:
        raise HTTPException(status_code=404, detail="Comment not found")
    project = await task_access(db, task, user, "viewer")
    if comment.user_id != user.id and not has_role(
        await get_project_role(db, project, user.id), "admin"
    ):
        raise HTTPException(status_code=403, detail="Only the author or a project admin can delete this comment")
    await activity_repo.log(
        db, user.id, project.id, task.id, "comment.deleted",
        {"comment_id": comment.id, "task_id": task.id},
    )
    await db.delete(comment)
    await db.flush()
