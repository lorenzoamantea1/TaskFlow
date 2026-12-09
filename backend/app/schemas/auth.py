import re
from typing import Annotated

from pydantic import AfterValidator, BaseModel, Field

# email-validator (backing pydantic EmailStr) rejects reserved TLDs such as
# ".test"; application emails only need sane syntax, so we use our own rule.
_EMAIL_RE = re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]{2,}$")

# bcrypt only considers the first 72 *bytes* of a password and raises
# ValueError beyond that (bcrypt 5.x). Reject over-long passwords at the
# request boundary with a clean 422 instead of letting it surface as a 500.
_BCRYPT_MAX_BYTES = 72


def _validate_email(value: str) -> str:
    if not _EMAIL_RE.match(value):
        raise ValueError("invalid email address")
    return value.lower()


Email = Annotated[str, AfterValidator(_validate_email)]


def _validate_password_bytes(value: str) -> str:
    if len(value.encode("utf-8")) > _BCRYPT_MAX_BYTES:
        raise ValueError(
            f"password must be at most {_BCRYPT_MAX_BYTES} bytes "
            "(72 bytes with multi-byte characters)"
        )
    return value


Password = Annotated[str, Field(min_length=8, max_length=128), AfterValidator(_validate_password_bytes)]


class RegisterRequest(BaseModel):
    email: Email
    username: str = Field(min_length=3, max_length=60, pattern=r"^[a-zA-Z0-9_.-]+$")
    password: Password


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
    password: Password
