"""Platform-administration surface (require_admin gated).

The whole router is administration: overview counters, the user directory
with search/sort/pagination, and two row controls per user (the admin flag,
the lock release). Team/project roles stay where they live.
"""
from __future__ import annotations

from fastapi import APIRouter, Depends, Query
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.database import get_db
from app.core.deps import require_admin
from app.models import User
from app.schemas.admin import AdminUserUpdate
from app.schemas.common import envelope, paginate_params
from app.services import admin_service

router = APIRouter(prefix="/admin", tags=["admin"])


@router.get("/overview")
async def overview(
    db: AsyncSession = Depends(get_db),
    admin: User = Depends(require_admin),
):
    return await admin_service.overview(db)


@router.get("/users")
async def list_users(
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=20, ge=1, le=100),
    q: str = "",
    sort: str = "created_at",
    order: str = "asc",
    db: AsyncSession = Depends(get_db),
    admin: User = Depends(require_admin),
):
    page, page_size = paginate_params(page, page_size)
    items, total = await admin_service.list_users(db, page, page_size, q, sort, order)
    return envelope(items, total, page, page_size)


@router.patch("/users/{user_id}")
async def update_user(
    user_id: int,
    body: AdminUserUpdate,
    db: AsyncSession = Depends(get_db),
    admin: User = Depends(require_admin),
):
    return await admin_service.set_admin(db, admin, user_id, body.is_admin)


@router.post("/users/{user_id}/unlock")
async def unlock_user(
    user_id: int,
    db: AsyncSession = Depends(get_db),
    admin: User = Depends(require_admin),
):
    return await admin_service.unlock(db, user_id)