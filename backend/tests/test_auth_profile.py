"""PATCH /api/auth/me (Batch 6): profile update.

Username follows the registration rules (shared schema; lowercased like
register) with a 409 on collision with another account; avatar_url accepts
null to clear and is capped at 500 chars; at least one field is required.
"""
from __future__ import annotations

from conftest import register_user


async def test_username_change_ok(client):
    user = await register_user(client, "pp-alice@example.test", username="ppalice")
    resp = await client.patch(
        "/api/auth/me", json={"username": "NewName"}, headers=user["headers"]
    )
    assert resp.status_code == 200, resp.text
    out = resp.json()
    # Same normalization as registration: trimmed + lowercased.
    assert out["username"] == "newname"
    assert out["email"] == "pp-alice@example.test"  # everything else untouched
    assert out["id"] == user["user"]["id"]

    me = await client.get("/api/auth/me", headers=user["headers"])
    assert me.json()["username"] == "newname"

    # Login with the new username's account still works (email unchanged).
    login = await client.post(
        "/api/auth/login", json={"email": "pp-alice@example.test", "password": "sup3rsecret"}
    )
    assert login.status_code == 200


async def test_username_clash_returns_409(client):
    await register_user(client, "pp-taken@example.test", username="pptaken")
    other = await register_user(client, "pp-other@example.test", username="ppother")
    resp = await client.patch(
        "/api/auth/me", json={"username": "pptaken"}, headers=other["headers"]
    )
    assert resp.status_code == 409, resp.text
    assert "username" in resp.json()["detail"].lower()

    # Case-insensitive collision is still a collision (usernames are stored
    # lowercased).
    resp = await client.patch(
        "/api/auth/me", json={"username": "PPTAKEN"}, headers=other["headers"]
    )
    assert resp.status_code == 409

    # Re-applying your OWN username (any case) is a no-op success, not a clash.
    resp = await client.patch(
        "/api/auth/me", json={"username": "PPOther"}, headers=other["headers"]
    )
    assert resp.status_code == 200
    assert resp.json()["username"] == "ppother"


async def test_username_validation_matches_registration(client):
    user = await register_user(client, "pp-val@example.test")
    for bad in ("ab", "x" * 61, "has space", "bad!char", ""):
        resp = await client.patch(
            "/api/auth/me", json={"username": bad}, headers=user["headers"]
        )
        assert resp.status_code == 422, bad
    # Boundary length accepted.
    resp = await client.patch(
        "/api/auth/me", json={"username": "x" * 60}, headers=user["headers"]
    )
    assert resp.status_code == 200


async def test_avatar_set_and_clear(client):
    user = await register_user(client, "pp-av@example.test")
    resp = await client.patch(
        "/api/auth/me",
        json={"avatar_url": "https://cdn.example.test/a.png"},
        headers=user["headers"],
    )
    assert resp.status_code == 200, resp.text
    assert resp.json()["avatar_url"] == "https://cdn.example.test/a.png"

    # Explicit null clears it.
    resp = await client.patch("/api/auth/me", json={"avatar_url": None},
                              headers=user["headers"])
    assert resp.status_code == 200
    assert resp.json()["avatar_url"] is None

    me = await client.get("/api/auth/me", headers=user["headers"])
    assert me.json()["avatar_url"] is None


async def test_avatar_too_long_returns_422(client):
    user = await register_user(client, "pp-long@example.test")
    resp = await client.patch(
        "/api/auth/me", json={"avatar_url": "x" * 501}, headers=user["headers"]
    )
    assert resp.status_code == 422
    # 500 chars is the cap and still accepted.
    resp = await client.patch(
        "/api/auth/me", json={"avatar_url": "x" * 500}, headers=user["headers"]
    )
    assert resp.status_code == 200


async def test_at_least_one_field_required(client):
    user = await register_user(client, "pp-none@example.test")
    for body in ({}, {"username": None}):
        resp = await client.patch("/api/auth/me", json=body, headers=user["headers"])
        assert resp.status_code == 422, body
    # username + avatar together work in one call.
    resp = await client.patch(
        "/api/auth/me",
        json={"username": "ppcombo", "avatar_url": None},
        headers=user["headers"],
    )
    assert resp.status_code == 200
    assert resp.json()["username"] == "ppcombo"


async def test_profile_update_requires_authentication(client):
    resp = await client.patch("/api/auth/me", json={"username": "sneaky"})
    assert resp.status_code == 401
