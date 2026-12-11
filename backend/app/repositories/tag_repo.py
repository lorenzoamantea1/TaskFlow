from __future__ import annotations

from sqlalchemy import delete, func, insert, select
from sqlalchemy.dialects.postgresql import insert as pg_insert
from sqlalchemy.dialects.sqlite import insert as sqlite_insert
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.sql.dml import Insert

from app.core.security import utcnow
from app.models import Tag, Task, TaskTag


async def _select_tag(db: AsyncSession, name: str) -> Tag | None:
    return (
        await db.execute(select(Tag).where(func.lower(Tag.name) == name.lower()))
    ).scalar_one_or_none()


async def get_or_create_tags(db: AsyncSession, names: list[str]) -> list[Tag]:
    """Resolve tag names to Tag rows, creating missing ones.

    Race-resilient (Batch 6): the old check-then-insert could surface a
    concurrent creator's row as a unique-constraint IntegrityError, which the
    global handler turned into a generic 409. The insert is now a dialect-aware
    ``INSERT ... ON CONFLICT DO NOTHING`` (same pattern as the notification
    scan, notification_service._create_scan_notification) followed by a
    re-select, so a concurrent insert of the same name is simply adopted.
    Happy-path behaviour is unchanged: an existing (case-insensitive) name is
    reused, a new one is created truncated to 60 chars.
    """
    tags: list[Tag] = []
    seen: set[int] = set()
    for raw in names:
        name = raw.strip()
        if not name:
            continue
        tag = await _select_tag(db, name)
        if tag is None:
            tag = await _insert_tag_ignore_conflict(db, name[:60])
        # Dedupe by id: ["bug", "bug"] — or case variants like ["Bug", "bug"],
        # which _select_tag resolves to the same row — would otherwise insert
        # two TaskTag rows for one task and violate the (task_id, tag_id) PK
        # (audit-4 B-P2-1: a valid request surfacing as a generic 409).
        if tag.id in seen:
            continue
        seen.add(tag.id)
        tags.append(tag)
    return tags


async def _insert_tag_ignore_conflict(db: AsyncSession, name: str) -> Tag:
    """Insert a tag, tolerating a concurrent creator of the same name.

    ``ON CONFLICT DO NOTHING`` without a conflict target suppresses the
    losing side of the race on ANY unique constraint of ``tags`` — including
    the case-insensitive expression index ``ix_tags_name_lower`` (audit-3
    F3: a targeted ``index_elements=["name"]`` only arbitrates the plain
    ``name`` constraint, so a concurrent "Bug"/"bug" pair escalated to an
    IntegrityError → generic 409). The row is then re-selected (case
    insensitively) so both callers converge on the same Tag. A plain insert
    remains the fallback for dialects without ON CONFLICT support (and for
    the unlikely case where the re-select finds nothing).
    """
    dialect = db.bind.dialect.name if db.bind is not None else ""
    values = {"name": name, "created_at": utcnow()}
    stmt: Insert
    if dialect == "postgresql":
        stmt = pg_insert(Tag).values(**values).on_conflict_do_nothing()
    elif dialect == "sqlite":
        stmt = sqlite_insert(Tag).values(**values).on_conflict_do_nothing()
    else:  # pragma: no cover - production is postgres, tests are sqlite
        stmt = insert(Tag).values(**values)
    await db.execute(stmt)
    tag = await _select_tag(db, name)
    if tag is None:  # pragma: no cover - defensive; the insert above failed
        tag = Tag(name=name)
        db.add(tag)
        await db.flush()
    return tag


async def set_task_tags(db: AsyncSession, task_id: int, tags: list[Tag]) -> None:
    await db.execute(delete(TaskTag).where(TaskTag.task_id == task_id))
    for tag in tags:
        db.add(TaskTag(task_id=task_id, tag_id=tag.id))
    await db.flush()


async def tags_for_task(db: AsyncSession, task_id: int) -> list[str]:
    rows = await db.execute(
        select(Tag.name)
        .join(TaskTag, TaskTag.tag_id == Tag.id)
        .where(TaskTag.task_id == task_id)
        .order_by(Tag.name)
    )
    return [str(r[0]) for r in rows.all()]


async def tags_for_project(db: AsyncSession, project_id: int) -> list[tuple[int, str]]:
    rows = await db.execute(
        select(Tag.id, Tag.name)
        .join(TaskTag, TaskTag.tag_id == Tag.id)
        .join(Task, Task.id == TaskTag.task_id)
        .where(Task.project_id == project_id)
        .distinct()
        .order_by(Tag.name)
    )
    return [(int(r[0]), str(r[1])) for r in rows.all()]


async def tags_for_projects(db: AsyncSession, project_ids: set[int]) -> list[tuple[int, str]]:
    """(id, name) of every tag used in tasks of the given projects."""
    if not project_ids:
        return []
    rows = await db.execute(
        select(Tag.id, Tag.name)
        .join(TaskTag, TaskTag.tag_id == Tag.id)
        .join(Task, Task.id == TaskTag.task_id)
        .where(Task.project_id.in_(project_ids))
        .distinct()
        .order_by(Tag.name)
    )
    return [(int(r[0]), str(r[1])) for r in rows.all()]