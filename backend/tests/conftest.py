"""Shared pytest fixtures: in-memory SQLite schema + ASGI client + auth helpers.

Environment is configured BEFORE any app import so `app.core.config.settings`
picks up test values (it is cached at first import).
"""
from __future__ import annotations

import os

os.environ["DATABASE_URL"] = "sqlite+aiosqlite://"
os.environ["SECRET_KEY"] = "test-secret-key-0123456789abcdef"
os.environ["DEBUG"] = "true"
os.environ["MEDIA_DIR"] = "/tmp/taskflow-test-media"
os.environ["REDIS_URL"] = ""  # force in-memory fallback (pools leak across pytest loops)
os.environ["SMTP_HOST"] = ""  # hermetic console mail: a dev .env relay would
# otherwise really send (and slow) every register/reset during the suite
os.environ["RATE_LIMIT_AUTH_PER_MIN"] = "1000000"
os.environ["RATE_LIMIT_WRITE_PER_MIN"] = "1000000"
os.environ["RATE_LIMIT_READ_PER_MIN"] = "1000000"

import pytest  # noqa: E402
from httpx import ASGITransport, AsyncClient  # noqa: E402
from sqlalchemy.ext.asyncio import async_sessionmaker, create_async_engine  # noqa: E402
from sqlalchemy.pool import StaticPool  # noqa: E402

from app.core.database import commit_and_outbox, get_db  # noqa: E402
from app.main import app  # noqa: E402
from app.models import Base  # noqa: E402


@pytest.fixture()
async def engine():
    eng = create_async_engine(
        "sqlite+aiosqlite://",
        poolclass=StaticPool,
        connect_args={"check_same_thread": False},
    )
    async with eng.begin() as conn:
        await conn.run_sync(Base.metadata.create_all)
    yield eng
    await eng.dispose()


@pytest.fixture()
async def client(engine):
    session_factory = async_sessionmaker(engine, expire_on_commit=False)

    async def override_get_db():
        async with session_factory() as session:
            session.info.setdefault("outbox", [])
            try:
                yield session
                await commit_and_outbox(session)
            except Exception:
                await session.rollback()
                raise

    app.dependency_overrides[get_db] = override_get_db
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as http:
        yield http
    app.dependency_overrides.clear()


async def register_user(client: AsyncClient, email: str, password: str = "sup3rsecret",
                        username: str | None = None) -> dict:
    """Register a user and return {user, access_token, refresh_token, headers}."""
    resp = await client.post(
        "/api/auth/register",
        json={"email": email, "username": username or email.split("@")[0], "password": password},
    )
    assert resp.status_code == 201, resp.text
    data = resp.json()
    data["headers"] = {"Authorization": f"Bearer {data['access_token']}"}
    return data


async def make_project(client: AsyncClient, headers: dict, name: str = "Alpha", **fields) -> dict:
    resp = await client.post("/api/projects", json={"name": name, **fields}, headers=headers)
    assert resp.status_code == 201, resp.text
    return resp.json()


async def add_member(client: AsyncClient, headers: dict, project_id: int, email: str,
                     role: str = "member") -> dict:
    resp = await client.post(
        f"/api/projects/{project_id}/members", json={"email": email, "role": role}, headers=headers
    )
    assert resp.status_code == 201, resp.text
    return resp.json()


async def make_task(client: AsyncClient, headers: dict, project_id: int,
                    **fields) -> dict:
    resp = await client.post("/api/tasks", json={"project_id": project_id, **fields},
                             headers=headers)
    assert resp.status_code == 201, resp.text
    return resp.json()
