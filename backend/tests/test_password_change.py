"""Self-service password change (profile form): possession proof, policy on
the new password, and session semantics around the epoch bump.
"""
from __future__ import annotations

from httpx import AsyncClient

from tests.conftest import register_user


async def test_change_password_requires_current(client: AsyncClient):
    user = await register_user(client, "changer@taskflow.test", password="sup3rsecret")
    resp = await client.post(
        "/api/auth/change-password",
        json={"current_password": "wrongpass", "new_password": "brand-new-secret"},
        headers=user["headers"],
    )
    assert resp.status_code == 403
    assert resp.json()["detail"] == "Current password is incorrect"
    # A wrong current password must not touch the session.
    assert (await client.get("/api/auth/me", headers=user["headers"])).status_code == 200
    # The account is untouched: the old password still works.
    resp = await client.post(
        "/api/auth/login",
        json={"email": "changer@taskflow.test", "password": "sup3rsecret"},
    )
    assert resp.status_code == 200


async def test_change_password_rotates_every_session(client: AsyncClient):
    user = await register_user(client, "changer2@taskflow.test", password="sup3rsecret")
    old_headers = user["headers"]
    old_refresh = user["refresh_token"]

    resp = await client.post(
        "/api/auth/change-password",
        json={"current_password": "sup3rsecret", "new_password": "brand-new-secret"},
        headers=old_headers,
    )
    assert resp.status_code == 200
    pair = resp.json()
    assert pair["access_token"] and pair["refresh_token"]
    # The rotated pair rides the cookie too.
    assert any(c.name == "taskflow_rt" for c in resp.cookies.jar)

    # The pre-change access token is dead (epoch bumped).
    assert (await client.get("/api/auth/me", headers=old_headers)).status_code == 401
    # …and so is the pre-change refresh token.
    resp = await client.post("/api/auth/refresh", json={"refresh_token": old_refresh})
    assert resp.status_code == 401

    # The new pair works; the old password no longer logs in.
    new_headers = {"Authorization": f"Bearer {pair['access_token']}"}
    assert (await client.get("/api/auth/me", headers=new_headers)).status_code == 200
    resp = await client.post(
        "/api/auth/login",
        json={"email": "changer2@taskflow.test", "password": "brand-new-secret"},
    )
    assert resp.status_code == 200
    resp = await client.post(
        "/api/auth/login",
        json={"email": "changer2@taskflow.test", "password": "sup3rsecret"},
    )
    assert resp.status_code == 401


async def test_change_password_policy_on_new(client: AsyncClient):
    user = await register_user(client, "changer3@taskflow.test", password="sup3rsecret")
    for new in ("password", "short", "password123"):
        resp = await client.post(
            "/api/auth/change-password",
            json={"current_password": "sup3rsecret", "new_password": new},
            headers=user["headers"],
        )
        assert resp.status_code == 422, new
    # The failed attempts changed nothing.
    assert (await client.get("/api/auth/me", headers=user["headers"])).status_code == 200


async def test_change_password_needs_auth(client: AsyncClient):
    resp = await client.post(
        "/api/auth/change-password",
        json={"current_password": "sup3rsecret", "new_password": "brand-new-secret"},
    )
    assert resp.status_code == 401