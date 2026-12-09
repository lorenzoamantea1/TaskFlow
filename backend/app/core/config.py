"""Environment-driven application settings."""
from functools import lru_cache

from pydantic_settings import BaseSettings, SettingsConfigDict

# Loopback + Tailscale (100.64.0.0/10 CGNAT range and *.ts.net MagicDNS
# names, including bare short names like http://archlinux:3000), any port.
# Single-label dotless hosts cannot resolve on the public internet. Used when
# CORS_ORIGIN_REGEX is left empty.
DEFAULT_CORS_ORIGIN_REGEX = (
    r"^https?://(localhost|127\.0\.0\.1|\[::1\]"
    r"|100\.[0-9]{1,3}\.[0-9]{1,3}\.[0-9]{1,3}"
    r"|[A-Za-z0-9._-]+\.ts\.net"
    r"|[A-Za-z][A-Za-z0-9-]*)(:[0-9]{1,5})?$"
)


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=(".env", "../.env"),
        env_file_encoding="utf-8",
        extra="ignore",
    )

    # Core
    DATABASE_URL: str
    SECRET_KEY: str
    DEBUG: bool = False
    REDIS_URL: str | None = None
    MEDIA_DIR: str = "media"
    CORS_ORIGINS: str = "http://localhost:3000"
    # Origins additionally matching this regex are allowed. Empty string →
    # built-in default (loopback + Tailscale: 100.64.0.0/10 and *.ts.net).
    # Set to "^$" to effectively disable extra origins.
    CORS_ORIGIN_REGEX: str = ""

    # Tokens
    ACCESS_TOKEN_EXPIRE_MINUTES: int = 30
    REFRESH_TOKEN_EXPIRE_DAYS: int = 7
    EMAIL_TOKEN_EXPIRE_HOURS: int = 24

    # Rate limits (per minute)
    RATE_LIMIT_AUTH_PER_MIN: int = 10
    RATE_LIMIT_WRITE_PER_MIN: int = 120

    # SMTP (optional; console logging used when unset)
    SMTP_HOST: str | None = None
    SMTP_PORT: int = 587
    SMTP_USER: str | None = None
    SMTP_PASSWORD: str | None = None
    SMTP_FROM: str = "TaskFlow <no-reply@taskflow.local>"
    SMTP_TLS: bool = True

    @property
    def cors_origins_list(self) -> list[str]:
        return [o.strip() for o in self.CORS_ORIGINS.split(",") if o.strip()]

    @property
    def cors_origin_regex(self) -> str:
        return self.CORS_ORIGIN_REGEX or DEFAULT_CORS_ORIGIN_REGEX


@lru_cache
def get_settings() -> Settings:
    # Fields are injected from the environment by pydantic-settings.
    return Settings()  # type: ignore[call-arg]


settings = get_settings()
