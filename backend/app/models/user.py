from datetime import datetime
from typing import TYPE_CHECKING

from sqlalchemy import Boolean, DateTime, Integer, String
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.models.base import Base, TimestampMixin

if TYPE_CHECKING:
    from app.models.project import Project


class User(Base, TimestampMixin):
    __tablename__ = "users"

    id: Mapped[int] = mapped_column(primary_key=True)
    username: Mapped[str] = mapped_column(String(60), unique=True, index=True, nullable=False)
    email: Mapped[str] = mapped_column(String(255), unique=True, index=True, nullable=False)
    password_hash: Mapped[str] = mapped_column(String(255), nullable=False)
    avatar_url: Mapped[str | None] = mapped_column(String(500), nullable=True)
    is_verified: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    # Bumped on password reset: refresh tokens carry the epoch they were
    # issued with, so resetting a password revokes every outstanding refresh
    # token (stolen-session protection) without tracking individual JTIs.
    token_epoch: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    # Bounded login guessing (pentest #365): consecutive failures lock the
    # account for LOGIN_LOCK_MINUTES; a successful login clears both.
    failed_logins: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    # Naive UTC, like every other timestamp here (models/base.utcnow): the
    # repo stores naive on both SQLite and Postgres, so comparisons in the
    # login lockout stay single-clock.
    locked_until: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    # Platform administration, orthogonal to the per-team / per-project role
    # columns: an admin sees every user and the administration controls
    # (/api/admin/*). Seeded by app.main.lifespan on first boot.
    is_admin: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    # Set when an admin closes the account: login refuses (403) and every
    # live session dies (get_current_user / refresh reject while set).
    # Reversible — clearing it reopens the account.
    closed_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)

    # Same contract as Project.tasks / Project.members: the database owns the
    # cascade (ON DELETE CASCADE), the ORM must not pre-empt it with a
    # `SET owner_id = NULL` UPDATE — owner_id is NOT NULL and the update is
    # what made account deletion surface as a 409.
    owned_projects: Mapped[list["Project"]] = relationship(
        back_populates="owner", cascade="all, delete-orphan", passive_deletes=True
    )
