from fastapi import APIRouter, Depends, Query
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.database import commit_and_outbox, get_db
from app.core.deps import get_current_user
from app.models import User
from app.schemas.comment import CommentCreate, CommentUpdate
from app.schemas.common import envelope, paginate_params
from app.services import comment_service

router = APIRouter(tags=["comments"])


@router.get("/tasks/{task_id}/comments")
async def list_comments(
    task_id: int,
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=20, ge=1, le=100),
    db: AsyncSession = Depends(get_db),
    user: User = Depends(get_current_user),
):
    page, page_size = paginate_params(page, page_size)
    items, total = await comment_service.list_comments(db, task_id, user, page, page_size)
    return envelope(items, total, page, page_size)


@router.post("/tasks/{task_id}/comments", status_code=201)
async def create_comment(
    task_id: int,
    body: CommentCreate,
    db: AsyncSession = Depends(get_db),
    user: User = Depends(get_current_user),
):
    out = await comment_service.create_comment(db, task_id, user, body.content)
    await commit_and_outbox(db)
    return out


@router.put("/comments/{comment_id}")
async def edit_comment(
    comment_id: int,
    body: CommentUpdate,
    db: AsyncSession = Depends(get_db),
    user: User = Depends(get_current_user),
):
    out = await comment_service.edit_comment(db, comment_id, user, body.content)
    await commit_and_outbox(db)
    return out


@router.delete("/comments/{comment_id}")
async def delete_comment(
    comment_id: int,
    db: AsyncSession = Depends(get_db),
    user: User = Depends(get_current_user),
):
    await comment_service.delete_comment(db, comment_id, user)
    await commit_and_outbox(db)
    return {"ok": True}
