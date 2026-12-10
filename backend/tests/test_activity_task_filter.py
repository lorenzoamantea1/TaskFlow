"""GET /api/activity `task_id` filter (Batch 6).

The feed narrows to one task's audit rows; the task must exist and belong to
a project the caller can access, otherwise 404 (the filter must not reveal
whether an inaccessible task exists).
"""
from __future__ import annotations

from conftest import add_member, make_project, make_task, register_user


async def _setup(client):
    owner = await register_user(client, "af-owner@example.test", username="afowner")
    member = await register_user(client, "af-member@example.test", username="afmember")
    outsider = await register_user(client, "af-outsider@example.test", username="afoutsider")

    project1 = await make_project(client, owner["headers"], name="First")
    await add_member(client, owner["headers"], project1["id"], "af-member@example.test")
    task1 = await make_task(client, owner["headers"], project1["id"], title="Task one")
    task2 = await make_task(client, owner["headers"], project1["id"], title="Task two")

    project2 = await make_project(client, owner["headers"], name="Second")
    task3 = await make_task(client, owner["headers"], project2["id"], title="Task three")

    # Known activity for task1: a comment plus a status change.
    resp = await client.post(f"/api/tasks/{task1['id']}/comments",
                             json={"content": "hello"}, headers=owner["headers"])
    assert resp.status_code == 201
    resp = await client.patch(f"/api/tasks/{task1['id']}/status",
                              json={"status": "in_progress"}, headers=owner["headers"])
    assert resp.status_code == 200
    # Activity for task2 (must NOT leak into the task1 filter).
    resp = await client.post(f"/api/tasks/{task2['id']}/comments",
                             json={"content": "other"}, headers=owner["headers"])
    assert resp.status_code == 201
    return owner, member, outsider, project1, project2, task1, task2, task3


async def test_task_filter_returns_only_that_tasks_rows(client):
    _owner, _member, _outsider, project1, _project2, task1, task2, _task3 = await _setup(client)
    resp = await client.get("/api/activity", params={"task_id": task1["id"]},
                            headers=_owner["headers"])
    assert resp.status_code == 200, resp.text
    items = resp.json()["items"]
    assert items, "expected activity rows for the task"
    assert {row["task_id"] for row in items} == {task1["id"]}
    actions = {row["action"] for row in items}
    assert "comment.added" in actions
    assert "task.created" in actions
    # No rows from the sibling task, and no project-level rows leaked in.
    assert task2["id"] not in {row["task_id"] for row in items}
    assert all(row["project_id"] == project1["id"] for row in items)


async def test_task_filter_works_for_project_member(client):
    _owner, member, _outsider, _project1, _project2, task1, _task2, _task3 = await _setup(client)
    resp = await client.get("/api/activity", params={"task_id": task1["id"]},
                            headers=member["headers"])
    assert resp.status_code == 200
    assert {row["task_id"] for row in resp.json()["items"]} == {task1["id"]}


async def test_inaccessible_or_missing_task_is_404(client):
    _owner, _member, outsider, _project1, _project2, task1, _task2, task3 = await _setup(client)
    # Task exists but the caller cannot access its project -> 404.
    resp = await client.get("/api/activity", params={"task_id": task1["id"]},
                            headers=outsider["headers"])
    assert resp.status_code == 404
    # Missing task id -> 404 (for everyone).
    resp = await client.get("/api/activity", params={"task_id": 999999},
                            headers=outsider["headers"])
    assert resp.status_code == 404
    resp = await client.get("/api/activity", params={"task_id": 999999},
                            headers=_owner["headers"])
    assert resp.status_code == 404
    # Sanity: task3 exists and the owner CAN filter by it.
    resp = await client.get("/api/activity", params={"task_id": task3["id"]},
                            headers=_owner["headers"])
    assert resp.status_code == 200
    assert {row["task_id"] for row in resp.json()["items"]} == {task3["id"]}


async def test_task_filter_combines_with_project_filter(client):
    owner, _member, _outsider, project1, project2, task1, _task2, _task3 = await _setup(client)
    # Same project -> identical to the task-only filter.
    combined = await client.get(
        "/api/activity", params={"task_id": task1["id"], "project_id": project1["id"]},
        headers=owner["headers"],
    )
    alone = await client.get("/api/activity", params={"task_id": task1["id"]},
                             headers=owner["headers"])
    assert combined.status_code == 200
    assert [row["id"] for row in combined.json()["items"]] == [
        row["id"] for row in alone.json()["items"]
    ]
    # Different (but accessible) project -> both filters apply -> empty.
    mismatch = await client.get(
        "/api/activity", params={"task_id": task1["id"], "project_id": project2["id"]},
        headers=owner["headers"],
    )
    assert mismatch.status_code == 200
    assert mismatch.json()["items"] == []
