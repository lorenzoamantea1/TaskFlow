"""user login lockout

Revision ID: a41f9c2e7b53
Revises: ff158c8312c7
Create Date: 2026-12-23 10:00:00.000000

Adds `users.failed_logins` + `users.locked_until` (pentest #365): bounded
password guessing per account. Model updated to match: app/models/user.py.
"""
from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = 'a41f9c2e7b53'
down_revision: str | None = 'ff158c8312c7'
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column(
        "users", sa.Column("failed_logins", sa.Integer(), nullable=False, server_default="0")
    )
    op.add_column("users", sa.Column("locked_until", sa.DateTime(), nullable=True))


def downgrade() -> None:
    op.drop_column("users", "locked_until")
    op.drop_column("users", "failed_logins")