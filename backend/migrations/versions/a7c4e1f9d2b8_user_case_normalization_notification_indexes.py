"""user case normalization + notification scan/list indexes

Revision ID: a7c4e1f9d2b8
Revises: 3d8b2f9a1c64
Create Date: 2026-12-09 22:30:00.000000

IMPROVEMENT_PLAN 4.1 + 4.6:
- Usernames/emails are now stored lowercased and queried with direct column
  equality (previously ``lower(col) = $1``, which cannot use the btree
  indexes). This migration lowercases any legacy rows that are not already
  lowercase, so the direct-equality lookups stay correct. The UPDATE ...
  WHERE col <> lower(col) statements are idempotent: once every row is
  lowercase they match nothing and change nothing.
- Adds the two missing notification indexes:
  ``(user_id, type)`` — the deadline/overdue scan's dedup query;
  ``(user_id, is_dismissed, created_at)`` — the listing/count query
  (filter + ORDER BY created_at DESC). The existing unique index
  ``uq_notifications_user_type_link`` is left untouched.
"""
from collections.abc import Sequence

from alembic import op

revision: str = 'a7c4e1f9d2b8'
down_revision: str | None = '3d8b2f9a1c64'
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    # 4.1: normalize legacy data so direct (index-serving) equality lookups
    # find every row. Emails were already lowercased on write; usernames were
    # not. Guarded WHERE clauses keep this a no-op on re-runs / clean data.
    op.execute("UPDATE users SET username = lower(username) WHERE username <> lower(username)")
    op.execute("UPDATE users SET email = lower(email) WHERE email <> lower(email)")

    # 4.6: indexes matching the actual notification query patterns.
    op.create_index(
        'ix_notifications_user_type',
        'notifications',
        ['user_id', 'type'],
    )
    op.create_index(
        'ix_notifications_user_dismissed_created',
        'notifications',
        ['user_id', 'is_dismissed', 'created_at'],
    )


def downgrade() -> None:
    # The data normalization is intentionally NOT reversed: restoring the
    # original mixed-case usernames/emails is impossible (the information was
    # overwritten), and lowercase-stored values remain valid for the
    # case-insensitive application logic.
    # IF EXISTS: a database that skipped this revision (e.g. created before
    # it existed) must still downgrade cleanly.
    op.execute("DROP INDEX IF EXISTS ix_notifications_user_dismissed_created")
    op.execute("DROP INDEX IF EXISTS ix_notifications_user_type")