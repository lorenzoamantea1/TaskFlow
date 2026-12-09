import os

from fastapi import APIRouter, Depends, File, HTTPException, UploadFile
from fastapi.responses import FileResponse
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.database import commit_and_outbox, get_db
from app.core.deps import get_current_user
from app.models import User
from app.services import attachment_service

router = APIRouter(tags=["attachments"])


@router.get("/tasks/{task_id}/attachments")
async def list_attachments(
    task_id: int,
    db: AsyncSession = Depends(get_db),
    user: User = Depends(get_current_user),
):
    return {"items": await attachment_service.list_attachments(db, task_id, user)}


@router.post("/tasks/{task_id}/attachments", status_code=201)
async def upload_attachment(
    task_id: int,
    file: UploadFile = File(...),
    db: AsyncSession = Depends(get_db),
    user: User = Depends(get_current_user),
):
    out = await attachment_service.upload_attachment(db, task_id, user, file)
    await commit_and_outbox(db)
    return out


@router.get("/attachments/{attachment_id}/download")
async def download_attachment(
    attachment_id: int,
    db: AsyncSession = Depends(get_db),
    user: User = Depends(get_current_user),
):
    attachment = await attachment_service.get_attachment_for_download(db, attachment_id, user)
    if not os.path.isfile(attachment.file_path):
        # Defense in depth: the row exists but the file is gone (e.g. manual
        # volume cleanup). Return a clean 404 instead of a FileResponse 500.
        raise HTTPException(status_code=404, detail="File is no longer available")
    return FileResponse(
        attachment.file_path,
        media_type=attachment.mime_type,
        filename=attachment.filename,
    )


@router.delete("/attachments/{attachment_id}")
async def delete_attachment(
    attachment_id: int,
    db: AsyncSession = Depends(get_db),
    user: User = Depends(get_current_user),
):
    await attachment_service.delete_attachment(db, attachment_id, user)
    await commit_and_outbox(db)
    return {"ok": True}
