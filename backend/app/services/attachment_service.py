"""File attachments: upload (size/type validation), download, delete."""
from __future__ import annotations

import logging
import os
import uuid
from pathlib import Path
from typing import Any

from fastapi import HTTPException, UploadFile
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import settings
from app.models import Attachment, Task, User
from app.repositories import activity_repo, task_repo
from app.schemas.builders import attachment_out
from app.services.permissions import get_project_role, has_role
from app.services.task_service import task_access

logger = logging.getLogger("taskflow.attachments")

MAX_SIZE = 10 * 1024 * 1024  # 10 MiB

ALLOWED_EXTENSIONS = {
    ".pdf", ".png", ".jpg", ".jpeg", ".gif", ".webp", ".txt", ".md", ".csv", ".json",
    ".zip", ".docx", ".xlsx",
}

ALLOWED_MIME = {
    ".pdf": {"application/pdf"},
    ".png": {"image/png"},
    ".jpg": {"image/jpeg"},
    ".jpeg": {"image/jpeg"},
    ".gif": {"image/gif"},
    ".webp": {"image/webp"},
    ".txt": {"text/plain"},
    ".md": {"text/markdown", "text/plain"},
    ".csv": {"text/csv", "text/plain"},
    ".json": {"application/json"},
    ".zip": {"application/zip"},
    ".docx": {"application/vnd.openxmlformats-officedocument.wordprocessingml.document"},
    ".xlsx": {"application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"},
}


def _media_root() -> Path:
    root = Path(settings.MEDIA_DIR)
    root.mkdir(parents=True, exist_ok=True)
    return root


def _safe_ext(filename: str) -> str:
    return Path(filename or "").suffix.lower()


async def _read_capped(file: UploadFile) -> bytes:
    chunks: list[bytes] = []
    total = 0
    while True:
        chunk = await file.read(64 * 1024)
        if not chunk:
            break
        total += len(chunk)
        if total > MAX_SIZE:
            raise HTTPException(status_code=413, detail="File too large (max 10 MiB)")
        chunks.append(chunk)
    return b"".join(chunks)


async def upload_attachment(
    db: AsyncSession, task_id: int, user: User, file: UploadFile
) -> dict[str, Any]:
    task = await task_repo.get_task(db, task_id)
    if task is None:
        raise HTTPException(status_code=404, detail="Task not found")
    await task_access(db, task, user, "member")

    ext = _safe_ext(file.filename or "")
    mime = (file.content_type or "").split(";")[0].strip().lower()
    if ext not in ALLOWED_EXTENSIONS or not mime or mime not in ALLOWED_MIME[ext]:
        raise HTTPException(status_code=415, detail="File type not allowed")

    data = await _read_capped(file)
    stored = f"{uuid.uuid4().hex}{ext}"
    path = _media_root() / stored
    path.write_bytes(data)

    attachment = Attachment(
        task_id=task.id,
        uploaded_by=user.id,
        filename=os.path.basename(file.filename or stored),
        file_path=str(path),
        file_size=len(data),
        mime_type=mime,
    )
    db.add(attachment)
    await db.flush()
    await activity_repo.log(
        db, user.id, task.project_id, task.id, "attachment.uploaded",
        {"attachment_id": attachment.id, "filename": attachment.filename},
    )
    return attachment_out(attachment, user)


async def list_attachments(db: AsyncSession, task_id: int, user: User) -> list[dict[str, Any]]:
    task = await task_repo.get_task(db, task_id)
    if task is None:
        raise HTTPException(status_code=404, detail="Task not found")
    await task_access(db, task, user, "viewer")
    rows = await db.execute(
        select(Attachment, User)
        .join(User, User.id == Attachment.uploaded_by)
        .where(Attachment.task_id == task.id)
        .order_by(Attachment.id)
    )
    return [attachment_out(att, uploader) for att, uploader in rows.all()]


async def get_attachment_for_download(db: AsyncSession, attachment_id: int, user: User) -> Attachment:
    attachment = await db.get(Attachment, attachment_id)
    if attachment is None:
        raise HTTPException(status_code=404, detail="Attachment not found")
    task = await task_repo.get_task(db, attachment.task_id)
    if task is None:
        raise HTTPException(status_code=404, detail="Attachment not found")
    await task_access(db, task, user, "viewer")
    return attachment


async def delete_attachment(db: AsyncSession, attachment_id: int, user: User) -> None:
    attachment = await db.get(Attachment, attachment_id)
    if attachment is None:
        raise HTTPException(status_code=404, detail="Attachment not found")
    task = await task_repo.get_task(db, attachment.task_id)
    if task is None:
        raise HTTPException(status_code=404, detail="Attachment not found")
    project = await task_access(db, task, user, "viewer")
    if attachment.uploaded_by != user.id and not has_role(
        await get_project_role(db, project, user.id), "admin"
    ):
        raise HTTPException(status_code=403, detail="Only the uploader or a project admin can delete this file")
    await activity_repo.log(
        db, user.id, project.id, task.id, "attachment.deleted",
        {"attachment_id": attachment.id, "filename": attachment.filename},
    )
    await db.delete(attachment)
    await db.flush()
    try:
        os.remove(attachment.file_path)
    except OSError:  # pragma: no cover
        logger.warning("could not remove file %s", attachment.file_path)
