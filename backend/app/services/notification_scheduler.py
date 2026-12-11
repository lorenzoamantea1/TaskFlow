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
import re
from datetime import timedelta

from apscheduler.schedulers.asyncio import AsyncIOScheduler
from apscheduler.triggers.cron import CronTrigger
from apscheduler.triggers.interval import IntervalTrigger
from sqlalchemy import delete, or_, select

from app.core.security import utcnow
from app.models import ActivityLog, Notification, Project, Task, Token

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


_TASK_LINK_RE = re.compile(r"^/projects/(\d+)/tasks/(\d+)$")


def _task_id_from_link(link: str | None) -> int | None:
    """Extract the task id from a scan notification's link, if any."""
    if not link:
        return None
    m = _TASK_LINK_RE.match(link)
    return int(m.group(2)) if m else None


async def run_cleanup_job(session_factory=None) -> None:
    """Bound the write-only tables: consumed/expired tokens, dismissed
    notifications older than DISMISSED_RETENTION_DAYS, and activity logs
    older than ACTIVITY_RETENTION_DAYS. Failures are logged, never raised
    into the scheduler loop.

    ``session_factory`` is injectable for tests (they run against SQLite,
    not the configured Postgres); the scheduler always uses the default.
    """
    if session_factory is None:
        # Lazy import, matching run_deadline_scan_job: the module stays
        # importable in contexts without a configured database.
        from app.core.database import SessionLocal

        session_factory = SessionLocal

    async with session_factory() as session:
        try:
            now = utcnow()
            await session.execute(
                delete(Token).where(
                    or_(Token.expires_at < now, Token.used_at.is_not(None))
                )
            )
            # Dismissed deadline/overdue rows are the scan's dedup key:
            # purging one while its task would still generate a notification
            # resurrects it on the next sweep, silently undoing the user's
            # dismissal (audit-4 B-P3-1, contradicts DEVIATIONS #1). Keep
            # those rows while the task exists, is not completed, and lives
            # in a non-archived project — the scan only regenerates for
            # exactly that set. Every other dismissed row (and scan rows
            # whose target can no longer regenerate) purges as before.
            cutoff = now - timedelta(days=DISMISSED_RETENTION_DAYS)
            stale = (
                await session.execute(
                    select(Notification.id, Notification.link).where(
                        Notification.is_dismissed.is_(True),
                        Notification.created_at < cutoff,
                        Notification.type.in_(("deadline", "overdue")),
                    )
                )
            ).all()
            # Resolve every candidate's task/project status in ONE query
            # (audit-5 P3-7): the old per-row SELECT meant hundreds of point
            # queries in one transaction after heavy dismissal periods.
            keep: set[int] = set()
            ids_by_task: dict[int, list[int]] = {}
            for n_id, link in stale:
                task_id = _task_id_from_link(link)
                if task_id is None:
                    continue  # unparseable/legacy row: safe to purge
                ids_by_task.setdefault(task_id, []).append(n_id)
            # Chunked: an unbounded IN-list would hit Postgres' parameter
            # limit past ~65k ids and the catch-all below would then skip
            # the ENTIRE cleanup that night (audit-6).
            all_ids = list(ids_by_task.keys())
            for i in range(0, len(all_ids), 1000):
                chunk = all_ids[i:i + 1000]
                rows = (
                    await session.execute(
                        select(Task.id, Task.status, Project.status)
                        .join(Project, Project.id == Task.project_id)
                        .where(Task.id.in_(chunk))
                    )
                ).all()
                for task_id, task_status, project_status in rows:
                    if task_status != "completed" and project_status != "archived":
                        keep.update(ids_by_task[int(task_id)])
            dismissed_delete = delete(Notification).where(
                Notification.is_dismissed.is_(True),
                Notification.created_at < cutoff,
            )
            if keep:
                dismissed_delete = dismissed_delete.where(
                    Notification.id.notin_(keep)
                )
            await session.execute(dismissed_delete)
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
        # audit-8 P3-2: pin to UTC so a host/container timezone change (or a
        # DST transition) can never shift the nightly purge to an unexpected
        # instant. The deadline scan itself is an IntervalTrigger (TZ-free).
        trigger=CronTrigger(hour=3, minute=23, timezone="UTC"),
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
    missed is re-materialized by the next sweep. Callers should await
    something afterwards (the lifespan does) so the shutdown callback
    actually executes before the engine is disposed.
    """
    if _scheduler.running:
        _scheduler.shutdown(wait=True)
        logger.info("notification scheduler stopped")