from datetime import datetime

from sqlalchemy import JSON, DateTime, ForeignKey, Index, String
from sqlalchemy.orm import Mapped, mapped_column

from app.models.base import Base, utcnow


class ActivityLog(Base):
    __tablename__ = "activity_logs"
    __table_args__ = (
        Index("ix_activity_project_created", "project_id", "created_at"),
        Index("ix_activity_team", "team_id"),
        # Per-task activity history (task detail page) + ?task_id= feed filter
        # (migration d6f8a1c37e92).
        Index("ix_activity_task", "task_id"),
        # Global feed (GET /api/activity) sorts across all three scope
        # branches — without a plain created_at index Postgres seq-scans +
        # top-N sorts the fastest-growing table on every dashboard load
        # (audit-5 P2-1).
        Index("ix_activity_created", "created_at"),
    )

    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int | None] = mapped_column(
        ForeignKey("users.id", ondelete="SET NULL"), nullable=True, index=True
    )
    project_id: Mapped[int | None] = mapped_column(
        ForeignKey("projects.id", ondelete="CASCADE"), nullable=True
    )
    # Deliberately NO foreign key: team audit rows must survive team deletion
    # (same rationale as project.deleted being logged with project_id=None).
    # The global feed shows these rows to members of the referenced team.
    team_id: Mapped[int | None] = mapped_column(nullable=True)
    task_id: Mapped[int | None] = mapped_column(
        ForeignKey("tasks.id", ondelete="CASCADE"), nullable=True
    )
    action: Mapped[str] = mapped_column(String(40), nullable=False)
    # Column name "metadata" is reserved on declarative classes; mapped as "extra".
    extra: Mapped[dict | None] = mapped_column("metadata", JSON, nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime, nullable=False, default=utcnow)
