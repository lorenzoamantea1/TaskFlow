"""Query-parameter helpers shared by the list endpoints.

The task status/priority filters and the notification type filter each
hand-rolled the same "comma-separated enum, 422 on unknown" parsing; one
helper keeps the validation and its error shape in a single place.
"""
from __future__ import annotations

from collections.abc import Collection

from fastapi import HTTPException


def parse_csv_enum(
    raw: str | None, allowed: Collection[str], field: str
) -> list[str] | None:
    """Parse an optional comma-separated enum filter query param.

    Returns None when the param is absent or empty (no filtering). Unknown
    values are client errors → 422 listing them. Returned values are
    deduplicated and sorted so filters are order-insensitive.
    """
    if raw is None:
        return None
    values = [v.strip() for v in raw.split(",") if v.strip()]
    if not values:
        return None
    bad = sorted({v for v in values if v not in allowed})
    if bad:
        raise HTTPException(status_code=422, detail=f"invalid {field} values: {bad}")
    return sorted(set(values))
