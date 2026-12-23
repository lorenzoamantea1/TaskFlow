"""Session-lifecycle hardening (IMPROVEMENT_PLAN batch 2: 2.1, 2.2, 2.8).

Covers: atomic single-use refresh rotation (double-spend), access-token
revocation on logout / password reset, logout ownership check, unified
registration conflict message and the SECRET_KEY strength guard.
"""
import asyncio

import pytest
from conftest import register_user
from pydantic import ValidationError


async def test_concurrent_refresh_double_spend_is_rejected(client):
    """Two replays of the same refresh token: exactly one may win (2.1)."""
    alice = await register_user(client, "spend@example.test")
    body = {"refresh_token": alice["refresh_token"]}

    first, second = await asyncio.gather(
        client.post("/api/auth/refresh", json=body),
        client.post("/api/auth/refresh", json=body),
    )
    assert sorted([first.status_code, second.status_code]) == [200, 401]


async def test_logout_revokes_outstanding_access_tokens(client):
    alice = await register_user(client, "bye@example.test")
    ok = await client.get("/api/projects", headers=alice["headers"])
    assert ok.status_code == 200

    out = await client.post(
        "/api/auth/logout",
        json={"refresh_token": alice["refresh_token"]},
        headers=alice["headers"],
    )
    assert out.status_code == 200, out.text

    # The access token minted before logout is dead (epoch bump, 2.2).
    dead = await client.get("/api/projects", headers=alice["headers"])
    assert dead.status_code == 401

    # A fresh login still works.
    again = await client.post(
        "/api/auth/login",
        json={"email": "bye@example.test", "password": "sup3rsecret"},
    )
    assert again.status_code == 200


async def test_password_reset_revokes_outstanding_access_tokens(client):
    alice = await register_user(client, "resetme@example.test")
    forgot = await client.post(
        "/api/auth/forgot-password", json={"email": "resetme@example.test"}
    )
    assert forgot.status_code == 200
    token = forgot.json()["debug_token"]
    reset = await client.post(
        "/api/auth/reset-password", json={"token": token, "password": "brandnewpass"}
    )
    assert reset.status_code == 200

    dead = await client.get("/api/projects", headers=alice["headers"])
    assert dead.status_code == 401


async def test_logout_with_foreign_refresh_token_is_rejected(client):
    alice = await register_user(client, "owner2@example.test")
    bob = await register_user(client, "thief2@example.test")

    out = await client.post(
        "/api/auth/logout",
        json={"refresh_token": bob["refresh_token"]},
        headers=alice["headers"],
    )
    assert out.status_code == 403, out.text

    # Bob's session is untouched.
    alive = await client.get("/api/projects", headers=bob["headers"])
    assert alive.status_code == 200


async def test_register_conflict_message_does_not_disclose_the_field(client):
    await register_user(client, "dupe@example.test", username="dupeuser")

    by_email = await client.post(
        "/api/auth/register",
        json={"email": "dupe@example.test", "username": "othername", "password": "sup3rsecret"},
    )
    by_username = await client.post(
        "/api/auth/register",
        json={"email": "fresh2@example.test", "username": "dupeuser", "password": "sup3rsecret"},
    )
    assert by_email.status_code == 201
    assert by_username.status_code == 201
    # One unified outcome: an anonymous caller cannot tell which field
    # collided, nor even that a collision happened (pentest #365).
    assert by_email.json()["user"]["id"] == by_username.json()["user"]["id"]


def test_short_secret_key_fails_fast():
    from app.core.config import Settings

    with pytest.raises(ValidationError):
        Settings(DATABASE_URL="sqlite+aiosqlite://", SECRET_KEY="short")

    ok = Settings(
        DATABASE_URL="sqlite+aiosqlite://", SECRET_KEY="x" * 32
    )
    assert ok.SECRET_KEY == "x" * 32