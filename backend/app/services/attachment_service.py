"""File attachments: upload (size/type validation), download, delete."""
from __future__ import annotations

import logging
import os
import uuid
from pathlib import Path
from typing import Any

from fastapi import HTTPException, UploadFile
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import settings
from app.core.database import after_commit, on_rollback
from app.models import Attachment, Task, User
from app.repositories import activity_repo, task_repo
from app.schemas.builders import attachment_out
from app.services.guards import require_task_write, task_access
from app.services.permissions import get_project_role, has_role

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


# Uploads are streamed to the temp file in CHUNK_SIZE reads (IMPROVEMENT_PLAN
# 2.7) instead of being buffered whole in memory. The first _SNIFF_LIMIT
# bytes are kept for magic-byte verification against the declared type.
CHUNK_SIZE = 1 * 1024 * 1024  # 1 MiB
_SNIFF_LIMIT = 64 * 1024


def _sniff_ok(ext: str, head: bytes) -> bool:
    """Verify magic bytes (or text-plausibility) against the declared type.

    Signature map for the allow-list:
      png   -> \\x89PNG\\r\\n\\x1a\\n        jpeg -> \\xff\\xd8\\xff
      gif   -> GIF87a / GIF89a           webp -> RIFF ???? WEBP
      pdf   -> %PDF                       zip  -> PK\\x03\\x04 (or PK\\x05\\x06)
      docx  -> ZIP + word/ or [Content_Types].xml marker entry
      xlsx  -> ZIP + xl/   or [Content_Types].xml marker entry
      txt/md/csv/json have no magic bytes; they must be NUL-free UTF-8 text.
    """
    if ext == ".png":
        return head.startswith(b"\x89PNG\r\n\x1a\n")
    if ext in (".jpg", ".jpeg"):
        return head.startswith(b"\xff\xd8\xff")
    if ext == ".gif":
        return head.startswith((b"GIF87a", b"GIF89a"))
    if ext == ".webp":
        return head.startswith(b"RIFF") and head[8:12] == b"WEBP"
    if ext == ".pdf":
        return head.startswith(b"%PDF")
    if ext == ".zip":
        return head.startswith((b"PK\x03\x04", b"PK\x05\x06"))
    if ext in (".docx", ".xlsx"):
        # OOXML containers are ZIPs; require a marker entry for the type so a
        # generic archive cannot masquerade as a document.
        if not head.startswith(b"PK\x03\x04"):
            return False
        marker = b"word/" if ext == ".docx" else b"xl/"
        return marker in head or b"[Content_Types].xml" in head
    # text/* types (txt, md, csv, json): no magic bytes exist, so require
    # plausible UTF-8 text instead of binary content.
    if b"\x00" in head:
        return False
    try:
        head.decode("utf-8")
    except UnicodeDecodeError as exc:
        # A multi-byte sequence split at the sniff-buffer edge is still text.
        if exc.start < len(head) - 4:
            return False
    return True


async def _stream_to_temp(file: UploadFile, temp_path: Path) -> tuple[int, bytes]:
    """Stream the upload to temp_path in CHUNK_SIZE reads.

    Returns (total_bytes, head_bytes) where head is at most _SNIFF_LIMIT
    bytes, used for magic-byte verification. Raises 413 as soon as the
    per-file size cap is exceeded; the caller is responsible for unlinking
    temp_path on failure (registered via on_rollback before streaming).
    """
    total = 0
    head = b""
    with open(temp_path, "wb") as out:
        while True:
            chunk = await file.read(CHUNK_SIZE)
            if not chunk:
                break
            total += len(chunk)
            if total > MAX_SIZE:
                raise HTTPException(status_code=413, detail="File too large (max 10 MiB)")
            out.write(chunk)
            if len(head) < _SNIFF_LIMIT:
                head += chunk[: _SNIFF_LIMIT - len(head)]
    return total, head


async def upload_attachment(
    db: AsyncSession, task_id: int, user: User, file: UploadFile
) -> dict[str, Any]:
    task = await task_repo.get_task(db, task_id)
    if task is None:
        raise HTTPException(status_code=404, detail="Task not found")
    # Read-only check BEFORE any file I/O: an archived project accepts no
    # uploads at all, so no temp file is streamed or cleaned up.
    await require_task_write(db, task, user, "member")

    ext = _safe_ext(file.filename or "")
    mime = (file.content_type or "").split(";")[0].strip().lower()
    if ext not in ALLOWED_EXTENSIONS or not mime or mime not in ALLOWED_MIME[ext]:
        raise HTTPException(status_code=415, detail="File type not allowed")

    stored = f"{uuid.uuid4().hex}{ext}"
    path = _media_root() / stored
    # Write to a temp name and rename only after the transaction commits, so
    # a failed commit cannot leave a file that no DB row references — and a
    # committed row never points at a file that was never written. Register
    # the rollback cleanup BEFORE streaming so a failed/over-quota upload
    # cannot leave the partial temp file behind.
    temp_path = path.with_name(stored + ".part")
    on_rollback(db, lambda: temp_path.unlink(missing_ok=True))

    # Stream to the temp file in chunks (never buffer the whole upload in
    # memory), keeping the head bytes for magic-byte verification.
    size, head = await _stream_to_temp(file, temp_path)

    # Content sniffing (IMPROVEMENT_PLAN 2.7): the declared MIME must match
    # what the bytes actually are, not just the filename extension.
    if not _sniff_ok(ext, head):
        raise HTTPException(
            status_code=415,
            detail=f"File content does not match the declared type ({mime})",
        )

    # Per-user storage quota: existing usage + this file must fit. Enforced
    # before the attachment becomes permanent (the temp file is unlinked on
    # rollback). Serialize the quota check+insert per user FIRST (audit M4 /
    # audit-3 F1): the sum must be read INSIDE the advisory lock, otherwise
    # two concurrent uploads both read the same stale total, both pass the
    # check, and collectively exceed MAX_USER_UPLOAD_BYTES. Same advisory-lock
    # pattern as the board position locks; a no-op on SQLite.
    if db.bind is not None and db.bind.dialect.name == "postgresql":
        await db.execute(task_repo.column_lock_statement(f"taskflow:quota:{user.id}"))

    used = (
        await db.execute(
            select(func.coalesce(func.sum(Attachment.file_size), 0)).where(
                Attachment.uploaded_by == user.id
            )
        )
    ).scalar_one()

    if int(used) + size > settings.MAX_USER_UPLOAD_BYTES:
        raise HTTPException(
            status_code=413, detail="Storage quota exceeded for your account"
        )

    after_commit(db, lambda: _rename_quietly(temp_path, path))

    attachment = Attachment(
        task_id=task.id,
        uploaded_by=user.id,
        filename=os.path.basename(file.filename or stored),
        file_path=str(path),
        file_size=size,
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
    project = await require_task_write(db, task, user, "viewer")
    if attachment.uploaded_by != user.id and not has_role(
        await get_project_role(db, project, user.id), "admin"
    ):
        raise HTTPException(status_code=403, detail="Only the uploader or a project admin can delete this file")
    await activity_repo.log(
        db, user.id, project.id, task.id, "attachment.deleted",
        {"attachment_id": attachment.id, "filename": attachment.filename},
    )
    file_path = attachment.file_path
    await db.delete(attachment)
    await db.flush()
    # Unlink only after the delete commits: if the commit failed the row (and
    # its file) must both survive, keeping DB and disk consistent.
    after_commit(db, lambda: _remove_quietly(file_path))


def _rename_quietly(temp_path: Path, path: Path) -> None:
    try:
        os.replace(temp_path, path)
    except OSError:  # pragma: no cover
        logger.warning("could not finalize upload %s", path)


def _remove_quietly(file_path: str) -> None:
    try:
        os.remove(file_path)
    except OSError:  # pragma: no cover
        logger.warning("could not remove file %s", file_path)


async def collect_cascade_files(
    db: AsyncSession, *, task_id: int | None = None, project_id: int | None = None
) -> None:
    """Register file removal for attachments whose rows are about to cascade.

    The FK ``ondelete=CASCADE`` removes attachment rows when a task or project
    is deleted, but nothing removed the files on disk (audit-4 B-P2-2): real
    usage grew unboundedly while the per-user quota — a SUM over live rows —
    under-counted the orphaned bytes. Call this BEFORE the parent delete; the
    paths are unlinked only after the transaction commits (same contract as
    ``delete_attachment``), so a failed commit keeps DB and disk consistent.
    """
    stmt = select(Attachment.file_path)
    if task_id is not None:
        stmt = stmt.where(Attachment.task_id == task_id)
    elif project_id is not None:
        stmt = stmt.join(Task, Attachment.task_id == Task.id).where(
            Task.project_id == project_id
        )
    else:  # pragma: no cover - defensive
        raise ValueError("collect_cascade_files requires task_id or project_id")
    for (file_path,) in (await db.execute(stmt)).all():
        def _remove(path: str = file_path) -> None:
            _remove_quietly(path)

        after_commit(db, _remove)
