"""Shared schema helpers, enums and pagination envelope."""
from __future__ import annotations

from datetime import date, datetime
from typing import Any, Literal

from pydantic import field_validator

TaskStatus = Literal["backlog", "todo", "in_progress", "in_review", "completed"]
Priority = Literal["low", "medium", "high", "urgent"]
ProjectStatus = Literal["active", "completed", "archived"]
MemberRole = Literal["admin", "member", "viewer"]
NotificationType = Literal[
    "assignment", "deadline", "overdue", "comment", "invitation", "status_change", "mention"
]

TASK_STATUSES: list[str] = ["backlog", "todo", "in_progress", "in_review", "completed"]
PRIORITIES: list[str] = ["low", "medium", "high", "urgent"]
PROJECT_STATUSES: list[str] = ["active", "completed", "archived"]


def iso_utc(dt: datetime | None) -> str | None:
    if dt is None:
        return None
    return dt.isoformat(timespec="seconds") + "Z"


def iso_date(d: date | None) -> str | None:
    return d.isoformat() if d else None


def paginate_params(page: int = 1, page_size: int = 20) -> tuple[int, int]:
    page = max(1, page)
    page_size = min(100, max(1, page_size))
    return page, page_size


def envelope(items: list[Any], total: int, page: int, page_size: int) -> dict[str, Any]:
    return {"items": items, "total": total, "page": page, "page_size": page_size}


def reject_explicit_null(*fields: str):
    """Validator factory for NOT NULL columns on partial-update schemas.

    An explicit ``null`` must surface as a clean 422, not an IntegrityError
    409; omitted keys never reach the validator (pydantic skips defaults).
    Assign the result inside a model class:
    ``_reject_explicit_null = reject_explicit_null("title", "status")``.
    """

    @field_validator(*fields)
    def _reject_explicit_null(cls, value):  # pydantic v2 accepts a plain fn; cls binds as first arg
        if value is None:
            raise ValueError("must not be null")
        return value

    return _reject_explicit_null
