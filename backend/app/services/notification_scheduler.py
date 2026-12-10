"""Background deadline/overdue notification scan (IMPROVEMENT_PLAN 2.3).

Runs an in-process APScheduler interval job that sweeps **every** user's
eligible tasks and materializes `deadline`/`overdue` notifications
idempotently (PARTIAL unique index on ``(user_id, type, link)`` restricted
to ``type IN ('deadline', 'overdue')`` + ON CONFLICT DO NOTHING targeting
that index — migration b1d5e8f30a92). The lazy scan in the notifications
list endpoint stays as a fallback for immediate freshness.

Wired into the FastAPI lifespan in ``app.main`` (started after the startup
log, stopped before the rest of the shutdown sequence). Tests call
``notification_service.scan_all_users`` directly — the timer is never
started under pytest.
"""
from __future__ import annotations

import logging

from apscheduler.schedulers.asyncio import AsyncIOScheduler
from apscheduler.triggers.interval import IntervalTrigger

logger = logging.getLogger("taskflow.scheduler")

# Scan interval. Deadline/overdue notifications are day-granular, so an
# hourly sweep is responsive enough while keeping DB load negligible; after
# a restart the worst case is one missed interval (the lazy endpoint scan
# still covers users the moment they GET the list).
SCAN_INTERVAL_MINUTES = 60

JOB_ID = "deadline_notification_scan"

_scheduler = AsyncIOScheduler()


async def run_deadline_scan_job() -> None:
    """Job body: sweep all users on a dedicated session, then commit and
    fan the new notifications out through the WS outbox. Never raises — a
    failed sweep is logged and retried on the next interval."""
    from app.core.database import SessionLocal, commit_and_outbox
    from app.services import notification_service

    async with SessionLocal() as session:
        try:
            created = await notification_service.scan_all_users(session)
            await commit_and_outbox(session)
            if created:
                logger.info("deadline scan: created %d notification(s)", created)
        except Exception:
            logger.exception("deadline scan failed")


def start_scheduler() -> None:
    """Start the interval scheduler. Idempotent; safe to call twice."""
    if _scheduler.running:
        return
    _scheduler.add_job(
        run_deadline_scan_job,
        trigger=IntervalTrigger(minutes=SCAN_INTERVAL_MINUTES),
        id=JOB_ID,
        replace_existing=True,
        max_instances=1,
        coalesce=True,
        misfire_grace_time=None,
    )
    _scheduler.start()
    logger.info(
        "notification scheduler started (deadline scan every %d min)",
        SCAN_INTERVAL_MINUTES,
    )


def stop_scheduler() -> None:
    """Stop the scheduler.

    Note: APScheduler's asyncio executor cannot honor ``wait=True`` — it
    cancels any in-flight scan job instead (and the shutdown itself runs as
    a loop callback at the next await point). That is safe here: the scan is
    idempotent, its session rolls back with the cancellation, and anything
    missed is re-materialized by the next sweep or by the lazy endpoint
    scan. Callers should await something afterwards (the lifespan does) so
    the shutdown callback actually executes before the engine is disposed.
    """
    if _scheduler.running:
        _scheduler.shutdown(wait=True)
        logger.info("notification scheduler stopped")