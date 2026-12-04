from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.database import commit_and_outbox, get_db
from app.core.deps import get_current_user
from app.models import User
from app.repositories import project_repo
from app.schemas.builders import notification_out
from app.schemas.common import envelope, paginate_params
from app.services import notification_service

router = APIRouter(prefix="/notifications", tags=["notifications"])


@router.get("")
async def list_notifications(
    unread_only: bool = Query(default=False),
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=20, ge=1, le=100),
    db: AsyncSession = Depends(get_db),
    user: User = Depends(get_current_user),
):
    # Lazily surface deadline/overdue notifications (spec 3.7; see DEVIATIONS.md).
    accessible = await project_repo.accessible_project_ids(db, user.id)
    await notification_service.run_deadline_scan(db, user.id, accessible)
    await commit_and_outbox(db)

    page, page_size = paginate_params(page, page_size)
    items, total, unread_count = await notification_service.list_notifications(
        db, user.id, unread_only, page, page_size
    )
    out = envelope([notification_out(n) for n in items], total, page, page_size)
    out["unread_count"] = unread_count
    return out


@router.patch("/read-all")
async def read_all(
    db: AsyncSession = Depends(get_db),
    user: User = Depends(get_current_user),
):
    updated = await notification_service.mark_all_read(db, user.id)
    await commit_and_outbox(db)
    return {"ok": True, "updated": updated}


@router.patch("/{notification_id}/read")
async def mark_read(
    notification_id: int,
    db: AsyncSession = Depends(get_db),
    user: User = Depends(get_current_user),
):
    n = await notification_service.mark_read(db, user.id, notification_id)
    if n is None:
        raise HTTPException(status_code=404, detail="Notification not found")
    out = notification_out(n)
    await commit_and_outbox(db)
    return out


@router.delete("/{notification_id}")
async def delete_notification(
    notification_id: int,
    db: AsyncSession = Depends(get_db),
    user: User = Depends(get_current_user),
):
    ok = await notification_service.delete(db, user.id, notification_id)
    if not ok:
        raise HTTPException(status_code=404, detail="Notification not found")
    await commit_and_outbox(db)
    return {"ok": True}
