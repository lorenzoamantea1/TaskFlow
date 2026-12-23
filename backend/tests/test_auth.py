"""Auth: register/login/refresh rotation/reset/verify + RBAC-independent guards."""
from conftest import register_user


async def test_register_returns_session_and_unverified_user(client):
    data = await register_user(client, "alice@example.test")
    assert data["user"]["email"] == "alice@example.test"
    assert data["user"]["is_verified"] is False
    assert data["access_token"] and data["refresh_token"]
    me = await client.get("/api/auth/me", headers=data["headers"])
    assert me.status_code == 200
    assert me.json()["id"] == data["user"]["id"]


async def test_duplicate_register_returns_same_body(client):
    # No existence oracle (pentest #365): a duplicate email or username
    # answers with the same 201 body as a fresh register and resends the
    # verification mail, so the response never says the account existed.
    first = await register_user(client, "dup@example.test", username="sam")
    resp = await client.post(
        "/api/auth/register",
        json={"email": "dup@example.test", "username": "other", "password": "sup3rsecret"},
    )
    assert resp.status_code == 201
    body = resp.json()
    assert body["user"]["id"] == first["user"]["id"]
    assert {"user", "access_token", "refresh_token"} <= set(body)
    resp = await client.post(
        "/api/auth/register",
        json={"email": "new@example.test", "username": "sam", "password": "sup3rsecret"},
    )
    assert resp.status_code == 201
    assert resp.json()["user"]["id"] == first["user"]["id"]


async def test_login_rejects_bad_credentials(client):
    await register_user(client, "carol@example.test", password="rightpassword")
    resp = await client.post(
        "/api/auth/login", json={"email": "carol@example.test", "password": "wrongpass1"}
    )
    assert resp.status_code == 401
    resp = await client.post(
        "/api/auth/login", json={"email": "nobody@example.test", "password": "whatever12"}
    )
    assert resp.status_code == 401


async def test_refresh_rotates_and_invalidates_old_token(client):
    data = await register_user(client, "dave@example.test")
    old_refresh = data["refresh_token"]
    resp = await client.post("/api/auth/refresh", json={"refresh_token": old_refresh})
    assert resp.status_code == 200
    new = resp.json()
    assert new["access_token"] and new["refresh_token"] != old_refresh
    # old refresh token must not be reusable
    resp = await client.post("/api/auth/refresh", json={"refresh_token": old_refresh})
    assert resp.status_code == 401


async def test_forgot_and_reset_password_flow(client):
    await register_user(client, "erin@example.test", password="originalpw")
    resp = await client.post("/api/auth/forgot-password", json={"email": "erin@example.test"})
    assert resp.status_code == 200
    token = resp.json().get("debug_token")
    assert token, "DEBUG mode must expose debug_token"
    resp = await client.post(
        "/api/auth/reset-password", json={"token": token, "password": "brandnewpass"}
    )
    assert resp.status_code == 200
    login = await client.post(
        "/api/auth/login", json={"email": "erin@example.test", "password": "brandnewpass"}
    )
    assert login.status_code == 200
    old = await client.post(
        "/api/auth/login", json={"email": "erin@example.test", "password": "originalpw"}
    )
    assert old.status_code == 401


async def test_email_verification_flow(client):
    data = await register_user(client, "frank@example.test")
    token = data.get("debug_verification_token")
    assert token
    resp = await client.get("/api/auth/verify-email", params={"token": token})
    assert resp.status_code == 200
    assert resp.json()["email"] == "frank@example.test"
    # token is single-use
    resp = await client.get("/api/auth/verify-email", params={"token": token})
    assert resp.status_code == 400


async def test_me_requires_authentication(client):
    resp = await client.get("/api/auth/me")
    assert resp.status_code == 401
    resp = await client.get("/api/auth/me", headers={"Authorization": "Bearer garbage"})
    assert resp.status_code == 401


async def test_resend_verification_issues_fresh_usable_token(client):
    data = await register_user(client, "grace@example.test")
    resp = await client.post("/api/auth/resend-verification", headers=data["headers"])
    assert resp.status_code == 200
    body = resp.json()
    # Enumeration-safe shape: always ok, no account state leaked.
    assert body["ok"] is True
    assert set(body) == {"ok", "debug_verification_token"}
    # The fresh token actually completes verification (DEBUG exposes it).
    token = body["debug_verification_token"]
    verified = await client.get("/api/auth/verify-email", params={"token": token})
    assert verified.status_code == 200
    assert verified.json()["email"] == "grace@example.test"


async def test_resend_verification_is_noop_for_verified_user(client):
    data = await register_user(client, "heidi@example.test")
    first = data.get("debug_verification_token")
    assert first
    await client.get("/api/auth/verify-email", params={"token": first})

    resp = await client.post("/api/auth/resend-verification", headers=data["headers"])
    assert resp.status_code == 200
    body = resp.json()
    # Same ok-only shape as the unverified path — verified state is invisible.
    assert body == {"ok": True}


async def test_resend_verification_requires_authentication(client):
    resp = await client.post("/api/auth/resend-verification")
    assert resp.status_code == 401
