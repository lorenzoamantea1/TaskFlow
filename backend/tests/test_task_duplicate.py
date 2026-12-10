"""Task duplication (Batch 6): field copying, assignee drop, position append,
activity audit, RBAC and archived-project blocking."""
from conftest import add_member, make_project, make_task, register_user

ARCHIVED_DETAIL = "This project is archived — unarchive it to make changes."


async def _setup(client, **task_fields):
    owner = await register_user(client, "dup-owner@example.test")
    project = await make_project(client, owner["headers"])
    task = await make_task(client, owner["headers"], project["id"], **task_fields)
    return owner, project, task


async def test_duplicate_copies_fields_and_appends_position(client):
    owner = await register_user(client, "dup-a@example.test")
    member = await register_user(client, "dup-b@example.test")
    project = await make_project(client, owner["headers"])
    await add_member(client, owner["headers"], project["id"], "dup-b@example.test")
    task = await make_task(
        client, owner["headers"], project["id"],
        title="Original", description="desc body", priority="high",
        due_date="2026-12-31", status="in_progress", tags=["alpha", "beta"],
        assigned_user_id=member["user"]["id"],
    )
    # A second task in the same column so "append at the end" is observable.
    second = await make_task(client, owner["headers"], project["id"],
                             title="Second", status="in_progress")
    assert (task["position"], second["position"]) == (1000.0, 2000.0)

    resp = await client.post(f"/api/tasks/{task['id']}/duplicate", headers=owner["headers"])
    assert resp.status_code == 201, resp.text
    dup = resp.json()

    assert dup["id"] != task["id"]
    assert dup["project_id"] == project["id"]
    assert dup["title"] == "Original (copy)"
    assert dup["description"] == "desc body"
    assert dup["priority"] == "high"
    assert dup["due_date"] == "2026-12-31"
    assert dup["status"] == "in_progress"
    assert sorted(dup["tags"]) == ["alpha", "beta"]
    assert dup["assigned_user_id"] == member["user"]["id"]
    # Appended after the column's current max (same lock + gap machinery).
    assert dup["position"] == 3000.0

    # The original is untouched.
    got = await client.get(f"/api/tasks/{task['id']}", headers=owner["headers"])
    assert got.json()["title"] == "Original"
    assert got.json()["position"] == 1000.0


async def test_duplicate_logs_task_created_activity(client):
    owner, project, task = await _setup(client, title="Audit me", status="todo")

    resp = await client.post(f"/api/tasks/{task['id']}/duplicate", headers=owner["headers"])
    assert resp.status_code == 201
    dup = resp.json()

    act = await client.get(f"/api/projects/{project['id']}/activity", headers=owner["headers"])
    entries = [e for e in act.json()["items"] if e["action"] == "task.created"]
    dup_entry = next(e for e in entries if (e["metadata"] or {}).get("duplicated_from") == task["id"])
    assert dup_entry["task_id"] == dup["id"]
    assert dup_entry["user_id"] == owner["user"]["id"]
    assert dup_entry["metadata"]["title"] == "Audit me (copy)"


async def test_duplicate_drops_assignee_when_no_longer_member(client):
    owner = await register_user(client, "dup-c@example.test")
    member = await register_user(client, "dup-d@example.test")
    project = await make_project(client, owner["headers"])
    await add_member(client, owner["headers"], project["id"], "dup-d@example.test")
    task = await make_task(client, owner["headers"], project["id"], title="Assigned",
                           assigned_user_id=member["user"]["id"])

    removed = await client.delete(f"/api/projects/{project['id']}/members/{member['user']['id']}",
                                  headers=owner["headers"])
    assert removed.status_code == 200

    resp = await client.post(f"/api/tasks/{task['id']}/duplicate", headers=owner["headers"])
    assert resp.status_code == 201
    assert resp.json()["assigned_user_id"] is None
    assert resp.json()["assignee"] is None


async def test_duplicate_title_truncated_to_fit_255(client):
    owner = await register_user(client, "dup-e@example.test")
    project = await make_project(client, owner["headers"])
    task = await make_task(client, owner["headers"], project["id"], title="x" * 255)

    resp = await client.post(f"/api/tasks/{task['id']}/duplicate", headers=owner["headers"])
    assert resp.status_code == 201
    title = resp.json()["title"]
    assert len(title) == 255
    assert title.endswith(" (copy)")
    assert title == "x" * 248 + " (copy)"


async def test_duplicate_does_not_copy_subtasks_or_comments(client):
    owner = await register_user(client, "dup-f@example.test")
    project = await make_project(client, owner["headers"])
    task = await make_task(client, owner["headers"], project["id"], title="Rich")
    await client.post(f"/api/tasks/{task['id']}/subtasks", json={"title": "Step"},
                      headers=owner["headers"])
    commented = await client.post(f"/api/tasks/{task['id']}/comments",
                                  json={"content": "A comment"}, headers=owner["headers"])
    assert commented.status_code == 201

    resp = await client.post(f"/api/tasks/{task['id']}/duplicate", headers=owner["headers"])
    assert resp.status_code == 201
    dup = resp.json()
    assert dup["comment_count"] == 0
    assert dup["attachment_count"] == 0

    subs = await client.get(f"/api/tasks/{dup['id']}/subtasks", headers=owner["headers"])
    assert subs.json()["items"] == []


async def test_duplicate_rbac_and_archived(client):
    owner = await register_user(client, "dup-g@example.test")
    project = await make_project(client, owner["headers"])
    task = await make_task(client, owner["headers"], project["id"], title="Guarded")
    url = f"/api/tasks/{task['id']}/duplicate"

    viewer = await register_user(client, "dup-h@example.test")
    await add_member(client, owner["headers"], project["id"], "dup-h@example.test",
                     role="viewer")
    assert (await client.post(url, headers=viewer["headers"])).status_code == 403

    outsider = await register_user(client, "dup-i@example.test")
    assert (await client.post(url, headers=outsider["headers"])).status_code == 403

    arch = await client.post(f"/api/projects/{project['id']}/archive",
                             json={"archived": True}, headers=owner["headers"])
    assert arch.status_code == 200
    resp = await client.post(url, headers=owner["headers"])
    assert resp.status_code == 409
    assert resp.json()["detail"] == ARCHIVED_DETAIL