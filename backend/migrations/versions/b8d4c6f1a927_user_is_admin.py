"""user is_admin

Revision ID: b8d4c6f1a927
Revises: a41f9c2e7b53
Create Date: 2026-12-23 12:00:00.000000

Adds `users.is_admin` (NOT NULL, default false) — the platform-administration
flag behind /api/admin/* and the /admin dashboard. Orthogonal to the team and
project role columns: it grants nothing inside a project, it grants the
administration surface. The admin account itself is seeded at startup by
app.main.lifespan (idempotent), not here, so the password stays out of
migration history.

Model updated to match: app/models/user.py.
"""
from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = 'b8d4c6f1a927'
down_revision: str | None = 'a41f9c2e7b53'
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column(
        "users",
        sa.Column("is_admin", sa.Boolean(), nullable=False, server_default=sa.false()),
    )


def downgrade() -> None:
    op.drop_column("users", "is_admin")