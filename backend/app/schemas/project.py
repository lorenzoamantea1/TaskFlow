from datetime import date

from pydantic import BaseModel, Field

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


class ArchiveRequest(BaseModel):
    archived: bool


class MemberAddRequest(BaseModel):
    email: str
    role: MemberRole = "member"


class MemberRoleRequest(BaseModel):
    role: MemberRole
