"""notification scan key narrowed to a partial unique index

Revision ID: b1d5e8f30a92
Revises: a7c2e9f41b83
Create Date: 2026-12-10 02:00:00.000000

Migration 3d8b2f9a1c64 made ``(user_id, type, link)`` uniquely indexed to
keep the deadline/overdue scan idempotent — but the BLANKET index also
applied to every repeatable notification type. Moving one task through two
status changes (e.g. in_progress -> in_review -> completed) notifies the
assignee twice with an identical ``(user_id, type, link)``, so the second
plain INSERT hit a UniqueViolation and the move failed with 409.

This migration restricts uniqueness to the idempotently-scanned types only
(``deadline``, ``overdue``) via a PARTIAL unique index. The scan's
INSERT ... ON CONFLICT clauses (notification_service) now carry the same
predicate as their conflict target. Raw SQL with IF [NOT] EXISTS guards so
the migration is re-runnable; the statements are portable across PostgreSQL
and SQLite (the test dialect never runs migrations, but the drift gate and
a stray ``alembic upgrade`` on SQLite stay honest).
"""
from collections.abc import Sequence

from alembic import op

revision: str = 'b1d5e8f30a92'
down_revision: str | None = 'a7c2e9f41b83'
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    # Defensive dedup: the old blanket index guaranteed zero duplicates
    # overall, so this DELETE matches nothing on any real database. It exists
    # so a hand-patched database (e.g. someone dropped the index manually and
    # repeats accumulated) cannot fail the CREATE INDEX below. Same policy as
    # 3d8b2f9a1c64: keep the newest row per group, never touch NULL links
    # (SQL unique constraints treat NULLs as distinct).
    op.execute(
        """
        DELETE FROM notifications
        WHERE link IS NOT NULL
          AND type IN ('deadline', 'overdue')
          AND id NOT IN (
              SELECT MAX(id)
              FROM notifications
              WHERE link IS NOT NULL
                AND type IN ('deadline', 'overdue')
              GROUP BY user_id, type, link
          )
        """
    )
    op.execute("DROP INDEX IF EXISTS uq_notifications_user_type_link")
    op.execute(
        """
        CREATE UNIQUE INDEX IF NOT EXISTS uq_notifications_user_type_link
        ON notifications (user_id, type, link)
        WHERE type IN ('deadline', 'overdue')
        """
    )


def downgrade() -> None:
    op.execute("DROP INDEX IF EXISTS uq_notifications_user_type_link")
    # Restore the pre-existing blanket key. Repeatable-type rows created
    # while the partial index was in force may collide on (user_id, type,
    # link); collapse them (keeping the newest per group — same policy as
    # 3d8b2f9a1c64, NULL links untouched) so the unique index can be
    # rebuilt. Downgrades are inherently destructive; this keeps them from
    # failing on databases that exercised the fix.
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
    op.execute(
        """
        CREATE UNIQUE INDEX IF NOT EXISTS uq_notifications_user_type_link
        ON notifications (user_id, type, link)
        """
    )