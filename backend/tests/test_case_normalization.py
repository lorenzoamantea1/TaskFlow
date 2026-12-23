"""Case-insensitive lookups via lowercased storage (IMPROVEMENT_PLAN 4.1).

Usernames and emails are stored lowercased and queried with direct column
equality (index-serving), instead of ``lower(col) = $1``. These tests pin
the user-visible behavior that must survive the change:

- registration stores the lowercased username (and lowercased email);
- conflict checks stay unified and case-insensitive ("Bob" vs "bob" is a 409);
- login and forgot-password keep working with mixed-case email input;
- @mention resolution stays case-insensitive against project members.
"""
from __future__ import annotations

from conftest import add_member, make_project, make_task, register_user


async def test_register_stores_username_lowercase(client):
    data = await register_user(client, "mix@example.test", username="MiXeDcAsE")
    assert data["user"]["username"] == "mixedcase"
    me = await client.get("/api/auth/me", headers=data["headers"])
    assert me.status_code == 200
    assert me.json()["username"] == "mixedcase"


async def test_username_conflict_is_case_insensitive(client):
    # Existing lowercase user; a case-variant registration returns the same
    # account (pentest #365 — register carries no existence oracle, and no
    # duplicate row either way).
    first = await register_user(client, "conflict-a@example.test", username="sam")
    resp = await client.post(
        "/api/auth/register",
        json={"email": "conflict-b@example.test", "username": "Sam", "password": "sup3rsecret"},
    )
    assert resp.status_code == 201
    assert resp.json()["user"]["id"] == first["user"]["id"]
    # And the reverse direction: mixed-case stored first, lowercase second.
    existing = await register_user(client, "conflict-c@example.test", username="Jeni")
    resp = await client.post(
        "/api/auth/register",
        json={"email": "conflict-d@example.test", "username": "jeni", "password": "sup3rsecret"},
    )
    # Case-insensitive collision: the existing account comes back (pentest
    # #365 — register carries no existence oracle any more).
    assert resp.status_code == 201
    assert resp.json()["user"]["id"] == existing["user"]["id"]


async def test_email_conflict_is_case_insensitive(client):
    # Emails are lowercased by the schema validator; the direct-equality
    # repo lookup must still match the stored lowercase row.
    existing = await register_user(client, "CaseUser@Example.Test", username="caseuser1")
    resp = await client.post(
        "/api/auth/register",
        json={"email": "caseuser@example.test", "username": "caseuser2", "password": "sup3rsecret"},
    )
    assert resp.status_code == 201
    assert resp.json()["user"]["id"] == existing["user"]["id"]


async def test_login_and_forgot_password_work_with_mixed_case_email(client):
    await register_user(client, "LoginMix@Example.Test", password="sup3rsecret")
    # The Email schema validator lowercases input; login must succeed against
    # the directly-queried (lowercase-stored) email column.
    resp = await client.post(
        "/api/auth/login", json={"email": "loginmix@example.test", "password": "sup3rsecret"}
    )
    assert resp.status_code == 200, resp.text
    resp = await client.post(
        "/api/auth/forgot-password", json={"email": "LOGINMIX@example.test"}
    )
    assert resp.status_code == 200, resp.text
    assert resp.json().get("debug_token"), "DEBUG mode must expose debug_token"


async def test_mention_resolution_with_mixed_case_username_and_mention(client):
    """A member registered (stored) lowercase still resolves a mention typed
    in any case — the mention query is now direct equality on the column."""
    owner = await register_user(client, "mc-owner@example.test", username="mcowner")
    alice = await register_user(client, "mc-alice@example.test", username="MCAlice")
    assert alice["user"]["username"] == "mcalice"  # stored lowercased
    project = await make_project(client, owner["headers"])
    await add_member(client, owner["headers"], project["id"], "mc-alice@example.test")
    task = await make_task(client, owner["headers"], project["id"], title="Case mention")

    resp = await client.post(
        f"/api/tasks/{task['id']}/comments",
        json={"content": "@MCALICE please review"},
        headers=owner["headers"],
    )
    assert resp.status_code == 201, resp.text

    resp = await client.get("/api/notifications", headers=alice["headers"])
    assert resp.status_code == 200, resp.text
    mentions = [n for n in resp.json()["items"] if n["type"] == "mention"]
    assert len(mentions) == 1
    assert mentions[0]["message"] == "mcowner mentioned you in a comment on 'Case mention'"