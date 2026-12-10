"""Task comments: creation with fan-out notifications, editing, listing,
deletion."""
from __future__ import annotations

import re
from typing import Any

from fastapi import HTTPException
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.security import utcnow
from app.models import Comment, Project, ProjectMember, User
from app.repositories import activity_repo, task_repo
from app.schemas.builders import comment_out
from app.services import notification_service
from app.services.outbox import enqueue
from app.services.permissions import get_project_role, has_role
from app.services.task_service import task_access

# Archived projects are read-only (Batch 6): every comment write fails with
# 409 so history can be preserved but not extended. Duplicated verbatim in
# attachment_service.py — kept independent rather than cross-importing.
ARCHIVED_DETAIL = "This project is archived — unarchive it to make changes."


def _ensure_not_archived(project: Project) -> None:
    if project.status == "archived":
        raise HTTPException(status_code=409, detail=ARCHIVED_DETAIL)


# `@username` tokens. Usernames are `^[a-zA-Z0-9_.-]+$` (register schema),
# so the token charset matches that; trailing sentence punctuation is
# trimmed afterwards (e.g. "thanks @bob." -> "bob"). Tokens are lowercased
# and usernames are stored lowercased (IMPROVEMENT_PLAN 4.1), so resolution
# against project members stays case-insensitive via direct column equality.
_MENTION_RE = re.compile(r"@([A-Za-z0-9_.-]+)")
_MENTION_TRAILING_PUNCTUATION = ".,;:!?"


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


def _mention_tokens(content: str) -> set[str]:
    """Lowercased `@username` tokens from a comment body (punctuation
    trimmed, empties dropped)."""
    tokens: set[str] = set()
    for match in _MENTION_RE.finditer(content):
        token = match.group(1).rstrip(_MENTION_TRAILING_PUNCTUATION).lower()
        if token:
            tokens.add(token)
    return tokens


async def _mentioned_member_ids(
    db: AsyncSession, project_id: int, content: str, author_id: int
) -> set[int]:
    """Resolve `@username` tokens to project-member user ids (case-
    insensitive), excluding the comment author. Tokens that do not match a
    member of this project are silently ignored — a mention of a non-member
    never errors and never notifies anyone."""
    tokens = _mention_tokens(content)
    if not tokens:
        return set()
    rows = await db.execute(
        select(User.id)
        .join(ProjectMember, ProjectMember.user_id == User.id)
        .where(
            ProjectMember.project_id == project_id,
            # Tokens are lowercased by ``_mention_tokens`` and usernames are
            # stored lowercased (IMPROVEMENT_PLAN 4.1) — equality hits the
            # users unique index instead of wrapping the column in ``lower()``.
            User.username.in_(tokens),
        )
    )
    return {int(uid) for (uid,) in rows.all() if int(uid) != author_id}


async def create_comment(db: AsyncSession, task_id: int, user: User, content: str) -> dict[str, Any]:
    task = await task_repo.get_task(db, task_id)
    if task is None:
        raise HTTPException(status_code=404, detail="Task not found")
    project = await task_access(db, task, user, "member")
    _ensure_not_archived(project)

    comment = Comment(task_id=task.id, user_id=user.id, content=content)
    db.add(comment)
    await db.flush()

    # Notify assignee + other commenters (not the author), deduplicated.
    targets: set[int] = set()
    if task.assigned_user_id:
        targets.add(task.assigned_user_id)
    targets.update(uid for _, uid in await task_repo.comments_for_task(db, task.id) if uid != user.id)
    targets.discard(user.id)
    link = f"/projects/{project.id}/tasks/{task.id}"
    for uid in sorted(targets):
        await notification_service.create(
            db,
            uid,
            "comment",
            "New comment",
            f"{user.username} commented on '{task.title}'",
            link=link,
        )

    # `@mention` fan-out (IMPROVEMENT_PLAN 2.5): one `mention` notification
    # per mentioned project member (deduplicated, author excluded, non-
    # members ignored). A member who is also an assignee/prior commenter
    # receives both the `comment` and the `mention` notification.
    for uid in sorted(await _mentioned_member_ids(db, project.id, content, user.id)):
        await notification_service.create(
            db,
            uid,
            "mention",
            "New mention",
            f"{user.username} mentioned you in a comment on '{task.title}'",
            link=link,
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


async def edit_comment(db: AsyncSession, comment_id: int, user: User, content: str) -> dict[str, Any]:
    """Edit a comment's content.

    Authorization mirrors delete (author OR project admin+). Content
    validation is identical to create (shared ``CommentContent`` schema).
    Sets ``edited_at``, re-runs the @mention fan-out exactly like create
    (the editor is excluded), logs a ``comment.updated`` activity row and
    broadcasts the updated comment over the WS outbox.
    """
    comment = await db.get(Comment, comment_id)
    if comment is None:
        raise HTTPException(status_code=404, detail="Comment not found")
    task = await task_repo.get_task(db, comment.task_id)
    if task is None:
        raise HTTPException(status_code=404, detail="Comment not found")
    project = await task_access(db, task, user, "viewer")
    _ensure_not_archived(project)
    if comment.user_id != user.id and not has_role(
        await get_project_role(db, project, user.id), "admin"
    ):
        raise HTTPException(status_code=403, detail="Only the author or a project admin can edit this comment")

    comment.content = content
    comment.edited_at = utcnow()
    await db.flush()

    # The WS payload must show the comment's AUTHOR, not the editor (an
    # admin may edit someone else's comment).
    author = await db.get(User, comment.user_id)

    # Mention fan-out mirrors create_comment: every member mentioned in the
    # new content is notified (the editor is excluded by
    # ``_mentioned_member_ids``); non-members are silently ignored.
    link = f"/projects/{project.id}/tasks/{task.id}"
    for uid in sorted(await _mentioned_member_ids(db, project.id, content, user.id)):
        await notification_service.create(
            db,
            uid,
            "mention",
            "New mention",
            f"{user.username} mentioned you in a comment on '{task.title}'",
            link=link,
        )

    await activity_repo.log(
        db, user.id, project.id, task.id, "comment.updated",
        {"comment_id": comment.id, "task_id": task.id},
    )
    enqueue(
        db,
        {
            "type": "comment.updated",
            "project_id": project.id,
            "payload": comment_out(comment, author),
        },
    )
    return comment_out(comment, author)


async def delete_comment(db: AsyncSession, comment_id: int, user: User) -> None:
    comment = await db.get(Comment, comment_id)
    if comment is None:
        raise HTTPException(status_code=404, detail="Comment not found")
    task = await task_repo.get_task(db, comment.task_id)
    if task is None:
        raise HTTPException(status_code=404, detail="Comment not found")
    project = await task_access(db, task, user, "viewer")
    _ensure_not_archived(project)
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
