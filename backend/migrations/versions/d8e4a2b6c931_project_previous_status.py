"""projects.previous_status for unarchive restore

Backend audit L5: archiving a project forced ``status = "archived"`` and
unarchiving hardcoded ``"active"``, so a project archived from "completed"
came back active. ``previous_status`` remembers the pre-archive state; the
service restores it on unarchive and clears it afterwards. Rows archived
before this migration simply restore to "active" (the service fallback).
"""
from __future__ import annotations

import sqlalchemy as sa
from alembic import op

revision = "d8e4a2b6c931"
down_revision = "c3f8a1e9d470"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column(
        "projects",
        sa.Column("previous_status", sa.String(length=20), nullable=True),
    )


def downgrade() -> None:
    op.drop_column("projects", "previous_status")