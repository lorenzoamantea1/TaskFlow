from datetime import date

from pydantic import BaseModel, Field

from app.schemas.common import Priority, TaskStatus, reject_explicit_null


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

    # NOT NULL columns: explicit null → clean 422, not an IntegrityError 409.
    _reject_explicit_null = reject_explicit_null("title", "status", "priority")


class TaskStatusRequest(BaseModel):
    status: TaskStatus


class TaskAssignRequest(BaseModel):
    user_id: int | None = None


class TaskMoveRequest(BaseModel):
    status: TaskStatus
    # Reject NaN/Infinity JSON literals: a non-finite position would poison the
    # row (every later read 500s on JSON serialization) and break WS broadcasts.
    position: float = Field(allow_inf_nan=False)
