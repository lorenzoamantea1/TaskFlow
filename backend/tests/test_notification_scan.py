"""Deadline/overdue notification scan (IMPROVEMENT_PLAN 2.3).

The APScheduler timer itself is never started under tests — the scan
coroutine (``notification_service.scan_all_users``) and the lazy list-endpoint
fallback are exercised directly against the test database.
"""
from __future__ import annotations

from datetime import timedelta

import pytest
from conftest import add_member, make_project, make_task, register_user
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import async_sessionmaker

from app.core.security import utcnow
from app.models import Notification
from app.services import notification_service


@pytest.fixture()
async def session_factory(engine):
    return async_sessionmaker(engine, expire_on_commit=False)


async def _scanned_counts(session, user_id: int) -> dict[str, int]:
    rows = await session.execute(
        select(Notification.type, func.count(Notification.id))
        .where(
            Notification.user_id == user_id,
            Notification.type.in_(["deadline", "overdue"]),
        )
        .group_by(Notification.type)
    )
    return {str(t): int(c) for t, c in rows.all()}


async def _setup(client):
    """Owner + member in an active project with tasks covering every
    eligibility branch, plus an archived project that must stay excluded."""
    owner = await register_user(client, "scan-owner@example.test", username="scanowner")
    member = await register_user(client, "scan-member@example.test", username="scanmember")
    project = await make_project(client, owner["headers"])
    await add_member(client, owner["headers"], project["id"], "scan-member@example.test")
    today = utcnow().date()
    mid = member["user"]["id"]

    # Eligible: overdue (due yesterday) and deadline (due today), both open.
    overdue_task = await make_task(
        client, owner["headers"], project["id"], title="Overdue one",
        due_date=(today - timedelta(days=1)).isoformat(), assigned_user_id=mid,
    )
    deadline_task = await make_task(
        client, owner["headers"], project["id"], title="Due today",
        due_date=today.isoformat(), assigned_user_id=mid,
    )
    # Not eligible: due outside the 3-day window.
    await make_task(
        client, owner["headers"], project["id"], title="Far future",
        due_date=(today + timedelta(days=10)).isoformat(), assigned_user_id=mid,
    )
    # Not eligible: completed.
    await make_task(
        client, owner["headers"], project["id"], title="Done",
        due_date=(today - timedelta(days=2)).isoformat(),
        assigned_user_id=mid, status="completed",
    )
    # Not eligible: archived project. The task is created while the project
    # is still active — Batch 6 blocks task writes into archived projects
    # (409) — and what the scan must skip is the task's archived project at
    # scan time, regardless of when the task was created.
    archived = await make_project(client, owner["headers"], name="Archive")
    await add_member(client, owner["headers"], archived["id"], "scan-member@example.test")
    await make_task(
        client, owner["headers"], archived["id"], title="Archived overdue",
        due_date=(today - timedelta(days=1)).isoformat(), assigned_user_id=mid,
    )
    resp = await client.post(
        f"/api/projects/{archived['id']}/archive",
        json={"archived": True}, headers=owner["headers"],
    )
    assert resp.status_code == 200, resp.text
    return owner, member, project, overdue_task, deadline_task


async def test_scan_all_users_creates_one_per_eligible_task(client, session_factory):
    """(a) The scheduled scan covers every user and creates exactly one
    deadline/overdue notification per eligible task."""
    _owner, member, _project, overdue_task, _deadline_task = await _setup(client)

    async with session_factory() as session:
        created = await notification_service.scan_all_users(session)
        await session.commit()
    assert created == 2  # one overdue + one deadline, both for the member

    async with session_factory() as session:
        counts = await _scanned_counts(session, member["user"]["id"])
        assert counts == {"overdue": 1, "deadline": 1}
        rows = (
            await session.execute(
                select(Notification).where(
                    Notification.user_id == member["user"]["id"],
                    Notification.type.in_(["deadline", "overdue"]),
                )
            )
        ).scalars().all()
    overdue = next(n for n in rows if n.type == "overdue")
    assert overdue.title == "Task overdue"
    assert overdue.link == f"/projects/{overdue_task['project_id']}/tasks/{overdue_task['id']}"
    assert overdue.is_dismissed is False


async def test_scan_all_users_is_idempotent(client, session_factory):
    """(b) Running the scheduled scan twice creates no duplicates."""
    _owner, member, _project, _a, _b = await _setup(client)

    async with session_factory() as session:
        first = await notification_service.scan_all_users(session)
        await session.commit()
    async with session_factory() as session:
        second = await notification_service.scan_all_users(session)
        await session.commit()
        counts = await _scanned_counts(session, member["user"]["id"])

    assert first == 2
    assert second == 0
    assert counts == {"overdue": 1, "deadline": 1}


async def test_list_endpoint_is_read_only_and_scan_is_idempotent(client, session_factory):
    """(c) GET /api/notifications is read-only (backend audit M9): polling
    must not materialize rows. The scan itself stays idempotent — repeated
    sweeps must not multiply rows."""
    _owner, member, _project, _a, _b = await _setup(client)

    resp = await client.get("/api/notifications", headers=member["headers"])
    assert resp.status_code == 200, resp.text
    # Setup created assignment notices; a GET must NOT add scan rows.
    assert not [n for n in resp.json()["items"] if n["type"] in ("deadline", "overdue")]

    resp = await client.get("/api/notifications", headers=member["headers"])
    assert resp.status_code == 200, resp.text
    assert not [n for n in resp.json()["items"] if n["type"] in ("deadline", "overdue")]

    async with session_factory() as session:
        await notification_service.scan_all_users(session)
        await session.commit()
        await notification_service.scan_all_users(session)
        await session.commit()

    resp = await client.get("/api/notifications", headers=member["headers"])
    assert resp.status_code == 200, resp.text
    types = [n["type"] for n in resp.json()["items"]]
    assert "overdue" in types and "deadline" in types

    async with session_factory() as session:
        counts = await _scanned_counts(session, member["user"]["id"])
    assert counts == {"overdue": 1, "deadline": 1}


async def test_dismissed_scan_notification_stays_dismissed(client, session_factory):
    """A soft-dismissed deadline/overdue notification is never resurrected
    by a later scan (DEVIATIONS.md #1/#9)."""
    _owner, member, _project, _a, _b = await _setup(client)

    async with session_factory() as session:
        await notification_service.scan_all_users(session)
        await session.commit()

    notes = await client.get("/api/notifications", headers=member["headers"])
    overdue = next(n for n in notes.json()["items"] if n["type"] == "overdue")
    resp = await client.delete(f"/api/notifications/{overdue['id']}", headers=member["headers"])
    assert resp.status_code == 200, resp.text

    async with session_factory() as session:
        await notification_service.scan_all_users(session)
        await session.commit()
        rows = (
            await session.execute(
                select(Notification).where(
                    Notification.user_id == member["user"]["id"],
                    Notification.type == "overdue",
                )
            )
        ).scalars().all()

    assert len(rows) == 1  # no second row created
    assert rows[0].is_dismissed is True
    assert rows[0].is_read is True
    # Hidden from the list endpoint.
    notes = await client.get("/api/notifications", headers=member["headers"])
    assert all(n["type"] != "overdue" for n in notes.json()["items"])