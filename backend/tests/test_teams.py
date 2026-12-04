"""Teams: creation with members, membership management, project linkage."""
from conftest import make_project, make_task, register_user


async def test_team_create_with_members(client):
    owner = await register_user(client, "t-owner@example.test")
    await register_user(client, "t-mate@example.test")
    resp = await client.post(
        "/api/teams",
        json={"name": "Platform", "members": [{"email": "t-mate@example.test", "role": "member"}]},
        headers=owner["headers"],
    )
    assert resp.status_code == 201, resp.text
    team = resp.json()
    roles = {m["email"]: m["role"] for m in team["members"]}
    assert roles == {"t-owner@example.test": "owner", "t-mate@example.test": "member"}


async def test_team_membership_management(client):
    owner = await register_user(client, "t2-owner@example.test")
    await register_user(client, "t2-admin@example.test")
    late = await register_user(client, "t2-late@example.test")
    team = (await client.post("/api/teams", json={"name": "Ops"}, headers=owner["headers"])).json()

    add = await client.post(
        f"/api/teams/{team['id']}/members",
        json={"email": "t2-admin@example.test", "role": "admin"},
        headers=owner["headers"],
    )
    assert add.status_code == 201

    patch = await client.patch(
        f"/api/teams/{team['id']}/members/{late['user']['id']}",
        json={"role": "member"},
        headers=owner["headers"],
    )
    assert patch.status_code == 404  # not a member

    add2 = await client.post(
        f"/api/teams/{team['id']}/members",
        json={"email": "t2-late@example.test", "role": "member"},
        headers=owner["headers"],
    )
    assert add2.status_code == 201

    remove = await client.delete(
        f"/api/teams/{team['id']}/members/{late['user']['id']}", headers=owner["headers"]
    )
    assert remove.status_code in (200, 204)


async def test_nonmember_cannot_see_team(client):
    owner = await register_user(client, "t3-owner@example.test")
    outsider = await register_user(client, "t3-out@example.test")
    team = (await client.post("/api/teams", json={"name": "Secret"}, headers=owner["headers"])).json()
    got = await client.get(f"/api/teams/{team['id']}", headers=outsider["headers"])
    assert got.status_code == 403
    lst = await client.get("/api/teams", headers=outsider["headers"])
    assert team["id"] not in [t["id"] for t in lst.json()["items"]]


async def test_team_membership_grants_project_access(client):
    owner = await register_user(client, "t4-owner@example.test")
    mate = await register_user(client, "t4-mate@example.test")
    team = (await client.post(
        "/api/teams",
        json={"name": "Squad", "members": [{"email": "t4-mate@example.test", "role": "member"}]},
        headers=owner["headers"],
    )).json()
    project = await make_project(client, owner["headers"], "Team project")
    link = await client.put(f"/api/projects/{project['id']}", json={"team_id": team["id"]},
                            headers=owner["headers"])
    assert link.status_code == 200

    got = await client.get(f"/api/projects/{project['id']}", headers=mate["headers"])
    assert got.status_code == 200
    created = await client.post("/api/tasks",
                                json={"project_id": project["id"], "title": "Via team"},
                                headers=mate["headers"])
    assert created.status_code == 201


async def test_rename_and_delete_team(client):
    owner = await register_user(client, "t5-owner@example.test")
    team = (await client.post("/api/teams", json={"name": "Old"}, headers=owner["headers"])).json()
    upd = await client.put(f"/api/teams/{team['id']}", json={"name": "New"},
                           headers=owner["headers"])
    assert upd.status_code == 200 and upd.json()["name"] == "New"
    dele = await client.delete(f"/api/teams/{team['id']}", headers=owner["headers"])
    assert dele.status_code in (200, 204)
    assert (await client.get(f"/api/teams/{team['id']}", headers=owner["headers"])).status_code == 404


async def test_task_assigned_to_non_project_member_rejected(client):
    owner = await register_user(client, "t6-owner@example.test")
    stranger = await register_user(client, "t6-stranger@example.test")
    project = await make_project(client, owner["headers"])
    task = await make_task(client, owner["headers"], project["id"], title="Assign target")
    resp = await client.patch(f"/api/tasks/{task['id']}/assign",
                              json={"user_id": stranger["user"]["id"]}, headers=owner["headers"])
    assert resp.status_code in (400, 404, 422)
