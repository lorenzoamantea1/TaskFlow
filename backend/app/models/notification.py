from datetime import datetime

from sqlalchemy import Boolean, DateTime, ForeignKey, Index, String, Text, text
from sqlalchemy.orm import Mapped, mapped_column

from app.models.base import Base, utcnow


class Notification(Base):
    __tablename__ = "notifications"
    __table_args__ = (
        Index("ix_notifications_user_read", "user_id", "is_read"),
        # Serves the deadline/overdue scan's dedup query
        # (``WHERE user_id = ? AND type IN (...)``) and any per-type filtering
        # (IMPROVEMENT_PLAN 4.6). Complements — does not replace — the unique
        # index below, which leads with the same columns but includes ``link``.
        Index("ix_notifications_user_type", "user_id", "type"),
        # Serves the listing query
        # (``WHERE user_id = ? AND is_dismissed = false ORDER BY created_at
        # DESC``), including the count and unread-count aggregates
        # (IMPROVEMENT_PLAN 4.6).
        Index("ix_notifications_user_dismissed_created", "user_id", "is_dismissed", "created_at"),
        # The deadline/overdue scan's dedup key (migration 3d8b2f9a1c64 made
        # it a BLANKET unique index; the follow-up migration narrows it).
        # PARTIAL on the idempotently-scanned types only: every other type is
        # legitimately repeatable for the same (user_id, type, link) — e.g.
        # two status changes on one task notify the assignee twice with an
        # identical key, and a blanket unique index turns the second INSERT
        # into a UniqueViolation (409). The scan's ON CONFLICT clauses target
        # exactly this partial index (see notification_service). Declared on
        # the model with BOTH dialect predicates so create_all (tests) and
        # alembic (prod) agree — keeps the migration-drift check clean.
        Index(
            "uq_notifications_user_type_link",
            "user_id",
            "type",
            "link",
            unique=True,
            postgresql_where=text("type IN ('deadline', 'overdue')"),
            sqlite_where=text("type IN ('deadline', 'overdue')"),
        ),
    )

    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), nullable=False
    )
    title: Mapped[str] = mapped_column(String(255), nullable=False)
    message: Mapped[str] = mapped_column(Text, nullable=False)
    type: Mapped[str] = mapped_column(String(20), nullable=False, default="invitation")
    link: Mapped[str | None] = mapped_column(String(500), nullable=True)
    is_read: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    # Deadline/overdue notifications are regenerated lazily by the scan; a
    # user-deleted one is soft-dismissed instead of hard-deleted so it does
    # not reappear on the next scan (see notification_service.delete).
    is_dismissed: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    created_at: Mapped[datetime] = mapped_column(DateTime, nullable=False, default=utcnow)
