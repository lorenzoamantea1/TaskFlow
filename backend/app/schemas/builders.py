"""Build API response objects (snake_case, contract shapes) from ORM rows."""
from __future__ import annotations

from typing import Any

from app.models import (
    ActivityLog,
    Attachment,
    Comment,
    Notification,
    Project,
    Task,
    Team,
    User,
)
from app.schemas.common import iso_date, iso_utc


def user_min(u: User | None) -> dict[str, Any] | None:
    if u is None:
        return None
    return {"id": u.id, "username": u.username, "avatar_url": u.avatar_url}


def user_out(u: User) -> dict[str, Any]:
    return {
        "id": u.id,
        "username": u.username,
        "email": u.email,
        "avatar_url": u.avatar_url,
        "is_verified": u.is_verified,
        "is_admin": u.is_admin,
        "created_at": iso_utc(u.created_at),
        "updated_at": iso_utc(u.updated_at),
    }


def project_out(
    p: Project,
    members: list[dict[str, Any]],
    task_count: int,
    completed_task_count: int,
) -> dict[str, Any]:
    progress = (completed_task_count / task_count) if task_count else 0.0
    return {
        "id": p.id,
        "name": p.name,
        "description": p.description,
        "owner_id": p.owner_id,
        "team_id": p.team_id,
        "status": p.status,
        "priority": p.priority,
        "start_date": iso_date(p.start_date),
        "deadline": iso_date(p.deadline),
        "created_at": iso_utc(p.created_at),
        "updated_at": iso_utc(p.updated_at),
        "progress": round(progress, 4),
        "task_count": task_count,
        "completed_task_count": completed_task_count,
        "members": members,
    }


def project_member_row(user_id: int, username: str, avatar_url: str | None, role: str) -> dict[str, Any]:
    return {"user_id": user_id, "username": username, "avatar_url": avatar_url, "role": role}


def task_out(
    t: Task,
    assignee: User | None,
    tags: list[str],
    comment_count: int,
    attachment_count: int,
) -> dict[str, Any]:
    return {
        "id": t.id,
        "project_id": t.project_id,
        "title": t.title,
        "description": t.description,
        "status": t.status,
        "priority": t.priority,
        "due_date": iso_date(t.due_date),
        "assigned_user_id": t.assigned_user_id,
        "assignee": user_min(assignee),
        "tags": tags,
        "position": float(t.position),
        "created_at": iso_utc(t.created_at),
        "updated_at": iso_utc(t.updated_at),
        "completed_at": iso_utc(t.completed_at),
        "comment_count": comment_count,
        "attachment_count": attachment_count,
    }


def team_out(t: Team, members: list[dict[str, Any]]) -> dict[str, Any]:
    return {
        "id": t.id,
        "name": t.name,
        "description": t.description,
        "owner_id": t.owner_id,
        "created_at": iso_utc(t.created_at),
        "members": members,
    }


def team_member_row(
    user_id: int, username: str, email: str, avatar_url: str | None, role: str, joined_at
) -> dict[str, Any]:
    return {
        "user_id": user_id,
        "username": username,
        "email": email,
        "avatar_url": avatar_url,
        "role": role,
        "joined_at": iso_utc(joined_at),
    }


def comment_out(c: Comment, author: User | None) -> dict[str, Any]:
    return {
        "id": c.id,
        "task_id": c.task_id,
        "user_id": c.user_id,
        "author": user_min(author)
        or {"id": c.user_id, "username": "deleted", "avatar_url": None},
        "content": c.content,
        "created_at": iso_utc(c.created_at),
        "edited_at": iso_utc(c.edited_at),
    }


def notification_out(n: Notification) -> dict[str, Any]:
    return {
        "id": n.id,
        "title": n.title,
        "message": n.message,
        "type": n.type,
        "link": n.link,
        "is_read": n.is_read,
        "created_at": iso_utc(n.created_at),
    }


def attachment_out(a: Attachment, uploader: User | None) -> dict[str, Any]:
    return {
        "id": a.id,
        "task_id": a.task_id,
        "uploaded_by": a.uploaded_by,
        "uploader": {"id": uploader.id, "username": uploader.username}
        if uploader
        else {"id": a.uploaded_by, "username": "deleted"},
        "filename": a.filename,
        "mime_type": a.mime_type,
        "file_size": a.file_size,
        "created_at": iso_utc(a.created_at),
    }


def activity_out(a: ActivityLog, actor: User | None) -> dict[str, Any]:
    return {
        "id": a.id,
        "user_id": a.user_id,
        "actor": {"id": actor.id, "username": actor.username} if actor else None,
        "project_id": a.project_id,
        "task_id": a.task_id,
        "action": a.action,
        "metadata": a.extra,
        "created_at": iso_utc(a.created_at),
    }
