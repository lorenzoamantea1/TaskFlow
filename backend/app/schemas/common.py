"""Shared schema helpers, enums and pagination envelope."""
from __future__ import annotations

from datetime import date, datetime
from typing import Any, Literal

TaskStatus = Literal["backlog", "todo", "in_progress", "in_review", "completed"]
Priority = Literal["low", "medium", "high", "urgent"]
ProjectStatus = Literal["active", "completed", "archived"]
Role = Literal["owner", "admin", "member", "viewer"]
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
