from datetime import date

from pydantic import BaseModel, Field, field_validator

from app.schemas.common import Priority, TaskStatus


class TaskCreate(BaseModel):
    project_id: int
    title: str = Field(min_length=1, max_length=255)
    description: str | None = None
    status: TaskStatus | None = None
    priority: Priority | None = None
    due_date: date | None = None
    assigned_user_id: int | None = None
    tags: list[str] | None = None


class TaskUpdate(BaseModel):
    title: str | None = Field(default=None, min_length=1, max_length=255)
    description: str | None = None
    status: TaskStatus | None = None
    priority: Priority | None = None
    due_date: date | None = None
    assigned_user_id: int | None = None
    tags: list[str] | None = None

    @field_validator("title", "status", "priority")
    @classmethod
    def _reject_explicit_null(cls, value):
        # NOT NULL columns: explicit null → clean 422, not an IntegrityError
        # 409. Omitted keys never reach this validator (defaults are skipped).
        if value is None:
            raise ValueError("must not be null")
        return value


class TaskStatusRequest(BaseModel):
    status: TaskStatus


class TaskAssignRequest(BaseModel):
    user_id: int | None = None


class TaskMoveRequest(BaseModel):
    status: TaskStatus
    # Reject NaN/Infinity JSON literals: a non-finite position would poison the
    # row (every later read 500s on JSON serialization) and break WS broadcasts.
    position: float = Field(allow_inf_nan=False)
