"""tasks full-text search vector (IMPROVEMENT_PLAN 4.5)

Adds the generated `search_vector tsvector` column (title weighted 'A',
description weighted 'B') plus a GIN index so `GET /api/tasks?q=` can use
PostgreSQL full-text search (`websearch_to_tsquery` + `ts_rank`) instead of
unindexed leading-wildcard LIKE scans. The column is intentionally unmapped
on the SQLAlchemy model (SQLite compatibility); the FTS query path lives in
app/repositories/_search.py and keeps a LIKE fallback on non-PostgreSQL
dialects.

Revision ID: a7c2e9f41b83
Revises: a7c4e1f9d2b8
Create Date: 2026-12-09 22:30:00.000000

"""
from collections.abc import Sequence

from alembic import op

revision: str = 'a7c2e9f41b83'
down_revision: str | None = 'a7c4e1f9d2b8'
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


# Mirrored in app/repositories/_search.py::TSVECTOR_EXPRESSION.
_TSVECTOR_EXPRESSION = (
    "setweight(to_tsvector('english', coalesce(title, '')), 'A') || "
    "setweight(to_tsvector('english', coalesce(description, '')), 'B')"
)


def upgrade() -> None:
    # tsvector + GIN are PostgreSQL-only; the rest of the stack (tests) runs
    # on SQLite, where this migration is a no-op.
    if op.get_bind().dialect.name != "postgresql":
        return
    # STORED generated column: to_tsvector(<explicit config>, ...) and
    # setweight are immutable, so the expression is legal for a stored
    # generated column. Existing rows are populated by the table rewrite.
    op.execute(
        f"""
        ALTER TABLE tasks
        ADD COLUMN search_vector tsvector
        GENERATED ALWAYS AS ({_TSVECTOR_EXPRESSION}) STORED
        """
    )
    op.execute("CREATE INDEX ix_tasks_search_vector ON tasks USING GIN (search_vector)")


def downgrade() -> None:
    if op.get_bind().dialect.name != "postgresql":
        return
    op.execute("DROP INDEX IF EXISTS ix_tasks_search_vector")
    op.execute("ALTER TABLE tasks DROP COLUMN IF EXISTS search_vector")