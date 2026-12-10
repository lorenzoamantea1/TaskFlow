"""Subtask (checklist item) request/response schemas — Batch 6."""
from datetime import datetime

from pydantic import BaseModel, Field, field_serializer, field_validator

from app.schemas.common import iso_utc


class SubtaskCreate(BaseModel):
    title: str = Field(min_length=1, max_length=255)

    @field_validator("title", mode="before")
    @classmethod
    def _strip_title(cls, value: object) -> object:
        # Strip BEFORE the length constraints run, so an all-whitespace title
        # is a clean 422 instead of being stored as whitespace.
        if isinstance(value, str):
            return value.strip()
        return value


class SubtaskUpdate(BaseModel):
    title: str | None = Field(default=None, min_length=1, max_length=255)
    done: bool | None = None

    @field_validator("title", mode="before")
    @classmethod
    def _strip_title(cls, value: object) -> object:
        if isinstance(value, str):
            return value.strip()
        return value

    @field_validator("title", "done")
    @classmethod
    def _reject_explicit_null(cls, value):
        # NOT NULL columns: explicit null → clean 422, not an IntegrityError
        # 409 (same convention as TaskUpdate). Omitted keys never reach this
        # validator (defaults are skipped).
        if value is None:
            raise ValueError("must not be null")
        return value


class SubtaskOut(BaseModel):
    id: int
    task_id: int
    title: str
    done: bool
    position: float
    created_at: datetime

    @field_serializer("created_at")
    def _serialize_created_at(self, value: datetime) -> str:
        # Wire format matches every other *_out builder: ISO-8601 with "Z".
        # created_at is NOT NULL, so iso_utc only returns None for None input.
        return iso_utc(value) or value.isoformat(timespec="seconds") + "Z"