"""Archived projects are read-only in the tasks domain (Batch 6): every write
entry point — create, update (PUT), status, assign, move, delete — fails with
409 while reads keep working."""
import pytest
from conftest import add_member, make_project, make_task, register_user

ARCHIVED_DETAIL = "This project is archived — unarchive it to make changes."


async def _setup(client):
    owner = await register_user(client, "archw-owner@example.test")
    member = await register_user(client, "archw-member@example.test")
    project = await make_project(client, owner["headers"])
    await add_member(client, owner["headers"], project["id"], "archw-member@example.test")
    task = await make_task(client, owner["headers"], project["id"], title="Frozen task")
    arch = await client.post(f"/api/projects/{project['id']}/archive",
                             json={"archived": True}, headers=owner["headers"])
    assert arch.status_code == 200
    return owner, member, project, task


@pytest.mark.parametrize(
    "name,call",
    [
        pytest.param(
            "create",
            lambda c, o, p, t, m: c.post(
                "/api/tasks", json={"project_id": p["id"], "title": "New in archived"},
                headers=o["headers"],
            ),
            id="create",
        ),
        pytest.param(
            "update",
            lambda c, o, p, t, m: c.put(
                f"/api/tasks/{t['id']}", json={"title": "Renamed"}, headers=o["headers"]
            ),
            id="update",
        ),
        pytest.param(
            "status",
            lambda c, o, p, t, m: c.patch(
                f"/api/tasks/{t['id']}/status", json={"status": "in_progress"},
                headers=o["headers"],
            ),
            id="status",
        ),
        pytest.param(
            "assign",
            lambda c, o, p, t, m: c.patch(
                f"/api/tasks/{t['id']}/assign", json={"user_id": m["user"]["id"]},
                headers=o["headers"],
            ),
            id="assign",
        ),
        pytest.param(
            "move",
            lambda c, o, p, t, m: c.patch(
                f"/api/tasks/{t['id']}/move",
                json={"status": "todo", "position": 5000.0},
                headers=o["headers"],
            ),
            id="move",
        ),
        pytest.param(
            "delete",
            lambda c, o, p, t, m: c.delete(f"/api/tasks/{t['id']}", headers=o["headers"]),
            id="delete",
        ),
    ],
)
async def test_archived_project_blocks_task_writes(client, name, call):
    owner, member, project, task = await _setup(client)
    resp = await call(client, owner, project, task, member)
    assert resp.status_code == 409, f"{name}: {resp.text}"
    assert resp.json()["detail"] == ARCHIVED_DETAIL

    # The task itself survived untouched and stays readable.
    got = await client.get(f"/api/tasks/{task['id']}", headers=owner["headers"])
    assert got.status_code == 200
    assert got.json()["title"] == "Frozen task"


async def test_unarchive_restores_previous_status(client):
    """A project archived from "completed" comes back completed (audit L5)."""
    owner, _member, project, _task = await _setup(client)

    # _setup leaves the project archived, and PUT cannot touch status while
    # archived (audit-4 B-P2-3 closed that bypass) — unarchive via the
    # endpoint first, then set the pre-archive status.
    unarch = await client.post(f"/api/projects/{project['id']}/archive",
                               json={"archived": False}, headers=owner["headers"])
    assert unarch.status_code == 200
    assert unarch.json()["status"] == "active"

    done = await client.put(f"/api/projects/{project['id']}", json={"status": "completed"},
                            headers=owner["headers"])
    assert done.status_code == 200, done.text

    arch = await client.post(f"/api/projects/{project['id']}/archive",
                             json={"archived": True}, headers=owner["headers"])
    assert arch.status_code == 200
    assert arch.json()["status"] == "archived"

    unarch = await client.post(f"/api/projects/{project['id']}/archive",
                               json={"archived": False}, headers=owner["headers"])
    assert unarch.status_code == 200
    assert unarch.json()["status"] == "completed"


async def test_unarchive_restores_writes(client):
    owner, _member, project, task = await _setup(client)

    blocked = await client.put(f"/api/tasks/{task['id']}", json={"title": "Nope"},
                               headers=owner["headers"])
    assert blocked.status_code == 409

    unarch = await client.post(f"/api/projects/{project['id']}/archive",
                               json={"archived": False}, headers=owner["headers"])
    assert unarch.status_code == 200

    ok = await client.put(f"/api/tasks/{task['id']}", json={"title": "Again"},
                          headers=owner["headers"])
    assert ok.status_code == 200
    assert ok.json()["title"] == "Again"


async def test_rbac_wins_over_archived_409(client):
    # A non-member gets 403 (access check first), not a 409 that would leak
    # the project's archived state to outsiders.
    _owner, _member, project, task = await _setup(client)
    outsider = await register_user(client, "archw-out@example.test")
    for resp in (
        await client.put(f"/api/tasks/{task['id']}", json={"title": "Nope"},
                         headers=outsider["headers"]),
        await client.delete(f"/api/tasks/{task['id']}", headers=outsider["headers"]),
    ):
        assert resp.status_code == 403

async def test_put_cannot_archive_directly(client):
    """status="archived" via PUT is rejected (audit-3 F4): archiving records
    previous_status and logs project.archived, so the /archive endpoint is the
    only path. A bypass would later restore the wrong status."""
    owner = await register_user(client, "arch-put@example.test")
    project = await make_project(client, owner["headers"], name="No bypass")

    resp = await client.put(f"/api/projects/{project['id']}",
                            json={"status": "archived"}, headers=owner["headers"])
    assert resp.status_code == 422, resp.text

    # The project is untouched and the proper endpoint still works.
    check = await client.get(f"/api/projects/{project['id']}", headers=owner["headers"])
    assert check.json()["status"] == "active"

    arch = await client.post(f"/api/projects/{project['id']}/archive",
                             json={"archived": True}, headers=owner["headers"])
    assert arch.status_code == 200
    assert arch.json()["status"] == "archived"
