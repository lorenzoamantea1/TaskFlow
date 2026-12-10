"""Team descriptions: create with, partial update, clear, RBAC."""
from conftest import register_user


async def _make_team(client, owner_email="td-owner@example.test", **extra):
    owner = await register_user(client, owner_email)
    resp = await client.post(
        "/api/teams", json={"name": "Platform", **extra}, headers=owner["headers"]
    )
    assert resp.status_code == 201, resp.text
    return owner, resp.json()


async def test_create_with_description_roundtrips(client):
    owner, team = await _make_team(client, description="Everything the platform team owns.")
    assert team["description"] == "Everything the platform team owns."

    got = await client.get(f"/api/teams/{team['id']}", headers=owner["headers"])
    assert got.json()["description"] == "Everything the platform team owns."

    lst = await client.get("/api/teams", headers=owner["headers"])
    row = next(t for t in lst.json()["items"] if t["id"] == team["id"])
    assert row["description"] == "Everything the platform team owns."


async def test_create_without_description_defaults_null(client):
    owner, team = await _make_team(client, "td-null@example.test")
    assert team["description"] is None


async def test_update_description_only_keeps_name(client):
    owner, team = await _make_team(client, "td-partial@example.test")
    resp = await client.put(
        f"/api/teams/{team['id']}",
        json={"description": "New blurb"},
        headers=owner["headers"],
    )
    assert resp.status_code == 200, resp.text
    assert resp.json()["name"] == "Platform"  # untouched
    assert resp.json()["description"] == "New blurb"


async def test_name_only_update_keeps_description(client):
    owner, team = await _make_team(
        client, "td-keep@example.test", description="Keep me"
    )
    resp = await client.put(
        f"/api/teams/{team['id']}", json={"name": "Renamed"}, headers=owner["headers"]
    )
    assert resp.status_code == 200, resp.text
    assert resp.json()["name"] == "Renamed"
    assert resp.json()["description"] == "Keep me"


async def test_update_clears_description_with_null(client):
    owner, team = await _make_team(client, "td-clear@example.test", description="bye")
    resp = await client.put(
        f"/api/teams/{team['id']}", json={"description": None}, headers=owner["headers"]
    )
    assert resp.status_code == 200, resp.text
    assert resp.json()["description"] is None


async def test_empty_update_body_is_422(client):
    owner, team = await _make_team(client, "td-empty@example.test")
    resp = await client.put(f"/api/teams/{team['id']}", json={}, headers=owner["headers"])
    assert resp.status_code == 422


async def test_member_cannot_update_description(client):
    owner, team = await _make_team(client, "td-rbac-owner@example.test")
    mate = await register_user(client, "td-rbac-mate@example.test")
    add = await client.post(
        f"/api/teams/{team['id']}/members",
        json={"email": "td-rbac-mate@example.test", "role": "member"},
        headers=owner["headers"],
    )
    assert add.status_code == 201

    resp = await client.put(
        f"/api/teams/{team['id']}",
        json={"description": "hijacked"},
        headers=mate["headers"],
    )
    assert resp.status_code == 403