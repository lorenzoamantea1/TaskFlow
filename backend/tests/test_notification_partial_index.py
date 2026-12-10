"""Regression tests for the notification scan-key bug (migration b1d5e8f30a92).

The deadline/overdue scan's dedup key used to be a BLANKET unique index on
``(user_id, type, link)`` (migration 3d8b2f9a1c64), so it also applied to
every REPEATABLE type: moving one task through two status changes notified
the assignee twice with an identical key -> UniqueViolation -> 409 on the
move. The index is now PARTIAL (``type IN ('deadline', 'overdue')``). These
tests pin both halves of the contract:

(a) repeatable types (``status_change`` and friends) may insert more than
    once for the same ``(user_id, type, link)`` — at the service level and
    through the API (the two-step move that used to 409);
(b) the deadline scan stays idempotent AT THE DB LEVEL: the scan insert's
    ON CONFLICT target matches the partial index, so re-inserting the same
    ``(user, type, link)`` is suppressed even when the caller's
    existing-row check is bypassed — while a raw duplicate of a scanned
    type still violates the constraint;
(c) the partial index itself exists in the create_all schema with the right
    predicate (sqlite_master carries exactly what the alembic migration
    produces on prod; the migration itself is covered by the drift gate).
"""
from __future__ import annotations

import pytest
from conftest import add_member, make_project, make_task, register_user
from sqlalchemy import func, select, text
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import async_sessionmaker

from app.core.security import utcnow
from app.models import Notification
from app.services import notification_service


@pytest.fixture()
async def session_factory(engine):
    return async_sessionmaker(engine, expire_on_commit=False)


async def test_repeatable_status_change_notifications_both_insert(client, session_factory):
    """(a, service level) The same (user_id, 'status_change', link) may be
    inserted more than once — the blanket index used to reject the second
    row here."""
    owner = await register_user(client, "pi-owner@example.test", username="piowner")
    member = await register_user(client, "pi-member@example.test", username="pimember")
    project = await make_project(client, owner["headers"])
    await add_member(client, owner["headers"], project["id"], "pi-member@example.test")
    task = await make_task(client, owner["headers"], project["id"],
                           title="Repeatable", assigned_user_id=member["user"]["id"])
    link = f"/projects/{project['id']}/tasks/{task['id']}"

    async with session_factory() as session:
        for old, new in (("todo", "in_progress"), ("in_progress", "completed")):
            await notification_service.create(
                session, member["user"]["id"], "status_change",
                "Status changed", f"moved {old} -> {new}", link=link,
            )
        await session.commit()
        rows = (
            await session.execute(
                select(Notification).where(
                    Notification.user_id == member["user"]["id"],
                    Notification.type == "status_change",
                )
            )
        ).scalars().all()
    assert len(rows) == 2  # blanket index would have raised on the second


async def test_two_status_changes_through_api_both_succeed(client, session_factory):
    """(a, API level) The user-visible regression: two moves of one task by
    a different actor both return 200 (the second used to 409 via the
    IntegrityError handler) and the assignee ends up with two status_change
    notifications."""
    owner = await register_user(client, "pi2-owner@example.test", username="pi2owner")
    member = await register_user(client, "pi2-member@example.test", username="pi2member")
    project = await make_project(client, owner["headers"])
    await add_member(client, owner["headers"], project["id"], "pi2-member@example.test")
    task = await make_task(client, owner["headers"], project["id"],
                           title="Two-step", assigned_user_id=member["user"]["id"])

    resp = await client.patch(f"/api/tasks/{task['id']}/move",
                              json={"status": "in_review", "position": 1000.0},
                              headers=owner["headers"])
    assert resp.status_code == 200, resp.text
    resp = await client.patch(f"/api/tasks/{task['id']}/move",
                              json={"status": "completed", "position": 2000.0},
                              headers=owner["headers"])
    assert resp.status_code == 200, resp.text

    notes = await client.get("/api/notifications", headers=member["headers"])
    assert notes.status_code == 200, notes.text
    statuses = [n for n in notes.json()["items"] if n["type"] == "status_change"]
    assert len(statuses) == 2


async def test_scan_insert_is_idempotent_at_db_level(client, session_factory):
    """(b) Bypassing the scan's caller-side existing-row check, a second
    insert of the same (user, 'deadline', link) is suppressed by the
    partial index's ON CONFLICT — and a raw duplicate of a scanned type
    still violates the constraint."""
    owner = await register_user(client, "pi3-owner@example.test", username="pi3owner")
    member = await register_user(client, "pi3-member@example.test", username="pi3member")
    project = await make_project(client, owner["headers"])
    await add_member(client, owner["headers"], project["id"], "pi3-member@example.test")
    task = await make_task(client, owner["headers"], project["id"],
                           title="Scan key", assigned_user_id=member["user"]["id"])
    link = f"/projects/{project['id']}/tasks/{task['id']}"

    async with session_factory() as session:
        first = await notification_service._create_scan_notification(
            session, member["user"]["id"], "deadline", "Upcoming deadline", "due soon", link)
        second = await notification_service._create_scan_notification(
            session, member["user"]["id"], "deadline", "Upcoming deadline", "due soon", link)
        await session.commit()
        assert first is not None
        assert second is None  # suppressed by ON CONFLICT against the partial index
        count = (
            await session.execute(
                select(func.count(Notification.id)).where(
                    Notification.user_id == member["user"]["id"],
                    Notification.type == "deadline",
                )
            )
        ).scalar_one()
        assert int(count) == 1

        # The constraint still guards scanned types: a raw duplicate INSERT
        # (no ON CONFLICT clause) must violate the partial index.
        with pytest.raises(IntegrityError):
            await session.execute(
                Notification.__table__.insert().values(
                    user_id=member["user"]["id"], type="deadline", link=link,
                    title="Raw dup", message="must violate",
                    is_read=False, is_dismissed=False, created_at=utcnow(),
                )
            )


async def test_partial_index_shape_in_schema(engine):
    """(c) The unique index on notifications is PARTIAL with the
    deadline/overdue predicate — the blanket form is gone. The test schema
    is built via Base.metadata.create_all from the model, which declares the
    same postgresql_where/sqlite_where the migration creates on prod."""
    async with engine.connect() as conn:
        row = (
            await conn.execute(
                text(
                    "SELECT sql FROM sqlite_master "
                    "WHERE type = 'index' AND name = 'uq_notifications_user_type_link'"
                )
            )
        ).one_or_none()
    assert row is not None, "uq_notifications_user_type_link missing from the schema"
    sql = row[0]
    assert "UNIQUE" in sql.upper()
    assert "WHERE" in sql.upper(), f"index is still blanket (no WHERE): {sql}"
    assert "'deadline'" in sql and "'overdue'" in sql