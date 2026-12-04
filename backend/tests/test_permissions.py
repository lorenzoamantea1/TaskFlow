"""RBAC: roles gate reads/writes; non-members can't touch private projects."""
from conftest import add_member, make_project, make_task, register_user


async def test_nonmember_cannot_see_or_touch_private_project(client):
    owner = await register_user(client, "rbac-owner@example.test")
    intruder = await register_user(client, "rbac-intruder@example.test")
    project = await make_project(client, owner["headers"])
    got = await client.get(f"/api/projects/{project['id']}", headers=intruder["headers"])
    assert got.status_code == 403
    lst = await client.get("/api/projects", headers=intruder["headers"])
    assert project["id"] not in [p["id"] for p in lst.json()["items"]]
    task = await make_task(client, owner["headers"], project["id"], title="Secret work")
    got = await client.get(f"/api/tasks/{task['id']}", headers=intruder["headers"])
    assert got.status_code in (403, 404)
    listing = await client.get("/api/tasks", params={"project_id": project["id"]},
                               headers=intruder["headers"])
    assert listing.status_code in (200, 403)
    if listing.status_code == 200:
        assert listing.json()["total"] == 0


async def test_viewer_can_read_but_not_mutate(client):
    owner = await register_user(client, "view-owner@example.test")
    viewer = await register_user(client, "viewer@example.test")
    project = await make_project(client, owner["headers"])
    await add_member(client, owner["headers"], project["id"], "viewer@example.test", role="viewer")

    created = await client.post("/api/tasks",
                                json={"project_id": project["id"], "title": "Nope"},
                                headers=viewer["headers"])
    assert created.status_code == 403

    task = await make_task(client, owner["headers"], project["id"], title="Yours")
    upd = await client.put(f"/api/tasks/{task['id']}", json={"title": "Hijacked"},
                           headers=viewer["headers"])
    assert upd.status_code == 403

    listing = await client.get(f"/api/projects/{project['id']}/tasks", headers=viewer["headers"])
    assert listing.status_code == 200
    assert listing.json()["items"][0]["title"] == "Yours"


async def test_member_can_edit_but_not_manage_members_or_delete(client):
    owner = await register_user(client, "mm-owner@example.test")
    member = await register_user(client, "member@example.test")
    outsider = await register_user(client, "outsider@example.test")
    project = await make_project(client, owner["headers"])
    await add_member(client, owner["headers"], project["id"], "member@example.test")

    created = await client.post("/api/tasks", json={"project_id": project["id"], "title": "Can do"},
                                headers=member["headers"])
    assert created.status_code == 201

    add = await client.post(
        f"/api/projects/{project['id']}/members",
        json={"email": "outsider@example.test", "role": "member"},
        headers=member["headers"],
    )
    assert add.status_code == 403

    dele = await client.delete(f"/api/projects/{project['id']}", headers=member["headers"])
    assert dele.status_code == 403


async def test_admin_promotes_and_removes_but_cannot_touch_owner_or_delete(client):
    owner = await register_user(client, "adm-owner@example.test")
    admin = await register_user(client, "admin@example.test")
    member = await register_user(client, "member2@example.test")
    project = await make_project(client, owner["headers"])
    await add_member(client, owner["headers"], project["id"], "admin@example.test", role="admin")
    await add_member(client, owner["headers"], project["id"], "member2@example.test")

    patch = await client.patch(
        f"/api/projects/{project['id']}/members/{member['user']['id']}",
        json={"role": "admin"},
        headers=admin["headers"],
    )
    assert patch.status_code == 200

    remove = await client.delete(
        f"/api/projects/{project['id']}/members/{member['user']['id']}", headers=admin["headers"]
    )
    assert remove.status_code in (200, 204)

    patch = await client.patch(
        f"/api/projects/{project['id']}/members/{owner['user']['id']}",
        json={"role": "member"},
        headers=admin["headers"],
    )
    assert patch.status_code == 400

    dele = await client.delete(f"/api/projects/{project['id']}", headers=admin["headers"])
    assert dele.status_code == 403


async def test_unauthenticated_requests_rejected_everywhere(client):
    assert (await client.get("/api/projects")).status_code == 401
    assert (await client.get("/api/tasks")).status_code == 401
    assert (await client.get("/api/notifications")).status_code == 401
    assert (await client.get("/api/analytics/overview")).status_code == 401
