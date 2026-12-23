"""Environment-driven application settings."""
from functools import lru_cache

from pydantic import field_validator
from pydantic_settings import BaseSettings, SettingsConfigDict

# Loopback + any IPv4 host (LAN, the 100.64.0.0/10 CGNAT/Tailscale range,
# public IPs like http://87.9.208.171:3000) + Tailscale *.ts.net MagicDNS
# names, including bare short names like http://archlinux:3000; any port.
# Single-label dotless hosts cannot resolve on the public internet. Bearer
# tokens (no cookies) mean a permissive origin list carries no CSRF risk.
# Used when CORS_ORIGIN_REGEX is left empty.
DEFAULT_CORS_ORIGIN_REGEX = (
    r"^https?://(localhost|127\.0\.0\.1|\[::1\]"
    r"|(?:\d{1,3}\.){3}\d{1,3}"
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
    # Comma-separated IPs/CIDRs of proxies trusted to set X-Forwarded-For /
    # X-Forwarded-Proto (IMPROVEMENT_PLAN 2.6). Consumed by
    # backend/entrypoint.sh as uvicorn's --forwarded-allow-ips; when empty
    # the entrypoint passes no flag and uvicorn keeps its safe default of
    # trusting loopback peers only. Kept in Settings so deployments can see
    # and validate it via env.
    TRUSTED_PROXY_CIDRS: str = ""
    # Per-user attachment storage quota in bytes (IMPROVEMENT_PLAN 2.7).
    MAX_USER_UPLOAD_BYTES: int = 500 * 1024 * 1024  # 500 MiB
    CORS_ORIGINS: str = "http://localhost:3000"
    # Origins additionally matching this regex are allowed. Empty string →
    # built-in default (loopback + Tailscale: 100.64.0.0/10 and *.ts.net).
    # Set to "^$" to effectively disable extra origins.
    CORS_ORIGIN_REGEX: str = ""

    @field_validator("SECRET_KEY")
    @classmethod
    def _secret_key_strength(cls, value: str) -> str:
        # Fail fast on short keys, the same way compose fails fast on a
        # missing POSTGRES_PASSWORD (IMPROVEMENT_PLAN 2.8).
        if len(value) < 32:
            raise ValueError("SECRET_KEY must be at least 32 characters")
        return value

    # Tokens
    ACCESS_TOKEN_EXPIRE_MINUTES: int = 30
    REFRESH_TOKEN_EXPIRE_DAYS: int = 7

    # Seeded platform admin (app.main.lifespan, idempotent): the account that
    # owns /api/admin/* and the /admin dashboard. Override ADMIN_PASSWORD in
    # .env before first boot — the seed only runs while the email is unused.
    ADMIN_EMAIL: str = "admin@taskflow.local"
    ADMIN_USERNAME: str = "admin"
    ADMIN_PASSWORD: str = "taskflow-admin"
    EMAIL_TOKEN_EXPIRE_HOURS: int = 24

    # Rate limits (per minute)
    RATE_LIMIT_AUTH_PER_MIN: int = 10
    RATE_LIMIT_WRITE_PER_MIN: int = 120
    # audit-7 F6: generous per-user (fallback per-IP) cap on GET /api/* —
    # stops runaway clients and cheap read amplification (FTS `q`, unbounded
    # board reads) without touching normal interactive use.
    RATE_LIMIT_READ_PER_MIN: int = 600
    # Login lockout (pentest #365): consecutive failures before the account
    # refuses even a correct password, and the lock window in minutes.
    LOGIN_MAX_FAILURES: int = 5
    LOGIN_LOCK_MINUTES: int = 15

    # Public origin of the frontend app. Emails (verification / password
    # reset) build their links from this — the default only fits local runs,
    # set it to the real origin on public hosts.
    APP_URL: str = "http://localhost:3000"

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
