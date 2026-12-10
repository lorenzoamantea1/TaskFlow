"""team description

Revision ID: e7b3c9a24d15
Revises: d6f8a1c37e92
Create Date: 2026-12-10 17:30:00.000000

Adds `teams.description` (nullable VARCHAR, same shape as
`projects.description`) so teams can carry a short free-text blurb.

Model updated to match: app/models/team.py.
"""
from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = 'e7b3c9a24d15'
down_revision: str | None = 'd6f8a1c37e92'
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column('teams', sa.Column('description', sa.String(), nullable=True))


def downgrade() -> None:
    op.drop_column('teams', 'description')