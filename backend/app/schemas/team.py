from pydantic import BaseModel, Field, model_validator

from app.schemas.common import MemberRole


class TeamMemberInvite(BaseModel):
    email: str
    role: MemberRole = "member"


class TeamCreate(BaseModel):
    name: str = Field(min_length=1, max_length=120)
    description: str | None = None
    members: list[TeamMemberInvite] | None = None


class TeamUpdate(BaseModel):
    """PUT /api/teams/{id} body — at least one field must be present.

    Partial-update semantics (same convention as ProfileUpdate): only the
    fields present in the body are applied; an empty body is a 422.
    ``description`` accepts null to clear the stored value.
    """

    name: str | None = Field(default=None, min_length=1, max_length=120)
    description: str | None = None

    @model_validator(mode="after")
    def _require_a_field(self) -> "TeamUpdate":
        if not self.model_fields_set:
            raise ValueError("provide at least one of 'name' or 'description'")
        return self


class TeamMemberAddRequest(BaseModel):
    email: str
    role: MemberRole = "member"


class TeamMemberRoleRequest(BaseModel):
    role: MemberRole
