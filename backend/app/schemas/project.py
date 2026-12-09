from datetime import date

from pydantic import BaseModel, Field, field_validator

from app.schemas.common import MemberRole, Priority, ProjectStatus


class ProjectCreate(BaseModel):
    name: str = Field(min_length=1, max_length=160)
    description: str | None = None
    priority: Priority | None = None
    start_date: date | None = None
    deadline: date | None = None
    team_id: int | None = None


class ProjectUpdate(BaseModel):
    name: str | None = Field(default=None, min_length=1, max_length=160)
    description: str | None = None
    priority: Priority | None = None
    start_date: date | None = None
    deadline: date | None = None
    team_id: int | None = None
    status: ProjectStatus | None = None

    @field_validator("name", "priority", "status")
    @classmethod
    def _reject_explicit_null(cls, value):
        # NOT NULL columns: an explicit null must surface as a clean 422, not
        # as an IntegrityError 409. Omitted keys never reach this validator
        # (pydantic skips defaults), so partial updates keep working.
        if value is None:
            raise ValueError("must not be null")
        return value


class ArchiveRequest(BaseModel):
    archived: bool


class MemberAddRequest(BaseModel):
    email: str
    role: MemberRole = "member"


class MemberRoleRequest(BaseModel):
    role: MemberRole