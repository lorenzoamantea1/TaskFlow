from datetime import date

from pydantic import BaseModel, Field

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


class TaskStatusRequest(BaseModel):
    status: TaskStatus


class TaskAssignRequest(BaseModel):
    user_id: int | None = None


class TaskMoveRequest(BaseModel):
    status: TaskStatus
    position: float
