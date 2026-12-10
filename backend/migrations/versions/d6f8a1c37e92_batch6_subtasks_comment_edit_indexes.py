"""batch 6 — subtasks, comment editing, audit/upload indexes

Revision ID: d6f8a1c37e92
Revises: b1d5e8f30a92
Create Date: 2026-12-10 12:50:00.000000

Adds the Batch 6 schema:
  * `subtasks` — per-task checklist items (ordered, boolean),
  * `comments.edited_at` — NULL until a comment is edited,
  * `activity_logs(task_id)` — per-task activity history queries,
  * `attachments(uploaded_by)` — per-user upload quota scans.

Models updated to match: app/models/subtask.py (new), app/models/comment.py,
app/models/activity.py, app/models/attachment.py.
"""
from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = 'd6f8a1c37e92'
down_revision: str | None = 'b1d5e8f30a92'
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    # Subtask checklists. `done`/`position` carry server defaults so existing
    # rows (none today, but safe for replayed migrations) stay valid.
    op.create_table(
        'subtasks',
        sa.Column('id', sa.Integer(), nullable=False),
        sa.Column('task_id', sa.Integer(), nullable=False),
        sa.Column('title', sa.String(length=255), nullable=False),
        sa.Column('done', sa.Boolean(), nullable=False, server_default=sa.false()),
        sa.Column('position', sa.Float(), nullable=False, server_default=sa.text('0')),
        sa.Column('created_at', sa.DateTime(), nullable=False),
        sa.ForeignKeyConstraint(['task_id'], ['tasks.id'], ondelete='CASCADE'),
        sa.PrimaryKeyConstraint('id'),
    )
    op.create_index('ix_subtasks_task', 'subtasks', ['task_id'], unique=False)

    # Comment editing: NULL means "never edited".
    op.add_column('comments', sa.Column('edited_at', sa.DateTime(), nullable=True))

    # Per-task activity history (task detail page) + upload quota scans.
    op.create_index('ix_activity_task', 'activity_logs', ['task_id'], unique=False)
    op.create_index('ix_attachments_uploaded_by', 'attachments', ['uploaded_by'], unique=False)


def downgrade() -> None:
    op.drop_index('ix_attachments_uploaded_by', table_name='attachments')
    op.drop_index('ix_activity_task', table_name='activity_logs')
    op.drop_column('comments', 'edited_at')
    op.drop_index('ix_subtasks_task', table_name='subtasks')
    op.drop_table('subtasks')