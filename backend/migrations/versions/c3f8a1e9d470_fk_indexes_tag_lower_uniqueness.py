"""fk indexes, token expiry index, case-insensitive tag uniqueness

Backend audit M2/M3/M7:

* ``tasks.created_by_id`` and ``comments.user_id`` carried foreign keys with
  no index; every user deletion scanned both tables in full for the FK
  action (``attachments.uploaded_by`` was indexed in d6f8a1c37e92, so this
  was an oversight, not policy).
* ``tokens.expires_at`` had no index although the retention cleanup job
  deletes by it.
* Tag lookups wrap ``name`` in ``lower()`` (case-insensitive reuse), which
  the plain unique index on ``name`` cannot serve → seq scan per lookup.
  A unique functional index on ``lower(name)`` makes those lookups
  index-backed and enforces case-insensitive uniqueness in the database.
  Existing case-variant duplicates are merged first (lowest id wins;
  task_tags are remapped, and rows already covered by the surviving tag are
  dropped so the composite PK never collides).

Downgrade drops the indexes only; the merge is intentionally irreversible
(documented, like the a7c4e1f9d2b8 user-normalization migration).
"""
from __future__ import annotations

import sqlalchemy as sa
from alembic import op

revision = "c3f8a1e9d470"
down_revision = "e7b3c9a24d15"
branch_labels = None
depends_on = None


def _merge_case_variant_tags(bind: sa.Connection) -> None:
    """Collapse duplicate tags that differ only by case (lowest id wins)."""
    pairs = bind.execute(
        sa.text(
            "SELECT keep.id, gone.id FROM tags keep "
            "JOIN tags gone ON lower(gone.name) = lower(keep.name) "
            "AND gone.id > keep.id"
        )
    ).all()
    for keep_id, gone_id in pairs:
        # Drop associations the surviving tag already covers (PK is
        # (task_id, tag_id)), then remap the rest, then delete the tag.
        bind.execute(
            sa.text(
                "DELETE FROM task_tags WHERE tag_id = :gone AND EXISTS ("
                "SELECT 1 FROM task_tags x WHERE x.task_id = task_tags.task_id "
                "AND x.tag_id = :keep)"
            ),
            {"gone": gone_id, "keep": keep_id},
        )
        bind.execute(
            sa.text("UPDATE task_tags SET tag_id = :keep WHERE tag_id = :gone"),
            {"gone": gone_id, "keep": keep_id},
        )
        bind.execute(sa.text("DELETE FROM tags WHERE id = :gone"), {"gone": gone_id})


def upgrade() -> None:
    _merge_case_variant_tags(op.get_bind())
    op.create_index("ix_tasks_created_by", "tasks", ["created_by_id"])
    op.create_index("ix_comments_user", "comments", ["user_id"])
    op.create_index("ix_tokens_expires_at", "tokens", ["expires_at"])
    op.create_index("ix_tags_name_lower", "tags", [sa.text("lower(name)")], unique=True)


def downgrade() -> None:
    op.drop_index("ix_tags_name_lower", table_name="tags")
    op.drop_index("ix_tokens_expires_at", table_name="tokens")
    op.drop_index("ix_comments_user", table_name="comments")
    op.drop_index("ix_tasks_created_by", table_name="tasks")