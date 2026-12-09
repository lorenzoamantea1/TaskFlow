"""Search helpers shared by the list/search filters (IMPROVEMENT_PLAN 4.5).

Two matching strategies live here:

* LIKE fallback — substring matching with an explicit escape character.
  Used on SQLite (the test dialect) and as the documented fallback path.
* PostgreSQL full-text search — a generated ``tsvector`` column on
  ``tasks`` (title weighted 'A', description weighted 'B') with a GIN
  index, queried via ``websearch_to_tsquery`` and ranked with ``ts_rank``.
  ``tsvector``/GIN are PostgreSQL-only, so callers gate the FTS path on the
  connection dialect (``task_repo`` compares ``db.bind.dialect.name``).

User input must never be interpreted as a wildcard: without escaping, a query
of `%` (or `_`) would match every row. Patterns are built with an explicit
escape character and passed to SQLAlchemy's `like(..., escape=...)`.
"""

from __future__ import annotations

from sqlalchemy import TextClause, text

LIKE_ESCAPE = "\\"


def like_pattern(query: str) -> str:
    """Wrap `query` in %...% with LIKE metacharacters escaped."""
    escaped = (
        query.replace(LIKE_ESCAPE, LIKE_ESCAPE * 2)
        .replace("%", LIKE_ESCAPE + "%")
        .replace("_", LIKE_ESCAPE + "_")
    )
    return f"%{escaped.lower()}%"


# ---------------------------------------------------------------------------
# PostgreSQL full-text search (migration a7c2e9f41b83)
# ---------------------------------------------------------------------------
# The generated column definition below is mirrored verbatim in
# migrations/versions/a7c2e9f41b83_task_search_vector_fts.py. The column is
# deliberately NOT mapped on the Task model: a Computed(tsvector) column
# breaks SQLite's `create_all` (no to_tsvector function) and SQLAlchemy's
# Computed has no per-dialect variant, while the ORM never reads or writes
# the column — only these raw fragments reference it.

SEARCH_VECTOR_COLUMN = "search_vector"

TSVECTOR_EXPRESSION = (
    "setweight(to_tsvector('english', coalesce(title, '')), 'A') || "
    "setweight(to_tsvector('english', coalesce(description, '')), 'B')"
)

_FTS_PARAM = "fts_q"


def fts_match(query: str) -> TextClause:
    """``search_vector @@ websearch_to_tsquery('english', :fts_q)``.

    ``websearch_to_tsquery`` tolerates arbitrary user input (it falls back
    to plain text for malformed syntax), so no sanitisation is needed here.
    """
    return text(f"{SEARCH_VECTOR_COLUMN} @@ websearch_to_tsquery('english', :{_FTS_PARAM})").bindparams(
        **{_FTS_PARAM: query}
    )


def fts_rank(query: str, direction: str = "DESC") -> TextClause:
    """``ts_rank(search_vector, websearch_to_tsquery('english', :fts_q)) <direction>``.

    Used for relevance ordering; title hits outrank description-only hits
    because the generated column weights the title 'A' and the description 'B'.
    """
    if direction not in ("DESC", "ASC"):
        raise ValueError(f"invalid direction {direction!r}")
    return text(
        f"ts_rank({SEARCH_VECTOR_COLUMN}, websearch_to_tsquery('english', :{_FTS_PARAM})) {direction}"
    ).bindparams(**{_FTS_PARAM: query})