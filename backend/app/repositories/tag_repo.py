from __future__ import annotations

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models import Tag, Task, TaskTag


async def get_or_create_tags(db: AsyncSession, names: list[str]) -> list[Tag]:
    tags: list[Tag] = []
    for raw in names:
        name = raw.strip()
        if not name:
            continue
        tag = (
            await db.execute(select(Tag).where(func.lower(Tag.name) == name.lower()))
        ).scalar_one_or_none()
        if tag is None:
            tag = Tag(name=name[:60])
            db.add(tag)
            await db.flush()
        tags.append(tag)
    return tags


async def set_task_tags(db: AsyncSession, task_id: int, tags: list[Tag]) -> None:
    await db.execute(TaskTag.__table__.delete().where(TaskTag.task_id == task_id))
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
