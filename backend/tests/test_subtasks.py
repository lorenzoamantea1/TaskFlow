"""Subtask checklists (Batch 6): CRUD, ordering, RBAC, archived-project 409."""
from conftest import add_member, make_project, make_task, register_user

ARCHIVED_DETAIL = "This project is archived — unarchive it to make changes."


async def _setup(client):
    owner = await register_user(client, "sub-owner@example.test")
    project = await make_project(client, owner["headers"])
    task = await make_task(client, owner["headers"], project["id"], title="Checklist host")
    return owner, project, task


async def test_subtask_crud_and_ordering(client):
    owner, _project, task = await _setup(client)
    base = f"/api/tasks/{task['id']}/subtasks"

    first = await client.post(base, json={"title": "  First step  "}, headers=owner["headers"])
    assert first.status_code == 201, first.text
    body = first.json()
    # Title is stripped; position appends at max + 1000 (float style like tasks).
    assert body["title"] == "First step"
    assert body["task_id"] == task["id"]
    assert body["done"] is False
    assert body["position"] == 1000.0
    assert body["created_at"].endswith("Z")

    second = await client.post(base, json={"title": "Second step"}, headers=owner["headers"])
    assert second.status_code == 201
    assert second.json()["position"] == 2000.0

    got = await client.get(base, headers=owner["headers"])
    assert got.status_code == 200
    assert [s["id"] for s in got.json()["items"]] == [body["id"], second.json()["id"]]

    patched = await client.patch(f"{base}/{body['id']}", json={"done": True},
                                 headers=owner["headers"])
    assert patched.status_code == 200
    assert patched.json()["done"] is True
    assert patched.json()["title"] == "First step"  # untouched field preserved

    renamed = await client.patch(f"{base}/{second.json()['id']}", json={"title": "Redone"},
                                 headers=owner["headers"])
    assert renamed.status_code == 200
    assert renamed.json()["title"] == "Redone"

    dele = await client.delete(f"{base}/{body['id']}", headers=owner["headers"])
    assert dele.status_code == 200
    assert dele.json() == {"ok": True}

    got = await client.get(base, headers=owner["headers"])
    assert [s["id"] for s in got.json()["items"]] == [second.json()["id"]]

    # Deleting again (or twice) is a clean 404.
    again = await client.delete(f"{base}/{body['id']}", headers=owner["headers"])
    assert again.status_code == 404


async def test_subtask_title_validation(client):
    owner, _project, task = await _setup(client)
    base = f"/api/tasks/{task['id']}/subtasks"

    blank = await client.post(base, json={"title": "    "}, headers=owner["headers"])
    assert blank.status_code == 422  # whitespace-only strips to empty

    too_long = await client.post(base, json={"title": "x" * 256}, headers=owner["headers"])
    assert too_long.status_code == 422

    created = await client.post(base, json={"title": "ok"}, headers=owner["headers"])
    assert created.status_code == 201
    subtask_id = created.json()["id"]

    null_title = await client.patch(f"{base}/{subtask_id}", json={"title": None},
                                    headers=owner["headers"])
    assert null_title.status_code == 422  # explicit null on a NOT NULL column
    null_done = await client.patch(f"{base}/{subtask_id}", json={"done": None},
                                   headers=owner["headers"])
    assert null_done.status_code == 422


async def test_subtask_rbac_viewer_cannot_write(client):
    owner, project, task = await _setup(client)
    viewer = await register_user(client, "sub-viewer@example.test")
    await add_member(client, owner["headers"], project["id"], "sub-viewer@example.test",
                     role="viewer")
    base = f"/api/tasks/{task['id']}/subtasks"
    created = await client.post(base, json={"title": "Owner item"}, headers=owner["headers"])
    subtask_id = created.json()["id"]

    got = await client.get(base, headers=viewer["headers"])
    assert got.status_code == 200  # viewer has project read access
    assert len(got.json()["items"]) == 1

    assert (await client.post(base, json={"title": "Nope"},
                              headers=viewer["headers"])).status_code == 403
    assert (await client.patch(f"{base}/{subtask_id}", json={"done": True},
                               headers=viewer["headers"])).status_code == 403
    assert (await client.delete(f"{base}/{subtask_id}",
                                headers=viewer["headers"])).status_code == 403

    # Outsiders (no project access at all) are locked out completely.
    outsider = await register_user(client, "sub-outsider@example.test")
    assert (await client.get(base, headers=outsider["headers"])).status_code == 403
    assert (await client.post(base, json={"title": "Nope"},
                              headers=outsider["headers"])).status_code == 403


async def test_subtask_of_other_task_is_404(client):
    owner, project, _task = await _setup(client)
    other = await make_task(client, owner["headers"], project["id"], title="Other task")
    created = await client.post(f"/api/tasks/{_task['id']}/subtasks",
                                json={"title": "Only here"}, headers=owner["headers"])
    subtask_id = created.json()["id"]

    assert (await client.patch(f"/api/tasks/{other['id']}/subtasks/{subtask_id}",
                               json={"done": True}, headers=owner["headers"])).status_code == 404
    assert (await client.delete(f"/api/tasks/{other['id']}/subtasks/{subtask_id}",
                                headers=owner["headers"])).status_code == 404
    # The original still owns it.
    got = await client.get(f"/api/tasks/{_task['id']}/subtasks", headers=owner["headers"])
    assert [s["id"] for s in got.json()["items"]] == [subtask_id]


async def test_subtask_writes_blocked_when_project_archived(client):
    owner, project, task = await _setup(client)
    base = f"/api/tasks/{task['id']}/subtasks"
    created = await client.post(base, json={"title": "Existing"}, headers=owner["headers"])
    subtask_id = created.json()["id"]

    arch = await client.post(f"/api/projects/{project['id']}/archive",
                             json={"archived": True}, headers=owner["headers"])
    assert arch.status_code == 200

    for resp in (
        await client.post(base, json={"title": "Nope"}, headers=owner["headers"]),
        await client.patch(f"{base}/{subtask_id}", json={"done": True}, headers=owner["headers"]),
        await client.delete(f"{base}/{subtask_id}", headers=owner["headers"]),
    ):
        assert resp.status_code == 409, resp.text
        assert resp.json()["detail"] == ARCHIVED_DETAIL

    # Reads stay available (history/audit rule, DEVIATIONS.md item 6).
    got = await client.get(base, headers=owner["headers"])
    assert got.status_code == 200
    assert [s["id"] for s in got.json()["items"]] == [subtask_id]