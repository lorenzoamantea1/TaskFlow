"""Environment-driven application settings."""
from functools import lru_cache

from pydantic_settings import BaseSettings, SettingsConfigDict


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


@lru_cache
def get_settings() -> Settings:
    return Settings()


settings = get_settings()
