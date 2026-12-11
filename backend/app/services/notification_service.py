"""Notification creation, listing, marking and deletion — every mutation
broadcasts its new state over the WS outbox (IMPROVEMENT_PLAN 5.2):

- create / scan insert  -> ``notification.new``   (directed, full payload)
- mark_read / mark_all_read -> ``notification.updated`` (directed, full
  payload of the now-read row; mark-all emits one event per affected row so
  the payload shape matches ``notification.new`` exactly)
- delete (hard or soft-dismissed) -> ``notification.deleted`` (directed,
  ``{"notification_id": id}`` payload, mirroring ``task.deleted``)

All events are directed (``_user_id``) with ``project_id: None``, fanned out
by the session dependency after commit — clients patch the unread badge and
list instead of waiting for a refetch.
"""
from __future__ import annotations

from collections.abc import Iterable
from datetime import date, timedelta
from typing import cast

from sqlalchemy import CursorResult, func, insert, select, text, update
from sqlalchemy.dialects.postgresql import insert as pg_insert
from sqlalchemy.dialects.sqlite import insert as sqlite_insert
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.sql.dml import Insert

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


async def create_many(
    db: AsyncSession,
    user_ids: Iterable[int],
    ntype: str,
    title: str,
    message: str,
    link: str | None = None,
) -> list[Notification]:
    """Bulk fan-out: one flush for every recipient plus one outbox event
    each. Same semantics as calling create() per recipient, but N flushes
    collapse to one (audit M8)."""
    notifications = [
        Notification(user_id=uid, type=ntype, title=title, message=message, link=link)
        for uid in sorted(set(user_ids))
    ]
    if not notifications:
        return []
    db.add_all(notifications)
    await db.flush()
    for n in notifications:
        enqueue(
            db,
            {
                "type": "notification.new",
                "project_id": None,
                "_user_id": n.user_id,
                "payload": notification_out(n),
            },
        )
    return notifications


async def list_notifications(
    db: AsyncSession,
    user_id: int,
    unread_only: bool,
    page: int,
    page_size: int,
    types: list[str] | None = None,
) -> tuple[list[Notification], int, int]:
    cond = [Notification.user_id == user_id, Notification.is_dismissed.is_(False)]
    if types:
        # Optional server-side type filter (csv query param, validated at
        # the API layer against the NotificationType enum); served by
        # ix_notifications_user_type.
        cond.append(Notification.type.in_(types))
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
    # Broadcast the new read state (IMPROVEMENT_PLAN 5.2) so other tabs and
    # devices drop the unread badge without a refetch. Dispatched after the
    # route's commit_and_outbox; the payload is the full updated row, same
    # shape as notification.new.
    enqueue(
        db,
        {
            "type": "notification.updated",
            "project_id": None,
            "_user_id": user_id,
            "payload": notification_out(n),
        },
    )
    return n


async def mark_all_read(db: AsyncSession, user_id: int) -> int:
    # Snapshot the affected rows BEFORE the bulk UPDATE: one directed
    # notification.updated per row keeps the wire shape identical to
    # notification.new (full notification payload) instead of inventing a
    # bulk marker the client would have to special-case. The SELECT/UPDATE
    # race is harmless: events are a best-effort broadcast and every client
    # invalidates the list/unread queries on receipt anyway.
    affected = (
        await db.execute(
            select(Notification).where(
                Notification.user_id == user_id,
                Notification.is_read.is_(False),
                Notification.is_dismissed.is_(False),
            )
        )
    ).scalars().all()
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
    for n in affected:
        n.is_read = True  # keep the ORM objects in sync for the payload
        enqueue(
            db,
            {
                "type": "notification.updated",
                "project_id": None,
                "_user_id": user_id,
                "payload": notification_out(n),
            },
        )
    # UPDATE statements produce a CursorResult (rowcount) at runtime.
    return int(cast("CursorResult", result).rowcount or 0)


# Types the lazy deadline scan can regenerate — deleting one of these must
# stick, so they are soft-dismissed rather than hard-deleted.
_SCANNED_TYPES = ("deadline", "overdue")


async def delete(db: AsyncSession, user_id: int, notification_id: int) -> bool:
    n = await db.get(Notification, notification_id)
    if n is None or n.user_id != user_id:
        return False
    deleted_id = n.id  # capture before delete for the event payload
    if n.type in _SCANNED_TYPES:
        # Soft-delete: the scan deduplicates against existing rows (including
        # dismissed ones), so a hard delete would let it reappear on the next
        # GET /api/notifications.
        n.is_dismissed = True
        n.is_read = True
    else:
        await db.delete(n)
    await db.flush()
    # Broadcast the removal (IMPROVEMENT_PLAN 5.2) — covers BOTH paths: a
    # soft-dismissed row is filtered out of the list exactly like a hard
    # delete, so clients remove it from the cached list either way. Payload
    # mirrors task.deleted ({"task_id": …}) with the notification id.
    enqueue(
        db,
        {
            "type": "notification.deleted",
            "project_id": None,
            "_user_id": user_id,
            "payload": {"notification_id": deleted_id},
        },
    )
    return True


# Days (today included) ahead of the due date that still count as an
# "upcoming deadline"; anything earlier than today is overdue. Shared by the
# scheduled all-users scan and the lazy per-user fallback scan.
_DEADLINE_WINDOW_DAYS = 3


def _classify_due_task(
    task: Task, today: date, soon: date
) -> tuple[str, str, str, str] | None:
    """Return ``(type, title, message, link)`` for a task inside the
    deadline/overdue window, or ``None`` when it is not (yet) eligible."""
    if task.due_date is None:
        return None
    link = f"/projects/{task.project_id}/tasks/{task.id}"
    if task.due_date < today:
        return (
            "overdue",
            "Task overdue",
            f"'{task.title}' was due on {task.due_date.isoformat()}",
            link,
        )
    if task.due_date <= soon:
        return (
            "deadline",
            "Upcoming deadline",
            f"'{task.title}' is due on {task.due_date.isoformat()}",
            link,
        )
    return None


async def _create_scan_notification(
    db: AsyncSession,
    user_id: int,
    ntype: str,
    title: str,
    message: str,
    link: str,
) -> Notification | None:
    """Insert one scan-generated notification idempotently.

    Uses a dialect-specific ``INSERT ... ON CONFLICT DO NOTHING`` whose
    conflict target matches the PARTIAL unique index on
    ``(user_id, type, link) WHERE type IN ('deadline', 'overdue')``
    (migration b1d5e8f30a92, narrowing 3d8b2f9a1c64), so concurrent
    scans/GETs cannot multiply rows. The predicate on the conflict target is
    required: without it the inference would not match the partial index.
    Returns the created row (re-fetched so the WS payload carries its id) or
    ``None`` when the insert was suppressed by a conflict or the row could
    not be read back.
    """
    dialect = db.get_bind().dialect.name
    values = {
        "user_id": user_id,
        "type": ntype,
        "title": title,
        "message": message,
        "link": link,
        "is_read": False,
        "is_dismissed": False,
        "created_at": utcnow(),
    }
    # The partial-index predicate, mirrored from the model/migration. Kept
    # identical on both dialects so the conflict target matches the unique
    # index create_all / alembic produce.
    scanned_predicate = text("type IN ('deadline', 'overdue')")
    stmt: Insert
    if dialect == "postgresql":
        stmt = pg_insert(Notification).values(**values).on_conflict_do_nothing(
            index_elements=["user_id", "type", "link"],
            index_where=scanned_predicate,
        )
    elif dialect == "sqlite":
        # The test schema (built via Base.metadata.create_all) carries the
        # same partial unique index as prod — the model declares
        # sqlite_where — so the conflict target matches it. SQLite supports
        # ``ON CONFLICT ... WHERE`` since 3.24 (verified against the
        # bundled sqlite3); a targeted clause lets the DB-level constraint
        # do the dedup instead of relying solely on the caller's
        # existing-row check.
        stmt = sqlite_insert(Notification).values(**values).on_conflict_do_nothing(
            index_elements=["user_id", "type", "link"],
            index_where=scanned_predicate,
        )
    else:  # pragma: no cover - production is postgres, tests are sqlite
        stmt = insert(Notification).values(**values)
    result = await db.execute(stmt)
    if dialect == "postgresql":
        # Suppression detection on Postgres CANNOT use rowcount or the
        # generic result rows: on this stack (SQLAlchemy 2.x + psycopg3) an
        # INSERT...RETURNING reports rowcount -1 and the RETURNING rows are
        # consumed into ``inserted_primary_key``, leaving the result proxy
        # empty (verified empirically). The pre-fix ``rowcount < 1`` check
        # was therefore true even for real inserts, silently skipping the
        # WS event on every scan-created row. ``inserted_primary_key`` is
        # the truth: set to the new id when the row was inserted, ``None``
        # when ON CONFLICT DO NOTHING suppressed it.
        if cast("CursorResult", result).inserted_primary_key is None:
            return None  # suppressed by ON CONFLICT — the row already exists
    else:
        rowcount = cast("CursorResult", result).rowcount
        if rowcount is not None and rowcount < 1:
            return None  # suppressed by ON CONFLICT — the row already exists
    created = (
        await db.execute(
            select(Notification)
            .where(
                Notification.user_id == user_id,
                Notification.type == ntype,
                Notification.link == link,
            )
            .order_by(Notification.id.desc())
            .limit(1)
        )
    ).scalar_one_or_none()
    if created is None:  # pragma: no cover - defensive; row was just inserted
        return None
    enqueue(
        db,
        {
            "type": "notification.new",
            "project_id": None,
            "_user_id": user_id,
            "payload": notification_out(created),
        },
    )
    return created


async def run_deadline_scan(db: AsyncSession, user_id: int, accessible_ids: set[int]) -> None:
    """Lazily generate `deadline` / `overdue` notifications (spec 3.7).

    Fallback path: the scheduled scan (app.services.notification_scheduler)
    covers every user proactively; this keeps users current when they GET
    the list endpoint. Scoped to tasks assigned to the user inside
    accessible, **non-archived** projects; deduplicated against existing
    notifications of the same type+link — including soft-dismissed ones, so
    a notification the user deleted stays deleted — and inserted through
    conflict-safe SQL, so repeated/concurrent GETs never multiply rows.
    """
    if not accessible_ids:
        return
    today = utcnow().date()
    soon = today + timedelta(days=_DEADLINE_WINDOW_DAYS)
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
                    Notification.user_id == user_id,
                    Notification.type.in_(_SCANNED_TYPES),
                )
            )
        ).all()
    }
    for t in tasks:
        spec = _classify_due_task(t, today, soon)
        if spec is None:
            continue
        ntype, title, msg, link = spec
        if (ntype, link) in existing:
            continue
        if await _create_scan_notification(db, user_id, ntype, title, msg, link):
            existing.add((ntype, link))


async def scan_all_users(db: AsyncSession) -> int:
    """Scheduled deadline/overdue sweep covering **all** users
    (IMPROVEMENT_PLAN 2.3).

    Generates one notification per eligible task (assigned, not completed,
    due within the window, in a non-archived project) for every assignee —
    not only for users who happen to GET the notifications endpoint.
    Idempotent: rows that already exist (including soft-dismissed ones) are
    skipped and inserts go through conflict-safe SQL, so running the sweep
    repeatedly never duplicates. Returns the number of rows created.
    """
    today = utcnow().date()
    soon = today + timedelta(days=_DEADLINE_WINDOW_DAYS)
    tasks = (
        await db.execute(
            select(Task)
            .join(Project, Project.id == Task.project_id)
            .where(
                Project.status != "archived",
                Task.assigned_user_id.is_not(None),
                Task.status != "completed",
                Task.due_date.is_not(None),
            )
        )
    ).scalars().all()
    existing = {
        (uid, t, link)
        for uid, t, link in (
            await db.execute(
                select(Notification.user_id, Notification.type, Notification.link).where(
                    Notification.type.in_(_SCANNED_TYPES)
                )
            )
        ).all()
    }
    created = 0
    for t in tasks:
        assignee_id = t.assigned_user_id
        if assignee_id is None:
            continue
        spec = _classify_due_task(t, today, soon)
        if spec is None:
            continue
        ntype, title, msg, link = spec
        key = (assignee_id, ntype, link)
        if key in existing:
            continue
        if await _create_scan_notification(db, assignee_id, ntype, title, msg, link):
            created += 1
            existing.add(key)
    return created
