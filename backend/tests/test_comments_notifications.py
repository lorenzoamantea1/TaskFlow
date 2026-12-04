"""Comments (mentions), notification fan-out and read state; activity log."""
from conftest import add_member, make_project, make_task, register_user


async def _setup(client):
    owner = await register_user(client, "cn-owner@example.test")
    member = await register_user(client, "cn-member@example.test")
    project = await make_project(client, owner["headers"])
    await add_member(client, owner["headers"], project["id"], "cn-member@example.test")
    task = await make_task(client, owner["headers"], project["id"], title="Comment target")
    resp = await client.patch(f"/api/tasks/{task['id']}/assign",
                              json={"user_id": member["user"]["id"]}, headers=owner["headers"])
    assert resp.status_code == 200
    return owner, member, project, task


async def test_assignment_notifies_assignee(client):
    _owner, member, _project, _task = await _setup(client)
    resp = await client.get("/api/notifications", params={"unread_only": "true"},
                            headers=member["headers"])
    types = [n["type"] for n in resp.json()["items"]]
    assert "assignment" in types
    assert resp.json()["unread_count"] >= 1


async def test_comment_notifies_others_not_author(client):
    owner, member, _project, task = await _setup(client)
    resp = await client.post(f"/api/tasks/{task['id']}/comments",
                             json={"content": "Looks good, ship it"}, headers=owner["headers"])
    assert resp.status_code == 201, resp.text

    listed = await client.get(f"/api/tasks/{task['id']}/comments", headers=member["headers"])
    assert listed.json()["total"] == 1

    notes = await client.get("/api/notifications", headers=member["headers"])
    assert any(n["type"] in ("comment", "mention") for n in notes.json()["items"])

    own = await client.get("/api/notifications", params={"unread_only": "true"},
                           headers=owner["headers"])
    assert own.json()["items"] == []


async def test_notification_read_flows(client):
    _owner, member, _project, _task = await _setup(client)
    notes = await client.get("/api/notifications", headers=member["headers"])
    first = notes.json()["items"][0]

    patched = await client.patch(f"/api/notifications/{first['id']}/read", headers=member["headers"])
    assert patched.status_code == 200
    assert patched.json()["is_read"] is True

    allread = await client.patch("/api/notifications/read-all", headers=member["headers"])
    assert allread.status_code == 200
    remaining = await client.get("/api/notifications", params={"unread_only": "true"},
                                 headers=member["headers"])
    assert remaining.json()["unread_count"] == 0

    note_id = first["id"]
    dele = await client.delete(f"/api/notifications/{note_id}", headers=member["headers"])
    assert dele.status_code in (200, 204)
    notes = await client.get("/api/notifications", headers=member["headers"])
    assert note_id not in [n["id"] for n in notes.json()["items"]]


async def test_notifications_are_private_per_user(client):
    _owner, member, _project, _task = await _setup(client)
    mine = await client.get("/api/notifications", headers=member["headers"])
    theirs = await client.get("/api/notifications", headers=_owner["headers"])
    assert mine.json()["total"] >= 1
    overlap = {n["id"] for n in mine.json()["items"]} & {n["id"] for n in theirs.json()["items"]}
    assert overlap == set()


async def test_activity_log_records_key_events(client):
    owner, member, project, task = await _setup(client)
    resp = await client.get(f"/api/projects/{project['id']}/activity", headers=owner["headers"])
    actions = [entry["action"] for entry in resp.json()["items"]]
    assert "project.created" in actions
    assert "task.created" in actions
    assert any("member" in action for action in actions)
