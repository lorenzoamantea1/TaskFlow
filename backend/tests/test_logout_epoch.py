"""Logout always kills access tokens (Batch 6 fix).

The old implementation returned early when the provided refresh token was
invalid/expired — BEFORE bumping token_epoch — so access tokens minted before
the logout kept working for up to the 30-minute access TTL. The caller is
already authenticated, so the epoch must bump unconditionally.
"""
from __future__ import annotations

from conftest import register_user


async def test_logout_with_garbage_refresh_token_still_kills_access_token(client):
    alice = await register_user(client, "le-garbage@example.test")
    ok = await client.get("/api/projects", headers=alice["headers"])
    assert ok.status_code == 200

    out = await client.post(
        "/api/auth/logout",
        json={"refresh_token": "not-a-jwt-at-all"},
        headers=alice["headers"],
    )
    assert out.status_code == 200, out.text
    assert out.json() == {"ok": True}

    # The pre-logout access token is dead even though the refresh token was
    # garbage (epoch bumped unconditionally).
    dead = await client.get("/api/projects", headers=alice["headers"])
    assert dead.status_code == 401


async def test_logout_with_stale_revoked_refresh_token_still_kills_access(client):
    """A well-formed but STALE refresh token (already revoked by an earlier
    logout) must still bump the epoch — logout is idempotent and always
    terminates the current session."""
    alice = await register_user(client, "le-stale@example.test")
    stale_refresh = alice["refresh_token"]

    first = await client.post(
        "/api/auth/logout",
        json={"refresh_token": stale_refresh},
        headers=alice["headers"],
    )
    assert first.status_code == 200  # epoch 0 -> 1; alice's access token dead

    again = await client.post(
        "/api/auth/login",
        json={"email": "le-stale@example.test", "password": "sup3rsecret"},
    )
    assert again.status_code == 200
    second_headers = {"Authorization": f"Bearer {again.json()['access_token']}"}
    second = await client.post(
        "/api/auth/logout",
        json={"refresh_token": again.json()["refresh_token"]},
        headers=second_headers,
    )
    assert second.status_code == 200  # epoch 1 -> 2; second session dead

    # Third session: still valid, but we log out presenting the STALE (long
    # revoked) first token — the epoch must still bump.
    third = await client.post(
        "/api/auth/login",
        json={"email": "le-stale@example.test", "password": "sup3rsecret"},
    )
    assert third.status_code == 200
    third_headers = {"Authorization": f"Bearer {third.json()['access_token']}"}

    stale = await client.post(
        "/api/auth/logout", json={"refresh_token": stale_refresh}, headers=third_headers
    )
    assert stale.status_code == 200, stale.text
    assert stale.json() == {"ok": True}

    # The third session's access token is dead too (epoch 2 -> 3).
    dead = await client.get("/api/projects", headers=third_headers)
    assert dead.status_code == 401
    # And the bump revoked every refresh token, including the third one.
    refreshed = await client.post(
        "/api/auth/refresh", json={"refresh_token": third.json()["refresh_token"]}
    )
    assert refreshed.status_code == 401


async def test_logout_with_garbage_token_invalidates_refresh_tokens_too(client):
    """The epoch bump also revokes outstanding REFRESH tokens: the original
    refresh token cannot be exchanged afterwards."""
    alice = await register_user(client, "le-refresh@example.test")
    out = await client.post(
        "/api/auth/logout",
        json={"refresh_token": "garbage"},
        headers=alice["headers"],
    )
    assert out.status_code == 200

    refreshed = await client.post(
        "/api/auth/refresh", json={"refresh_token": alice["refresh_token"]}
    )
    assert refreshed.status_code == 401


async def test_logout_with_valid_token_unchanged(client):
    """Regression: the well-formed own-token path still revokes the refresh
    token and bumps the epoch (IMPROVEMENT_PLAN 2.1/2.2)."""
    alice = await register_user(client, "le-valid@example.test")
    out = await client.post(
        "/api/auth/logout",
        json={"refresh_token": alice["refresh_token"]},
        headers=alice["headers"],
    )
    assert out.status_code == 200
    assert out.json() == {"ok": True}

    dead = await client.get("/api/projects", headers=alice["headers"])
    assert dead.status_code == 401
    refreshed = await client.post(
        "/api/auth/refresh", json={"refresh_token": alice["refresh_token"]}
    )
    assert refreshed.status_code == 401

    # A fresh login still works.
    again = await client.post(
        "/api/auth/login",
        json={"email": "le-valid@example.test", "password": "sup3rsecret"},
    )
    assert again.status_code == 200


async def test_logout_requires_authentication(client):
    out = await client.post("/api/auth/logout", json={"refresh_token": "garbage"})
    assert out.status_code == 401
