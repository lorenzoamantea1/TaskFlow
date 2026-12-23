import re
from typing import Annotated

from pydantic import AfterValidator, BaseModel, Field, model_validator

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


# Pentest #365: min-8 alone accepted "password". A small common-password
# denylist kills the weakest guesses without a composition-rule fight.
_COMMON_PASSWORDS = frozenset(
    {
        "password",
        "password1",
        "password123",
        "password1234",
        "passw0rd",
        "12345678",
        "123456789",
        "1234567890",
        "1234567891",
        "11111111",
        "qwerty123",
        "qwertyuiop",
        "abc12345",
        "iloveyou",
        "letmein123",
        "welcome123",
        "admin1234",
        "monkey123",
        "sunshine1",
        "princess1",
        "changeme1",
        "secret123",
        "hello1234",
        "dragon123",
        "football1",
    }
)


def _validate_password(value: str) -> str:
    if len(value.encode("utf-8")) > _BCRYPT_MAX_BYTES:
        raise ValueError(
            f"password must be at most {_BCRYPT_MAX_BYTES} bytes "
            "(72 bytes with multi-byte characters)"
        )
    if value.strip().lower() in _COMMON_PASSWORDS:
        raise ValueError("password is too common — pick something less guessable")
    return value


Password = Annotated[str, Field(min_length=8, max_length=128), AfterValidator(_validate_password)]

# Username rules are shared by registration and PATCH /api/auth/me so the
# profile update validates identically to register (length + charset).
Username = Annotated[str, Field(min_length=3, max_length=60, pattern=r"^[a-zA-Z0-9_.-]+$")]


class RegisterRequest(BaseModel):
    email: Email
    username: Username
    password: Password


class ChangePasswordRequest(BaseModel):
    """Self-service change from an authenticated session (the profile form).

    `current_password` proves possession of the account; `new_password` goes
    through the same policy as registration. No length cap games: the 401 on
    a wrong current password is the only oracle here, and the caller already
    knows the answer.
    """

    current_password: str
    new_password: Password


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


class ProfileUpdate(BaseModel):
    """PATCH /api/auth/me body — at least one field must be present.

    ``username`` uses the same rules as registration (shared ``Username``
    annotation; the server lowercases it like register does) and an explicit
    null is rejected — a username cannot be cleared. ``avatar_url`` accepts
    null to clear the stored value and is capped at the column's 500 chars
    (longer values would 500 on insert, so they get a clean 422).
    """

    username: Username | None = None
    avatar_url: str | None = Field(default=None, max_length=500)

    @model_validator(mode="after")
    def _require_a_field(self) -> "ProfileUpdate":
        if not self.model_fields_set:
            raise ValueError("provide at least one of 'username' or 'avatar_url'")
        if "username" in self.model_fields_set and self.username is None:
            raise ValueError("username cannot be null")
        return self
