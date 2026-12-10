"""Notification read/delete WS broadcast (IMPROVEMENT_PLAN 5.2).

mark_read / mark_all_read / delete must enqueue DIRECTED outbox events
(``notification.updated`` / ``notification.deleted``) so unread badges and
the list stay live across tabs/devices. The service-level tests inspect the
session outbox directly (deterministic — no sockets, no timing); the
end-to-end test drives the real dispatch path with fake sockets attached to
the singleton ConnectionManager.
"""
import asyncio

from sqlalchemy import select
from sqlalchemy.ext.asyncio import async_sessionmaker

from app.core import database
from app.models import Notification
from app.services import notification_service
from app.services.ws_manager import manager


async def _session(engine):
    factory = async_sessionmaker(engine, expire_on_commit=False)
    session = factory()
    session.info.setdefault("outbox", [])
    return session


async def _make_notification(session, user_id: int, **overrides) -> Notification:
    defaults = dict(user_id=user_id, type="assignment", title="t", message="m")
    n = Notification(**(defaults | overrides))
    session.add(n)
    await session.commit()
    return n


async def test_mark_read_enqueues_directed_updated_event(engine):
    async with await _session(engine) as session:
        n = await _make_notification(session, user_id=11)
        result = await notification_service.mark_read(session, 11, n.id)

        assert result is not None and result.is_read is True
        events = session.info["outbox"]
        assert len(events) == 1
        event = events[0]
        assert event["type"] == "notification.updated"
        assert event["project_id"] is None
        # Directed at the owning user only (ws_manager routes on _user_id).
        assert event["_user_id"] == 11
        assert event["timestamp"]  # stamped by outbox.enqueue
        # Payload is the full updated row — same shape as notification.new.
        assert event["payload"]["id"] == n.id
        assert event["payload"]["is_read"] is True


async def test_mark_read_misses_emit_nothing(engine):
    async with await _session(engine) as session:
        n = await _make_notification(session, user_id=11)
        # Someone else's notification: 404 at the route, no event here.
        assert await notification_service.mark_read(session, 12, n.id) is None
        # Unknown id: same.
        assert await notification_service.mark_read(session, 11, 999999) is None
        assert session.info["outbox"] == []


async def test_mark_all_read_enqueues_one_event_per_unread_row(engine):
    async with await _session(engine) as session:
        unread_a = await _make_notification(session, user_id=11)
        unread_b = await _make_notification(session, user_id=11, title="second")
        # Already-read and dismissed-unread rows must NOT be broadcast.
        read_one = await _make_notification(session, user_id=11, is_read=True)
        dismissed = await _make_notification(
            session, user_id=11, is_dismissed=True, type="deadline", link="/x"
        )
        # Another user's unread row is out of scope entirely.
        other = await _make_notification(session, user_id=12)

        updated = await notification_service.mark_all_read(session, 11)

        assert updated == 2
        events = session.info["outbox"]
        assert len(events) == 2
        by_id = {event["payload"]["id"]: event for event in events}
        assert set(by_id) == {unread_a.id, unread_b.id}
        for event in events:
            assert event["type"] == "notification.updated"
            assert event["project_id"] is None
            assert event["_user_id"] == 11
            assert event["payload"]["is_read"] is True
        # The excluded rows kept their state.
        assert read_one.is_read is True
        assert dismissed.is_dismissed is True and dismissed.is_read is False
        assert other.is_read is False


async def test_mark_all_read_without_unreads_emits_nothing(engine):
    async with await _session(engine) as session:
        await _make_notification(session, user_id=11, is_read=True)
        assert await notification_service.mark_all_read(session, 11) == 0
        assert session.info["outbox"] == []


async def test_delete_emits_deleted_event_for_hard_and_soft_paths(engine):
    async with await _session(engine) as session:
        hard = await _make_notification(session, user_id=11, type="assignment")
        soft = await _make_notification(
            session, user_id=11, type="deadline", link="/projects/1/tasks/2"
        )

        assert await notification_service.delete(session, 11, hard.id) is True
        assert await notification_service.delete(session, 11, soft.id) is True

        events = session.info["outbox"]
        assert [event["type"] for event in events] == [
            "notification.deleted",
            "notification.deleted",
        ]
        for event in events:
            assert event["project_id"] is None
            assert event["_user_id"] == 11
            assert set(event["payload"]) == {"notification_id"}
        assert events[0]["payload"]["notification_id"] == hard.id
        assert events[1]["payload"]["notification_id"] == soft.id

        # Persistence matches the broadcast: hard row gone, soft row kept
        # but dismissed (the list endpoint filters it out either way).
        await session.commit()
        remaining = (
            (await session.execute(select(Notification).where(Notification.id == soft.id)))
            .scalars()
            .all()
        )
        assert len(remaining) == 1
        assert remaining[0].is_dismissed is True and remaining[0].is_read is True
        gone = (
            await session.execute(select(Notification).where(Notification.id == hard.id))
        ).scalars().all()
        assert gone == []


async def test_delete_misses_emit_nothing(engine):
    async with await _session(engine) as session:
        n = await _make_notification(session, user_id=11)
        assert await notification_service.delete(session, 12, n.id) is False
        assert await notification_service.delete(session, 11, 999999) is False
        assert session.info["outbox"] == []


def _fake_ws(sent: list):
    class WS:
        async def send_json(self, payload):
            sent.append(payload)

    return WS()


async def test_updated_event_dispatches_only_to_the_target_user(engine):
    """End-to-end: service -> outbox -> commit_and_outbox -> ws_manager.

    The event must reach every socket of the owning user and nobody else.
    """
    target_msgs: list = []
    other_msgs: list = []
    target_ws = _fake_ws(target_msgs)
    other_ws = _fake_ws(other_msgs)
    manager.connect(target_ws, user_id=11, project_ids=set())
    manager.connect(other_ws, user_id=12, project_ids=set())
    try:
        async with await _session(engine) as session:
            n = await _make_notification(session, user_id=11)
            await notification_service.mark_read(session, 11, n.id)
            before = set(database._dispatch_tasks)
            await database.commit_and_outbox(session)
            new_tasks = database._dispatch_tasks - before

        # Drain the fire-and-forget dispatch tasks deterministically.
        await asyncio.gather(*new_tasks, return_exceptions=True)

        assert len(target_msgs) == 1
        assert target_msgs[0]["type"] == "notification.updated"
        assert target_msgs[0]["payload"]["id"] == n.id
        assert target_msgs[0]["payload"]["is_read"] is True
        assert other_msgs == []
    finally:
        manager.disconnect(target_ws)
        manager.disconnect(other_ws)