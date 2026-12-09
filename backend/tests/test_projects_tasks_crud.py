"""Project + task CRUD, listing filters, pagination, moves and archive."""
from conftest import add_member, make_project, make_task, register_user


async def test_project_crud_lifecycle(client):
    owner = await register_user(client, "owner@example.test")
    project = await make_project(client, owner["headers"], "Launch plan")
    assert project["name"] == "Launch plan"
    assert project["members"][0]["role"] == "owner"

    got = await client.get(f"/api/projects/{project['id']}", headers=owner["headers"])
    assert got.status_code == 200

    upd = await client.put(
        f"/api/projects/{project['id']}",
        json={"description": "Q1 push", "priority": "high"},
        headers=owner["headers"],
    )
    assert upd.status_code == 200
    assert upd.json()["description"] == "Q1 push"

    arch = await client.post(f"/api/projects/{project['id']}/archive",
                             json={"archived": True}, headers=owner["headers"])
    assert arch.status_code == 200
    lst = await client.get("/api/projects", params={"status": "archived"}, headers=owner["headers"])
    assert [p["id"] for p in lst.json()["items"]] == [project["id"]]
    lst = await client.get("/api/projects", params={"status": "active"}, headers=owner["headers"])
    assert lst.json()["items"] == []

    unarch = await client.post(f"/api/projects/{project['id']}/archive",
                               json={"archived": False}, headers=owner["headers"])
    assert unarch.status_code == 200
    lst = await client.get("/api/projects", params={"status": "active"}, headers=owner["headers"])
    assert [p["id"] for p in lst.json()["items"]] == [project["id"]]

    dele = await client.delete(f"/api/projects/{project['id']}", headers=owner["headers"])
    assert dele.status_code in (200, 204)
    got = await client.get(f"/api/projects/{project['id']}", headers=owner["headers"])
    assert got.status_code == 404


async def test_pagination_envelope(client):
    owner = await register_user(client, "pager@example.test")
    for i in range(5):
        await make_project(client, owner["headers"], f"Proj {i}")
    resp = await client.get("/api/projects", params={"page": 2, "page_size": 2},
                            headers=owner["headers"])
    body = resp.json()
    assert body["total"] == 5 and body["page"] == 2 and body["page_size"] == 2
    assert len(body["items"]) == 2


async def test_task_crud_and_tags(client):
    owner = await register_user(client, "tkx@example.test")
    project = await make_project(client, owner["headers"])
    task = await make_task(client, owner["headers"], project["id"],
                           title="Write docs", tags=["docs", "quickwin"])
    assert task["status"] == "todo"  # backend default when no status given
    assert sorted(task["tags"]) == ["docs", "quickwin"]

    tags = await client.get(f"/api/projects/{project['id']}/tags", headers=owner["headers"])
    assert tags.status_code == 200
    assert sorted(t["name"] for t in tags.json()["items"]) == ["docs", "quickwin"]

    upd = await client.put(f"/api/tasks/{task['id']}",
                           json={"title": "Write great docs", "priority": "urgent"},
                           headers=owner["headers"])
    assert upd.status_code == 200
    assert upd.json()["title"] == "Write great docs"
    assert upd.json()["priority"] == "urgent"

    status = await client.patch(f"/api/tasks/{task['id']}/status", json={"status": "done"},
                                headers=owner["headers"])
    assert status.status_code == 422  # not a real status value

    status = await client.patch(f"/api/tasks/{task['id']}/status", json={"status": "completed"},
                                headers=owner["headers"])
    assert status.status_code == 200
    assert status.json()["completed_at"] is not None

    dele = await client.delete(f"/api/tasks/{task['id']}", headers=owner["headers"])
    assert dele.status_code in (200, 204)
    got = await client.get(f"/api/tasks/{task['id']}", headers=owner["headers"])
    assert got.status_code == 404


async def test_task_listing_filters_and_sorting(client):
    owner = await register_user(client, "flx@example.test")
    member = await register_user(client, "flz@example.test")
    project = await make_project(client, owner["headers"])
    await add_member(client, owner["headers"], project["id"], "flz@example.test")

    t1 = await make_task(client, owner["headers"], project["id"],
                         title="Deploy api", status="todo", priority="high")
    await client.patch(f"/api/tasks/{t1['id']}/assign", json={"user_id": member["user"]["id"]},
                       headers=owner["headers"])
    t2 = await make_task(client, owner["headers"], project["id"],
                         title="Design logo", status="in_progress", priority="low", tags=["ui"])

    resp = await client.get("/api/tasks",
                            params={"project_id": project["id"], "status": "todo"},
                            headers=owner["headers"])
    assert [t["id"] for t in resp.json()["items"]] == [t1["id"]]

    resp = await client.get("/api/tasks", params={"project_id": project["id"], "q": "logo"},
                            headers=owner["headers"])
    assert [t["id"] for t in resp.json()["items"]] == [t2["id"]]

    resp = await client.get("/api/tasks",
                            params={"project_id": project["id"], "assignee_id": member["user"]["id"]},
                            headers=owner["headers"])
    assert [t["id"] for t in resp.json()["items"]] == [t1["id"]]

    resp = await client.get("/api/tasks", params={"project_id": project["id"], "tag": "ui"},
                            headers=owner["headers"])
    assert [t["id"] for t in resp.json()["items"]] == [t2["id"]]

    resp = await client.get("/api/tasks",
                            params={"project_id": project["id"], "priority": "high,low"},
                            headers=owner["headers"])
    assert resp.json()["total"] == 2

    resp = await client.get("/api/tasks",
                            params={"project_id": project["id"], "sort": "position",
                                    "order": "asc"},
                            headers=owner["headers"])
    positions = [t["position"] for t in resp.json()["items"]]
    assert positions == sorted(positions)


async def test_task_move_persists_status_and_position(client):
    owner = await register_user(client, "mvx@example.test")
    project = await make_project(client, owner["headers"])
    task = await make_task(client, owner["headers"], project["id"],
                           title="Move me", status="todo")
    # The client float is a hint only: the destination column is empty, so the
    # server-side recompute (IMPROVEMENT_PLAN 4.4) places the task at the
    # default first position of 1000 regardless of the hint.
    resp = await client.patch(f"/api/tasks/{task['id']}/move",
                              json={"status": "in_progress", "position": 1500.5},
                              headers=owner["headers"])
    assert resp.status_code == 200
    assert resp.json()["status"] == "in_progress"
    assert resp.json()["position"] == 1000.0
    board = await client.get(f"/api/projects/{project['id']}/tasks", headers=owner["headers"])
    moved = next(t for t in board.json()["items"] if t["id"] == task["id"])
    assert moved["status"] == "in_progress"
    assert moved["position"] == 1000.0


async def test_task_move_rejects_non_finite_positions(client):
    # NaN/Infinity JSON literals must be rejected with 422, never stored: a
    # non-finite position poisons the row (every later read 500s on JSON
    # serialization) and the WS outbox would broadcast invalid JSON.
    owner = await register_user(client, "nanpos@example.test")
    project = await make_project(client, owner["headers"])
    task = await make_task(client, owner["headers"], project["id"],
                           title="Finite only", status="todo")

    for literal in ("NaN", "Infinity", "-Infinity"):
        resp = await client.request(
            "PATCH",
            f"/api/tasks/{task['id']}/move",
            content=f'{{"status": "in_progress", "position": {literal}}}',
            headers={**owner["headers"], "Content-Type": "application/json"},
        )
        assert resp.status_code == 422, (literal, resp.text)

    # The row kept its original finite position; a normal float still moves.
    board = await client.get(f"/api/projects/{project['id']}/tasks", headers=owner["headers"])
    untouched = next(t for t in board.json()["items"] if t["id"] == task["id"])
    assert untouched["status"] == "todo"

    resp = await client.patch(f"/api/tasks/{task['id']}/move",
                              json={"status": "in_progress", "position": 2500.0},
                              headers=owner["headers"])
    assert resp.status_code == 200
    # Empty destination column -> server recompute places it at 1000.0.
    assert resp.json()["position"] == 1000.0


async def test_tasks_of_archived_project_stay_reachable_by_id(client):
    # Archiving hides the project from the default listings; direct task access
    # still works so history/audit remain available to members.
    owner = await register_user(client, "arch@example.test")
    project = await make_project(client, owner["headers"])
    await make_task(client, owner["headers"], project["id"], title="Hidden")
    await client.post(f"/api/projects/{project['id']}/archive", json={"archived": True},
                      headers=owner["headers"])
    resp = await client.get("/api/tasks", params={"project_id": project["id"]},
                            headers=owner["headers"])
    assert resp.json()["total"] == 1
    resp = await client.get("/api/projects", params={"status": "archived"}, headers=owner["headers"])
    assert resp.json()["total"] == 1


async def test_project_deletion_cascades_tasks(client):
    owner = await register_user(client, "cas@example.test")
    project = await make_project(client, owner["headers"])
    task = await make_task(client, owner["headers"], project["id"], title="Doomed")
    await client.delete(f"/api/projects/{project['id']}", headers=owner["headers"])
    got = await client.get(f"/api/tasks/{task['id']}", headers=owner["headers"])
    assert got.status_code == 404
