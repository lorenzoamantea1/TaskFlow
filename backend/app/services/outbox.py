"""Per-request WebSocket event outbox: services enqueue events, the session
dependency dispatches them after a successful commit."""
from __future__ import annotations

from typing import Any

from sqlalchemy.ext.asyncio import AsyncSession

from app.core.security import utcnow
from app.schemas.common import iso_utc


def enqueue(db: AsyncSession, event: dict[str, Any]) -> None:
    event.setdefault("timestamp", iso_utc(utcnow()))
    db.info.setdefault("outbox", []).append(event)
