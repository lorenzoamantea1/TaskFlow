"""user closed_at

Revision ID: d2a7f5b8c431
Revises: b8d4c6f1a927
Create Date: 2026-12-23 18:00:00.000000

Adds `users.closed_at` (nullable naive UTC): the reversible "account closed"
state behind the administration panel's Close/Reopen control. While set,
login refuses and live sessions are rejected; clearing it reopens.

Model updated to match: app/models/user.py.
"""
from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = 'd2a7f5b8c431'
down_revision: str | None = 'b8d4c6f1a927'
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column("users", sa.Column("closed_at", sa.DateTime(), nullable=True))


def downgrade() -> None:
    op.drop_column("users", "closed_at")