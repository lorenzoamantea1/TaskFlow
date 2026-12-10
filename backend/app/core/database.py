"""Async engine / session management with proper transaction handling.

WS event flow: services enqueue events on the session (app.services.outbox);
commit_and_outbox dispatches them best-effort AFTER the commit, as
fire-and-forget tasks. A crash between commit and dispatch loses the event —
clients reconcile on WS reconnect (no replay cursor).

Shutdown semantics (IMPROVEMENT_PLAN 5.9): shutdown_outbox DRAINS, it does
not cancel outright — pending dispatch tasks are awaited for up to
OUTBOX_DRAIN_TIMEOUT_SECONDS so queued events still reach connected sockets,
and only whatever is unfinished when that window expires is cancelled.
"""
import asyncio
import logging
from collections.abc import AsyncIterator, Callable

from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine

from app.core.config import settings

logger = logging.getLogger("taskflow.db")

engine = create_async_engine(settings.DATABASE_URL, pool_pre_ping=True)
SessionLocal = async_sessionmaker(engine, expire_on_commit=False)

# Fire-and-forget WebSocket dispatch tasks, kept referenced so they are not
# garbage collected mid-flight and can be drained/cancelled on shutdown.
_dispatch_tasks: set[asyncio.Task] = set()

# Bound on how long app shutdown waits for in-flight WS dispatch tasks to
# drain before cancelling the remainder (IMPROVEMENT_PLAN 5.9). Read at call
# time so tests can patch it.
OUTBOX_DRAIN_TIMEOUT_SECONDS = 5.0


async def get_db() -> AsyncIterator[AsyncSession]:
    """Canonical FastAPI DB dependency. The post-yield commit is only a
    safety net: FastAPI runs dependency teardown AFTER the response is sent,
    so a fast client firing the next request could otherwise read stale data.
    Mutating route handlers MUST call commit_and_outbox(db) before returning.
    """
    async with SessionLocal() as session:
        session.info.setdefault("outbox", [])
        try:
            yield session
            await commit_and_outbox(session)
        except BaseException:
            await session.rollback()
            await _run_callbacks(session, "on_rollback")
            raise


def after_commit(session: AsyncSession, callback: Callable[[], None]) -> None:
    """Register a side effect (e.g. renaming a temp upload) that must only
    happen once the transaction is safely committed."""
    session.info.setdefault("post_commit", []).append(callback)


def on_rollback(session: AsyncSession, callback: Callable[[], None]) -> None:
    """Register a cleanup (e.g. deleting a temp upload) for failed commits."""
    session.info.setdefault("on_rollback", []).append(callback)


async def _run_callbacks(session: AsyncSession, key: str) -> None:
    callbacks = session.info.pop(key, None) or []
    for callback in callbacks:
        try:
            callback()
        except Exception:  # pragma: no cover - cleanup must never mask errors
            logger.exception("post-transaction callback failed")


async def commit_and_outbox(session: AsyncSession) -> None:
    """Commit the transaction BEFORE the response is produced, run any
    registered post-commit side effects, then dispatch queued WebSocket
    events. Idempotent."""
    await session.commit()
    await _run_callbacks(session, "post_commit")
    outbox = session.info.get("outbox") or []
    if outbox:
        session.info["outbox"] = []

        from app.services.ws_manager import manager

        for event in outbox:
            task = asyncio.create_task(manager.dispatch(event))
            _dispatch_tasks.add(task)
            task.add_done_callback(_dispatch_tasks.discard)


async def shutdown_outbox() -> None:
    """Drain in-flight WS dispatch tasks (app shutdown).

    Pending dispatches are awaited for up to OUTBOX_DRAIN_TIMEOUT_SECONDS so
    events queued just before shutdown still reach connected sockets;
    whatever is unfinished when the window expires is then cancelled and
    awaited (best-effort — there is no replay cursor; clients reconcile on
    reconnect). Previously this cancelled immediately, contradicting the
    "drains" behaviour (IMPROVEMENT_PLAN 5.9).
    """
    tasks = list(_dispatch_tasks)
    if not tasks:
        return
    _done, pending = await asyncio.wait(tasks, timeout=OUTBOX_DRAIN_TIMEOUT_SECONDS)
    for task in pending:
        task.cancel()
    if pending:
        await asyncio.gather(*pending, return_exceptions=True)