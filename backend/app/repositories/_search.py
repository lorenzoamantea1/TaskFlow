"""LIKE-pattern helpers shared by the search filters.

User input must never be interpreted as a wildcard: without escaping, a query
of `%` (or `_`) would match every row. Patterns are built with an explicit
escape character and passed to SQLAlchemy's `like(..., escape=...)`.
"""

LIKE_ESCAPE = "\\"


def like_pattern(query: str) -> str:
    """Wrap `query` in %...% with LIKE metacharacters escaped."""
    escaped = (
        query.replace(LIKE_ESCAPE, LIKE_ESCAPE * 2)
        .replace("%", LIKE_ESCAPE + "%")
        .replace("_", LIKE_ESCAPE + "_")
    )
    return f"%{escaped.lower()}%"