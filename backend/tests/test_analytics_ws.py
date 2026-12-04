"""Analytics payload shapes + WS ConnectionManager fan-out (pure unit)."""
import asyncio

from conftest import make_project, make_task, register_user

from app.services.ws_manager import ConnectionManager


async def test_analytics_overview_counts(client):
    owner = await register_user(client, "an-owner@example.test")
    project = await make_project(client, owner["headers"])
    ids = []
    for i in range(3):
        task = await make_task(client, owner["headers"], project["id"], title=f"T{i}", status="todo")
        ids.append(task["id"])
    await client.patch(f"/api/tasks/{ids[0]}/status", json={"status": "completed"},
                       headers=owner["headers"])
    resp = await client.get("/api/analytics/overview", headers=owner["headers"])
    assert resp.status_code == 200
    body = resp.json()
    for key in ("total_projects", "active_tasks", "completed_tasks", "overdue_tasks",
                "completion_rate"):
        assert key in body
    assert body["total_projects"] == 1
    assert body["completed_tasks"] == 1
    assert body["active_tasks"] == 2


async def test_analytics_tasks_breakdown(client):
    owner = await register_user(client, "an2@example.test")
    project = await make_project(client, owner["headers"])
    task = await make_task(client, owner["headers"], project["id"],
                           title="A", status="todo", priority="urgent")
    await client.patch(f"/api/tasks/{task['id']}/status", json={"status": "completed"},
                       headers=owner["headers"])
    resp = await client.get("/api/analytics/tasks", headers=owner["headers"])
    body = resp.json()
    assert len(body["completed_per_week"]) == 12
    assert sum(row["count"] for row in body["completed_per_week"]) == 1
    by_priority = {row["priority"]: row["count"] for row in body["tasks_by_priority"]}
    assert by_priority.get("urgent") == 1


async def test_analytics_projects_rows(client):
    owner = await register_user(client, "anp@example.test")
    project = await make_project(client, owner["headers"])
    task = await make_task(client, owner["headers"], project["id"], title="A", status="todo")
    await client.patch(f"/api/tasks/{task['id']}/status", json={"status": "completed"},
                       headers=owner["headers"])
    resp = await client.get("/api/analytics/projects", headers=owner["headers"])
    rows = {row["project_id"]: row for row in resp.json()["items"]}
    assert rows[project["id"]]["total_tasks"] == 1
    assert rows[project["id"]]["completed_tasks"] == 1


async def test_analytics_team_scoped_to_membership(client):
    owner = await register_user(client, "an3@example.test")
    # Team analytics is scoped to projects you can see; create one so the
    # owner shows up in the member roll-up.
    await make_project(client, owner["headers"], "Crew work")
    resp = await client.get("/api/analytics/team", headers=owner["headers"])
    assert resp.status_code == 200
    members = resp.json()["members"]
    assert any(row["user_id"] == owner["user"]["id"] for row in members)

    outsider = await register_user(client, "an3-out@example.test")
    resp = await client.get("/api/analytics/team", headers=outsider["headers"])
    assert resp.json()["members"] == []


def _fake_ws(sent: list):
    class WS:
        async def send_json(self, payload):
            sent.append(payload)
    return WS()


def test_ws_manager_project_scoped_dispatch():
    manager = ConnectionManager()
    a_msgs, b_msgs = [], []
    ws_a, ws_b = _fake_ws(a_msgs), _fake_ws(b_msgs)
    manager.connect(ws_a, user_id=1, project_ids={10})
    manager.connect(ws_b, user_id=2, project_ids={20})

    asyncio.run(manager.dispatch({"type": "task.updated", "project_id": 10, "payload": {}}))
    assert len(a_msgs) == 1
    assert len(b_msgs) == 0


def test_ws_manager_directed_notification_and_disconnect():
    manager = ConnectionManager()
    msgs = []
    ws = _fake_ws(msgs)
    manager.connect(ws, user_id=7, project_ids=set())
    asyncio.run(manager.dispatch({"type": "notification.new", "_user_id": 7, "payload": {}}))
    assert len(msgs) == 1
    manager.disconnect(ws)
    asyncio.run(manager.dispatch({"type": "notification.new", "_user_id": 7, "payload": {}}))
    assert len(msgs) == 1  # socket gone
