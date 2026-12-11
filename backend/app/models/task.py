from datetime import date, datetime
from typing import TYPE_CHECKING

from sqlalchemy import Date, DateTime, Float, ForeignKey, Index, String
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.models.base import Base, TimestampMixin

if TYPE_CHECKING:
    from app.models.attachment import Attachment
    from app.models.comment import Comment
    from app.models.project import Project
    from app.models.user import User


class Task(Base, TimestampMixin):
    __tablename__ = "tasks"
    __table_args__ = (
        Index("ix_tasks_project_status_position", "project_id", "status", "position"),
        Index("ix_tasks_assignee", "assigned_user_id"),
        Index("ix_tasks_due_date", "due_date"),
        # FK index (audit M2): user deletion must not seq-scan tasks.
        Index("ix_tasks_created_by", "created_by_id"),
        # GET /tasks default sort is created_at DESC within the accessible-
        # project filter; the (project_id, status, position) composite only
        # serves the filter, not the sort (audit-5 P3-6).
        Index("ix_tasks_project_created", "project_id", "created_at"),
    )

    id: Mapped[int] = mapped_column(primary_key=True)
    project_id: Mapped[int] = mapped_column(
        ForeignKey("projects.id", ondelete="CASCADE"), nullable=False
    )
    title: Mapped[str] = mapped_column(String(255), nullable=False)
    description: Mapped[str | None] = mapped_column(nullable=True)
    status: Mapped[str] = mapped_column(String(20), nullable=False, default="todo")
    priority: Mapped[str] = mapped_column(String(10), nullable=False, default="medium")
    due_date: Mapped[date | None] = mapped_column(Date, nullable=True)
    assigned_user_id: Mapped[int | None] = mapped_column(
        ForeignKey("users.id", ondelete="SET NULL"), nullable=True
    )
    # Extra (see DEVIATIONS.md): needed for "members may delete own-created tasks".
    created_by_id: Mapped[int | None] = mapped_column(
        ForeignKey("users.id", ondelete="SET NULL"), nullable=True
    )
    position: Mapped[float] = mapped_column(Float, nullable=False, default=0.0)
    completed_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    # NOTE (IMPROVEMENT_PLAN 4.5): PostgreSQL deployments additionally have a
    # generated `search_vector tsvector` column + GIN index on this table
    # (migration a7c2e9f41b83), built from title (weight 'A') and description
    # (weight 'B'). It is deliberately NOT mapped here: a Computed(tsvector)
    # column breaks SQLite's create_all (the test dialect has no to_tsvector)
    # and SQLAlchemy's Computed has no per-dialect variant. Full-text queries
    # reference the column via raw SQL in app/repositories/_search.py.

    project: Mapped["Project"] = relationship(back_populates="tasks")
    assignee: Mapped["User | None"] = relationship("User", foreign_keys=[assigned_user_id])
    comments: Mapped[list["Comment"]] = relationship(
        back_populates="task", cascade="all, delete-orphan", passive_deletes=True
    )
    attachments: Mapped[list["Attachment"]] = relationship(
        back_populates="task", cascade="all, delete-orphan", passive_deletes=True
    )
