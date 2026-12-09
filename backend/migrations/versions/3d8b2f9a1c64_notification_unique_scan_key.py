"""notification unique scan key

Revision ID: 3d8b2f9a1c64
Revises: f72c43aa66c9
Create Date: 2026-12-09 19:30:00.000000

"""
from collections.abc import Sequence

from alembic import op

revision: str = '3d8b2f9a1c64'
down_revision: str | None = 'f72c43aa66c9'
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    # The lazy deadline/overdue scan used to race concurrent GETs into
    # duplicate rows (IMPROVEMENT_PLAN 2.3). Collapse any pre-existing
    # duplicates first — keeping the newest row per (user_id, type, link) —
    # so the unique index below can be created on tables that already hold
    # data. Rows with a NULL link are deliberately untouched: SQL unique
    # constraints treat NULLs as distinct, so they never conflict and must
    # not be collapsed away.
    op.execute(
        """
        DELETE FROM notifications
        WHERE link IS NOT NULL
          AND id NOT IN (
              SELECT MAX(id)
              FROM notifications
              WHERE link IS NOT NULL
              GROUP BY user_id, type, link
          )
        """
    )
    op.create_index(
        'uq_notifications_user_type_link',
        'notifications',
        ['user_id', 'type', 'link'],
        unique=True,
    )


def downgrade() -> None:
    op.drop_index('uq_notifications_user_type_link', table_name='notifications')