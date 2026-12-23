"""Platform-administration surface: the gate, the seeded account, the
directory and the two row controls.

The admin flag is orthogonal to team/project roles, so these tests never
assert project behaviour — only who reaches /api/admin/* and what the
controls do to the user row.
"""
from __future__ import annotations

import pytest
from httpx import AsyncClient
from sqlalchemy import text
from sqlalchemy.ext.asyncio import async_sessionmaker

from app.core.config import settings
from app.services import admin_service
from tests.conftest import make_project, make_task, register_user


async def _set_flag(engine, user_id: int, is_admin: bool) -> None:
    async with engine.begin() as conn:
        await conn.execute(
            text("UPDATE users SET is_admin = :flag WHERE id = :id"),
            {"flag": int(is_admin), "id": user_id},
        )


@pytest.fixture()
async def admin_headers(client: AsyncClient, engine) -> dict:
    """A registered user promoted to admin behind the API's back."""
    data = await register_user(client, "boss@taskflow.test")
    await _set_flag(engine, data["user"]["id"], True)
    return data["headers"]


async def test_admin_surface_is_gated(client: AsyncClient):
    data = await register_user(client, "plain@taskflow.test")
    for method, path in [
        ("get", "/api/admin/overview"),
        ("get", "/api/admin/users"),
        ("patch", "/api/admin/users/1"),
        ("post", "/api/admin/users/1/unlock"),
    ]:
        resp = await client.request(
            method, path, headers=data["headers"], json={"is_admin": True}
        )
        assert resp.status_code == 403, path
        assert resp.json()["detail"] == "Admin access required"
    # Anonymous is the same gate (401 from the bearer dependency).
    assert (await client.get("/api/admin/overview")).status_code == 401


async def test_overview_counts_and_signups(client: AsyncClient, admin_headers: dict):
    await register_user(client, "one@taskflow.test")
    await register_user(client, "two@taskflow.test")
    resp = await client.get("/api/admin/overview", headers=admin_headers)
    assert resp.status_code == 200
    body = resp.json()
    # two registrations plus the fixture's boss account.
    assert body["counts"]["users"] == 3
    assert body["counts"]["projects"] == 0
    assert body["locked_accounts"] == 0
    assert body["unverified_accounts"] == 3
    assert len(body["signups"]) == 14
    assert all(entry["count"] for entry in body["signups"][-1:])


async def test_user_directory_search_sort_and_pagination(client: AsyncClient, admin_headers: dict):
    await register_user(client, "anna@taskflow.test", username="anna")
    await register_user(client, "bob@taskflow.test", username="bob")
    resp = await client.get("/api/admin/users?q=ann", headers=admin_headers)
    assert resp.status_code == 200
    body = resp.json()
    assert body["total"] == 1
    assert [item["username"] for item in body["items"]] == ["anna"]
    assert body["items"][0]["is_admin"] is False

    # Sort whitelist: an unknown column falls back, never errors.
    resp = await client.get("/api/admin/users?sort=bogus&order=desc", headers=admin_headers)
    assert resp.status_code == 200
    # Pagination envelope matches every other list surface.
    resp = await client.get("/api/admin/users?page=2&page_size=2", headers=admin_headers)
    body = resp.json()
    assert body["page"] == 2 and body["page_size"] == 2
    assert body["total"] == 3


async def test_admin_flag_controls_and_self_demote_guard(
    client: AsyncClient, admin_headers: dict, engine
):
    boss_id = (await client.get("/api/auth/me", headers=admin_headers)).json()["id"]
    other = await register_user(client, "recruit@taskflow.test")
    other_id = other["user"]["id"]

    resp = await client.patch(
        f"/api/admin/users/{other_id}", json={"is_admin": True}, headers=admin_headers
    )
    assert resp.status_code == 200
    assert resp.json()["is_admin"] is True

    # Demoting the only admin would leave the platform without one.
    resp = await client.patch(
        f"/api/admin/users/{boss_id}", json={"is_admin": False}, headers=admin_headers
    )
    assert resp.status_code == 422
    assert resp.json()["detail"] == "You cannot remove your own admin access"

    # Unknown user is a plain 404, no existence leak elsewhere.
    resp = await client.patch("/api/admin/users/9999", json={"is_admin": True}, headers=admin_headers)
    assert resp.status_code == 404

    # The promoted account now passes the gate; demoting it closes the door.
    resp = await client.get("/api/admin/overview", headers=other["headers"])
    assert resp.status_code == 200
    resp = await client.patch(
        f"/api/admin/users/{other_id}", json={"is_admin": False}, headers=admin_headers
    )
    assert resp.status_code == 200
    assert resp.json()["is_admin"] is False
    assert (await client.get("/api/admin/overview", headers=other["headers"])).status_code == 403


async def test_unlock_releases_login_lockout(client: AsyncClient, admin_headers: dict, engine):
    locked = await register_user(client, "locked@taskflow.test")
    async with engine.begin() as conn:
        await conn.execute(
            text(
                "UPDATE users SET failed_logins = 5, locked_until = '2999-01-01 00:00:00' "
                "WHERE id = :id"
            ),
            {"id": locked["user"]["id"]},
        )
    resp = await client.get("/api/admin/users?q=locked", headers=admin_headers)
    item = resp.json()["items"][0]
    assert item["failed_logins"] == 5 and item["locked_until"] is not None

    resp = await client.post(f"/api/admin/users/{locked['user']['id']}/unlock", headers=admin_headers)
    assert resp.status_code == 200
    assert resp.json()["failed_logins"] == 0
    assert resp.json()["locked_until"] is None

    resp = await client.post("/api/admin/users/9999/unlock", headers=admin_headers)
    assert resp.status_code == 404


async def test_close_and_reopen_gate_login_and_sessions(
    client: AsyncClient, admin_headers: dict
):
    victim = await register_user(client, "shut@taskflow.test")
    vid = victim["user"]["id"]
    assert (await client.get("/api/auth/me", headers=victim["headers"])).status_code == 200

    resp = await client.post(f"/api/admin/users/{vid}/close", headers=admin_headers)
    assert resp.status_code == 200
    assert resp.json()["closed_at"] is not None

    # The flag kills live sessions without an epoch bump.
    assert (await client.get("/api/auth/me", headers=victim["headers"])).status_code == 401
    resp = await client.post("/api/auth/refresh", json={"refresh_token": victim["refresh_token"]})
    assert resp.status_code == 401
    # …and refuses the next login even with the right password.
    resp = await client.post(
        "/api/auth/login",
        json={"email": victim["user"]["email"], "password": "sup3rsecret"},
    )
    assert resp.status_code == 403
    assert resp.json()["detail"] == "This account is closed"

    # Closing yourself would lock the platform out of its own door.
    me = (await client.get("/api/auth/me", headers=admin_headers)).json()
    resp = await client.post(f"/api/admin/users/{me['id']}/close", headers=admin_headers)
    assert resp.status_code == 422

    # Reopen puts the account back exactly where it was.
    resp = await client.post(f"/api/admin/users/{vid}/reopen", headers=admin_headers)
    assert resp.status_code == 200
    assert resp.json()["closed_at"] is None
    resp = await client.post(
        "/api/auth/login",
        json={"email": victim["user"]["email"], "password": "sup3rsecret"},
    )
    assert resp.status_code == 200


async def test_delete_account_cascades_and_guards_self(
    client: AsyncClient, admin_headers: dict, engine
):
    owner = await register_user(client, "ownr@taskflow.test")
    oid = owner["user"]["id"]
    project = await make_project(client, owner["headers"], "Doomed")
    await make_task(client, owner["headers"], project["id"], title="gone with them")

    resp = await client.delete(f"/api/admin/users/{oid}", headers=admin_headers)
    assert resp.status_code == 200, resp.text
    assert resp.json() == {"ok": True}

    # The account and everything the schema cascades from it are gone.
    resp = await client.get("/api/admin/users?q=ownr", headers=admin_headers)
    assert resp.json()["total"] == 0
    assert (await client.get("/api/projects", headers=owner["headers"])).status_code == 401
    assert (await client.delete(f"/api/admin/users/{oid}", headers=admin_headers)).status_code == 404

    me = (await client.get("/api/auth/me", headers=admin_headers)).json()
    resp = await client.delete(f"/api/admin/users/{me['id']}", headers=admin_headers)
    assert resp.status_code == 422
    assert resp.json()["detail"] == "You cannot delete your own account"


async def test_force_password_reset_kicks_sessions(client: AsyncClient, admin_headers: dict, engine):
    victim = await register_user(client, "kick@taskflow.test")
    vid = victim["user"]["id"]
    resp = await client.post(f"/api/admin/users/{vid}/password-reset", headers=admin_headers)
    assert resp.status_code == 200
    assert resp.json() == {"ok": True}

    # The epoch bump revokes the live access token at once.
    assert (await client.get("/api/auth/me", headers=victim["headers"])).status_code == 401
    # …and a fresh single-use reset token sits in the table.
    async with engine.connect() as conn:
        rows = await conn.execute(
            text("SELECT count(*) FROM tokens WHERE user_id = :id AND type = 'password_reset'"),
            {"id": vid},
        )
        assert rows.scalar() == 1


async def test_resend_verification_is_a_no_op_response(client: AsyncClient, admin_headers: dict):
    victim = await register_user(client, "ver@taskflow.test")
    resp = await client.post(
        f"/api/admin/users/{victim['user']['id']}/resend-verification", headers=admin_headers
    )
    assert resp.status_code == 200
    assert resp.json() == {"ok": True}


async def test_ensure_admin_seeds_once_and_repairs(client: AsyncClient, engine):
    session_factory = async_sessionmaker(engine, expire_on_commit=False)
    async with session_factory() as session:
        first = await admin_service.ensure_admin(session)
        await session.commit()
        assert first.is_admin and first.is_verified
        assert first.email == settings.ADMIN_EMAIL

        second = await admin_service.ensure_admin(session)
        await session.commit()
        assert second.id == first.id

        # Repairs a volume whose admin predates the flag.
        async with engine.begin() as conn:
            await conn.execute(
                text("UPDATE users SET is_admin = 0 WHERE id = :id"), {"id": first.id}
            )
        repaired = await admin_service.ensure_admin(session)
        await session.commit()
        assert repaired.is_admin is True

        rows = await session.execute(text("SELECT count(*) FROM users WHERE email = :e"), {"e": settings.ADMIN_EMAIL})
        assert rows.scalar() == 1


async def test_register_collision_verifies_password(client: AsyncClient):
    # Pentest #411: the collision session is create-or-login, not passwordless.
    first = await register_user(client, "owner@taskflow.test", password="sup3rsecret")
    resp = await client.post(
        "/api/auth/register",
        json={"email": "owner@taskflow.test", "username": "owner2", "password": "wrongpass"},
    )
    assert resp.status_code == 401
    assert resp.json()["detail"] == "Invalid email or password"

    resp = await client.post(
        "/api/auth/register",
        json={"email": "owner@taskflow.test", "username": "owner2", "password": "sup3rsecret"},
    )
    assert resp.status_code == 201
    assert resp.json()["user"]["id"] == first["user"]["id"]