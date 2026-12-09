"""Notification creation (with WS outbox event) and listing/marking helpers."""
from __future__ import annotations

from datetime import timedelta
from typing import cast

from sqlalchemy import CursorResult, func, select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.security import utcnow
from app.models import Notification, Project, Task
from app.schemas.builders import notification_out
from app.services.outbox import enqueue


async def create(
    db: AsyncSession,
    user_id: int,
    ntype: str,
    title: str,
    message: str,
    link: str | None = None,
) -> Notification:
    n = Notification(user_id=user_id, type=ntype, title=title, message=message, link=link)
    db.add(n)
    await db.flush()
    enqueue(
        db,
        {
            "type": "notification.new",
            "project_id": None,
            "_user_id": user_id,
            "payload": notification_out(n),
        },
    )
    return n


async def list_notifications(
    db: AsyncSession, user_id: int, unread_only: bool, page: int, page_size: int
) -> tuple[list[Notification], int, int]:
    cond = [Notification.user_id == user_id, Notification.is_dismissed.is_(False)]
    if unread_only:
        cond.append(Notification.is_read.is_(False))
    total = (
        await db.execute(select(func.count(Notification.id)).where(*cond))
    ).scalar_one()
    unread_count = (
        await db.execute(
            select(func.count(Notification.id)).where(
                Notification.user_id == user_id,
                Notification.is_read.is_(False),
                Notification.is_dismissed.is_(False),
            )
        )
    ).scalar_one()
    rows = await db.execute(
        select(Notification)
        .where(*cond)
        .order_by(Notification.created_at.desc(), Notification.id.desc())
        .offset((page - 1) * page_size)
        .limit(page_size)
    )
    return list(rows.scalars().all()), int(total), int(unread_count)


async def mark_read(db: AsyncSession, user_id: int, notification_id: int) -> Notification | None:
    n = await db.get(Notification, notification_id)
    if n is None or n.user_id != user_id:
        return None
    n.is_read = True
    await db.flush()
    return n


async def mark_all_read(db: AsyncSession, user_id: int) -> int:
    result = await db.execute(
        update(Notification)
        .where(
            Notification.user_id == user_id,
            Notification.is_read.is_(False),
            Notification.is_dismissed.is_(False),
        )
        .values(is_read=True)
    )
    await db.flush()
    # UPDATE statements produce a CursorResult (rowcount) at runtime.
    return int(cast("CursorResult", result).rowcount or 0)


# Types the lazy deadline scan can regenerate — deleting one of these must
# stick, so they are soft-dismissed rather than hard-deleted.
_SCANNED_TYPES = ("deadline", "overdue")


async def delete(db: AsyncSession, user_id: int, notification_id: int) -> bool:
    n = await db.get(Notification, notification_id)
    if n is None or n.user_id != user_id:
        return False
    if n.type in _SCANNED_TYPES:
        # Soft-delete: the scan deduplicates against existing rows (including
        # dismissed ones), so a hard delete would let it reappear on the next
        # GET /api/notifications.
        n.is_dismissed = True
        n.is_read = True
    else:
        await db.delete(n)
    await db.flush()
    return True


async def run_deadline_scan(db: AsyncSession, user_id: int, accessible_ids: set[int]) -> None:
    """Lazily generate `deadline` / `overdue` notifications (spec 3.7).

    Scoped to tasks assigned to the user inside accessible, **non-archived**
    projects; deduplicated against existing notifications of the same
    type+link — including soft-dismissed ones, so a notification the user
    deleted stays deleted.
    """
    if not accessible_ids:
        return
    today = utcnow().date()
    soon = today + timedelta(days=3)
    tasks = (
        await db.execute(
            select(Task)
            .join(Project, Project.id == Task.project_id)
            .where(
                Task.project_id.in_(accessible_ids),
                Project.status != "archived",
                Task.assigned_user_id == user_id,
                Task.status != "completed",
                Task.due_date.is_not(None),
            )
        )
    ).scalars().all()
    existing = {
        (t, link)
        for t, link in (
            await db.execute(
                select(Notification.type, Notification.link).where(
                    Notification.user_id == user_id, Notification.type.in_(["deadline", "overdue"])
                )
            )
        ).all()
    }
    for t in tasks:
        if t.due_date is None:
            continue
        link = f"/projects/{t.project_id}/tasks/{t.id}"
        if t.due_date < today:
            ntype, title = "overdue", "Task overdue"
            msg = f"'{t.title}' was due on {t.due_date.isoformat()}"
        elif t.due_date <= soon:
            ntype, title = "deadline", "Upcoming deadline"
            msg = f"'{t.title}' is due on {t.due_date.isoformat()}"
        else:
            continue
        if (ntype, link) in existing:
            continue
        await create(db, user_id, ntype, title, msg, link=link)
        existing.add((ntype, link))
