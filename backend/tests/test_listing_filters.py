"""List-endpoint filter coverage (backend audit L11).

The task list already covered ``q``/``status``/sorting; the due-date window,
``overdue``, ``tag`` and ``priority`` filters had no direct tests. Neither
did the projects-list ``priority``/``q`` filters, ``/api/health``, or the
security-headers middleware.
"""
from __future__ import annotations

from datetime import timedelta

from conftest import make_project, make_task, register_user
from httpx import AsyncClient

from app.core.security import utcnow


async def _seed(client: AsyncClient) -> tuple[dict, dict, list[dict]]:
    alice = await register_user(client, "lf-alice@test.dev", username="lfalice")
    project = await make_project(client, alice["headers"], "Filter Garden")
    today = utcnow().date()
    past = await make_task(
        client, alice["headers"], project["id"], title="Past",
        due_date=(today - timedelta(days=2)).isoformat(),
        priority="urgent", tags=["alpha"],
    )
    future = await make_task(
        client, alice["headers"], project["id"], title="Future",
        due_date=(today + timedelta(days=2)).isoformat(),
        priority="low", tags=["beta"],
    )
    nodue = await make_task(client, alice["headers"], project["id"], title="No due")
    return alice, project, [past, future, nodue]


async def test_task_priority_filter(client: AsyncClient):
    alice, project, tasks = await _seed(client)
    r = await client.get(
        "/api/tasks",
        params={"project_id": project["id"], "priority": "urgent,low"},
        headers=alice["headers"],
    )
    assert r.status_code == 200, r.text
    assert {t["id"] for t in r.json()["items"]} == {tasks[0]["id"], tasks[1]["id"]}

    r = await client.get(
        "/api/tasks",
        params={"project_id": project["id"], "priority": "bogus"},
        headers=alice["headers"],
    )
    assert r.status_code == 422


async def test_task_due_window_and_overdue_filters(client: AsyncClient):
    alice, project, tasks = await _seed(client)
    today = utcnow().date().isoformat()

    r = await client.get(
        "/api/tasks",
        params={"project_id": project["id"], "due_before": today},
        headers=alice["headers"],
    )
    assert [t["id"] for t in r.json()["items"]] == [tasks[0]["id"]]

    r = await client.get(
        "/api/tasks",
        params={"project_id": project["id"], "due_after": today},
        headers=alice["headers"],
    )
    assert [t["id"] for t in r.json()["items"]] == [tasks[1]["id"]]

    # overdue = due in the past and not completed: only the past task qualifies.
    r = await client.get(
        "/api/tasks",
        params={"project_id": project["id"], "overdue": True},
        headers=alice["headers"],
    )
    assert [t["id"] for t in r.json()["items"]] == [tasks[0]["id"]]


async def test_task_tag_filter(client: AsyncClient):
    alice, project, tasks = await _seed(client)
    r = await client.get(
        "/api/tasks",
        params={"project_id": project["id"], "tag": "alpha"},
        headers=alice["headers"],
    )
    assert [t["id"] for t in r.json()["items"]] == [tasks[0]["id"]]


async def test_project_list_filters(client: AsyncClient):
    alice, project, _tasks = await _seed(client)
    urgent = await make_project(client, alice["headers"], "Urgent One", priority="urgent")

    r = await client.get("/api/projects", params={"priority": "urgent"}, headers=alice["headers"])
    assert r.status_code == 200, r.text
    assert {p["id"] for p in r.json()["items"]} == {urgent["id"]}

    r = await client.get("/api/projects", params={"priority": "bogus"}, headers=alice["headers"])
    assert r.status_code == 422

    r = await client.get("/api/projects", params={"q": "filter garden"}, headers=alice["headers"])
    assert {p["id"] for p in r.json()["items"]} == {project["id"]}


async def test_health_endpoint(client: AsyncClient):
    r = await client.get("/api/health")
    assert r.status_code == 200
    assert r.json() == {"ok": True}


async def test_security_headers_present(client: AsyncClient):
    r = await client.get("/api/health")
    headers = {k.lower(): v for k, v in r.headers.items()}
    assert headers["x-content-type-options"] == "nosniff"
    assert headers["x-frame-options"] == "DENY"
    assert headers["referrer-policy"] == "no-referrer"
    assert headers["content-security-policy"].startswith("default-src 'none'")
    assert headers["cache-control"] == "no-store"