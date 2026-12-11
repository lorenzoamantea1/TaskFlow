from datetime import date

from pydantic import BaseModel, Field

from app.schemas.common import MemberRole, Priority, ProjectStatus, reject_explicit_null


class ProjectCreate(BaseModel):
    name: str = Field(min_length=1, max_length=160)
    # audit-7 F4: descriptions were uncapped (unbounded Text column); 64 KiB
    # matches the comment precedent's spirit while staying roomy for specs.
    description: str | None = Field(default=None, max_length=65536)
    priority: Priority | None = None
    start_date: date | None = None
    deadline: date | None = None
    team_id: int | None = None


class ProjectUpdate(BaseModel):
    name: str | None = Field(default=None, min_length=1, max_length=160)
    # audit-7 F4: descriptions were uncapped (unbounded Text column); 64 KiB
    # matches the comment precedent's spirit while staying roomy for specs.
    description: str | None = Field(default=None, max_length=65536)
    priority: Priority | None = None
    start_date: date | None = None
    deadline: date | None = None
    team_id: int | None = None
    status: ProjectStatus | None = None

    # NOT NULL columns: an explicit null must surface as a clean 422, not an
    # IntegrityError 409. Omitted keys never reach this validator (pydantic
    # skips defaults), so partial updates keep working.
    _reject_explicit_null = reject_explicit_null("name", "priority", "status")


class ArchiveRequest(BaseModel):
    archived: bool


class MemberAddRequest(BaseModel):
    email: str
    role: MemberRole = "member"


class MemberRoleRequest(BaseModel):
    role: MemberRole