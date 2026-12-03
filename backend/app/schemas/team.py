from pydantic import BaseModel, Field

from app.schemas.common import MemberRole


class TeamMemberInvite(BaseModel):
    email: str
    role: MemberRole = "member"


class TeamCreate(BaseModel):
    name: str = Field(min_length=1, max_length=120)
    members: list[TeamMemberInvite] | None = None


class TeamUpdate(BaseModel):
    name: str = Field(min_length=1, max_length=120)


class TeamMemberAddRequest(BaseModel):
    email: str
    role: MemberRole = "member"


class TeamMemberRoleRequest(BaseModel):
    role: MemberRole
