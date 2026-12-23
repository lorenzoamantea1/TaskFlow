"""Login lockout: bounded password guessing per account (pentest #365)."""
from __future__ import annotations

from datetime import timedelta

from conftest import register_user
from sqlalchemy import select
from sqlalchemy.ext.asyncio import async_sessionmaker

from app.core.config import settings
from app.core.security import utcnow
from app.models import User

PASSWORD = "sup3rsecret"


async def _row(engine, email: str) -> User:
    session_factory = async_sessionmaker(engine, expire_on_commit=False)
    async with session_factory() as session:
        row = (
            await session.execute(select(User).where(User.email == email))
        ).scalar_one()
        return row


async def test_lock_after_max_failures_then_expire(client, engine):
    user = await register_user(client, "lock@testflow.local", username="locktest")
    email = user["user"]["email"]
    for _ in range(settings.LOGIN_MAX_FAILURES):
        resp = await client.post(
            "/api/auth/login", json={"email": email, "password": "wrong-password"}
        )
        assert resp.status_code == 401, resp.text
    # A locked account refuses even the correct password.
    resp = await client.post("/api/auth/login", json={"email": email, "password": PASSWORD})
    assert resp.status_code == 423, resp.text
    assert "locked" in resp.json()["detail"].lower()

    # The lock expires on its own.
    row = await _row(engine, email)
    assert row.locked_until is not None
    async with async_sessionmaker(engine, expire_on_commit=False)() as session:
        live = (await session.execute(select(User).where(User.email == email))).scalar_one()
        live.locked_until = utcnow() - timedelta(minutes=1)
        await session.commit()
    resp = await client.post("/api/auth/login", json={"email": email, "password": PASSWORD})
    assert resp.status_code == 200, resp.text


async def test_success_clears_the_counter(client, engine):
    user = await register_user(client, "lock-reset@testflow.local", username="lockreset")
    email = user["user"]["email"]
    for _ in range(settings.LOGIN_MAX_FAILURES - 1):
        assert (
            await client.post(
                "/api/auth/login", json={"email": email, "password": "wrong-password"}
            )
        ).status_code == 401
    assert (await client.post("/api/auth/login", json={"email": email, "password": PASSWORD})).status_code == 200
    # Counter was reset: a full window of failures locks again.
    for _ in range(settings.LOGIN_MAX_FAILURES):
        assert (
            await client.post(
                "/api/auth/login", json={"email": email, "password": "wrong-password"}
            )
        ).status_code == 401
    assert (
        await client.post("/api/auth/login", json={"email": email, "password": PASSWORD})
    ).status_code == 423