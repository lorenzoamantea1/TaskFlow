import re
from typing import Annotated

from pydantic import AfterValidator, BaseModel, Field

# email-validator (backing pydantic EmailStr) rejects reserved TLDs such as
# ".test"; application emails only need sane syntax, so we use our own rule.
_EMAIL_RE = re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]{2,}$")


def _validate_email(value: str) -> str:
    if not _EMAIL_RE.match(value):
        raise ValueError("invalid email address")
    return value.lower()


Email = Annotated[str, AfterValidator(_validate_email)]


class RegisterRequest(BaseModel):
    email: Email
    username: str = Field(min_length=3, max_length=60, pattern=r"^[a-zA-Z0-9_.-]+$")
    password: str = Field(min_length=8, max_length=128)


class LoginRequest(BaseModel):
    email: Email
    password: str


class RefreshRequest(BaseModel):
    refresh_token: str


class LogoutRequest(BaseModel):
    refresh_token: str


class ForgotPasswordRequest(BaseModel):
    email: Email


class ResetPasswordRequest(BaseModel):
    token: str
    password: str = Field(min_length=8, max_length=128)
