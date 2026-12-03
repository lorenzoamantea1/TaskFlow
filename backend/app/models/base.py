from datetime import datetime, timezone

from sqlalchemy import DateTime
from sqlalchemy.orm import DeclarativeBase, declared_attr, mapped_column


def utcnow() -> datetime:
    """Naive UTC now — stored consistently on SQLite and Postgres."""
    return datetime.now(timezone.utc).replace(tzinfo=None)


class Base(DeclarativeBase):
    pass


class TimestampMixin:
    @declared_attr
    def created_at(cls):  # noqa: N805
        return mapped_column(DateTime, nullable=False, default=utcnow)

    @declared_attr
    def updated_at(cls):  # noqa: N805
        return mapped_column(DateTime, nullable=False, default=utcnow, onupdate=utcnow)
