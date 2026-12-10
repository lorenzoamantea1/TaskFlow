from typing import get_args

from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.database import commit_and_outbox, get_db
from app.core.deps import get_current_user
from app.models import User
from app.repositories import project_repo
from app.schemas.builders import notification_out
from app.schemas.common import NotificationType, envelope, paginate_params
from app.services import notification_service

router = APIRouter(prefix="/notifications", tags=["notifications"])

# Valid values for the optional ``type`` filter, derived from the shared
# NotificationType enum (schemas/common.py) so list and validation cannot
# drift apart.
VALID_NOTIFICATION_TYPES = frozenset(get_args(NotificationType))


def _parse_type_filter(value: str | None) -> list[str] | None:
    """Parse the optional comma-separated ``type`` query param.

    Returns None when the param was not supplied (no filtering); otherwise a
    deduplicated list of valid types. Empty or unknown values are client
    errors → 422.
    """
    if value is None:
        return None
    types = [part.strip() for part in value.split(",") if part.strip()]
    if not types:
        raise HTTPException(
            status_code=422,
            detail="type must be a comma-separated list of notification types",
        )
    unknown = sorted({t for t in types if t not in VALID_NOTIFICATION_TYPES})
    if unknown:
        raise HTTPException(
            status_code=422,
            detail=f"Unknown notification type(s): {', '.join(unknown)}",
        )
    return sorted(set(types))


@router.get("")
async def list_notifications(
    unread_only: bool = Query(default=False),
    type: str | None = Query(
        default=None, description="Comma-separated notification types to filter by"
    ),
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=20, ge=1, le=100),
    db: AsyncSession = Depends(get_db),
    user: User = Depends(get_current_user),
):
    types = _parse_type_filter(type)
    # Lazily surface deadline/overdue notifications (spec 3.7; see DEVIATIONS.md).
    accessible = await project_repo.accessible_project_ids(db, user.id)
    await notification_service.run_deadline_scan(db, user.id, accessible)
    await commit_and_outbox(db)

    page, page_size = paginate_params(page, page_size)
    items, total, unread_count = await notification_service.list_notifications(
        db, user.id, unread_only, page, page_size, types=types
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
