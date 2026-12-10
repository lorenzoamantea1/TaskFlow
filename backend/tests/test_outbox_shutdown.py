"""Outbox shutdown semantics (IMPROVEMENT_PLAN 5.9).

shutdown_outbox must DRAIN pending dispatch tasks (await them for up to
OUTBOX_DRAIN_TIMEOUT_SECONDS) before cancelling whatever remains — the old
 behaviour cancelled immediately. The tests drive commit_and_outbox with a
monkeypatched ConnectionManager.dispatch so the dispatch tasks are slow /
hanging and the drain is observable without wall-clock races on the real
network path; the timeout constant is patched short instead of sleeping 5 s.
"""
import asyncio

import pytest
from sqlalchemy.ext.asyncio import async_sessionmaker

from app.core import database
from app.services.outbox import enqueue
from app.services.ws_manager import manager


async def _commit_one_event(engine) -> None:
    factory = async_sessionmaker(engine, expire_on_commit=False)
    async with factory() as session:
        session.info.setdefault("outbox", [])
        enqueue(
            session,
            {"type": "notification.updated", "_user_id": 1, "payload": {"id": 1}},
        )
        await database.commit_and_outbox(session)


async def test_shutdown_outbox_drains_pending_dispatches(monkeypatch, engine):
    """A dispatch still in flight at shutdown completes instead of being cancelled."""
    completed: list[dict] = []

    async def slow_dispatch(event):
        await asyncio.sleep(0.05)  # longer than zero: still pending at shutdown
        completed.append(event)

    monkeypatch.setattr(manager, "dispatch", slow_dispatch)
    await _commit_one_event(engine)
    # The dispatch task was created but has not run yet.
    assert database._dispatch_tasks

    await database.shutdown_outbox()

    # Drained: the event was dispatched, nothing left behind.
    assert len(completed) == 1
    assert completed[0]["type"] == "notification.updated"
    assert completed[0]["_user_id"] == 1
    await asyncio.sleep(0)  # let done-callbacks (set discard) run
    assert not database._dispatch_tasks


async def test_shutdown_outbox_cancels_what_outlives_the_timeout(monkeypatch, engine):
    """Tasks unfinished when the drain window expires are cancelled."""
    monkeypatch.setattr(database, "OUTBOX_DRAIN_TIMEOUT_SECONDS", 0.05)

    started = asyncio.Event()

    async def hanging_dispatch(event):
        started.set()
        await asyncio.Event().wait()  # never completes

    monkeypatch.setattr(manager, "dispatch", hanging_dispatch)
    await _commit_one_event(engine)
    task = next(iter(database._dispatch_tasks))

    # Let the task actually start so cancellation is observed mid-flight.
    await asyncio.wait_for(started.wait(), timeout=1.0)

    await database.shutdown_outbox()

    assert task.cancelled()
    await asyncio.sleep(0)  # let done-callbacks (set discard) run
    assert not database._dispatch_tasks


@pytest.mark.asyncio
async def test_shutdown_outbox_is_a_noop_when_nothing_is_pending():
    """No dispatch tasks: shutdown returns immediately, no gather/cancel storm."""
    assert not database._dispatch_tasks
    await database.shutdown_outbox()
    assert not database._dispatch_tasks