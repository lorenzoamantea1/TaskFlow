"""Background deadline/overdue notification scan (IMPROVEMENT_PLAN 2.3).

Runs an in-process APScheduler interval job that sweeps **every** user's
eligible tasks and materializes `deadline`/`overdue` notifications
idempotently (PARTIAL unique index on ``(user_id, type, link)`` restricted
to ``type IN ('deadline', 'overdue')`` + ON CONFLICT DO NOTHING targeting
that index — migration b1d5e8f30a92). The notifications list
endpoint is read-only: freshness comes from this sweep, not from a
side-effecting GET (backend audit M9).

Wired into the FastAPI lifespan in ``app.main`` (started after the startup
log, stopped before the rest of the shutdown sequence). Tests call
``notification_service.scan_all_users`` directly — the timer is never
started under pytest.
"""
from __future__ import annotations

import logging
from datetime import timedelta

from apscheduler.schedulers.asyncio import AsyncIOScheduler
from apscheduler.triggers.cron import CronTrigger
from apscheduler.triggers.interval import IntervalTrigger
from sqlalchemy import delete, or_

from app.core.security import utcnow
from app.models import ActivityLog, Notification, Token

logger = logging.getLogger("taskflow.scheduler")

# Scan interval. Deadline/overdue notifications are day-granular, so an
# hourly sweep is responsive enough while keeping DB load negligible; after
# a restart the worst case is one missed interval.
SCAN_INTERVAL_MINUTES = 60

JOB_ID = "deadline_notification_scan"

# Retention cleanup (backend audit M7): tokens, dismissed notifications and
# activity logs are write-only at runtime, so without a purge job the three
# tables grow forever. Dismissed notifications and activity rows are kept
# long enough for auditing, then dropped.
CLEANUP_JOB_ID = "taskflow_retention_cleanup"
DISMISSED_RETENTION_DAYS = 30
ACTIVITY_RETENTION_DAYS = 180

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


async def run_cleanup_job() -> None:
    """Bound the write-only tables: consumed/expired tokens, dismissed
    notifications older than DISMISSED_RETENTION_DAYS, and activity logs
    older than ACTIVITY_RETENTION_DAYS. Failures are logged, never raised
    into the scheduler loop."""
    # Lazy import, matching run_deadline_scan_job: the module stays importable
    # in contexts without a configured database.
    from app.core.database import SessionLocal

    async with SessionLocal() as session:
        try:
            now = utcnow()
            await session.execute(
                delete(Token).where(
                    or_(Token.expires_at < now, Token.used_at.is_not(None))
                )
            )
            await session.execute(
                delete(Notification).where(
                    Notification.is_dismissed.is_(True),
                    Notification.created_at
                    < now - timedelta(days=DISMISSED_RETENTION_DAYS),
                )
            )
            await session.execute(
                delete(ActivityLog).where(
                    ActivityLog.created_at < now - timedelta(days=ACTIVITY_RETENTION_DAYS)
                )
            )
            await session.commit()
        except Exception:
            logger.exception("retention cleanup failed")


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
    _scheduler.add_job(
        run_cleanup_job,
        trigger=CronTrigger(hour=3, minute=23),
        id=CLEANUP_JOB_ID,
        replace_existing=True,
        max_instances=1,
        coalesce=True,
        misfire_grace_time=None,
    )
    _scheduler.start()
    logger.info(
        "notification scheduler started (deadline scan every %d min; daily cleanup)",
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