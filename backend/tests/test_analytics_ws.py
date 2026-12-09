"""Analytics payload shapes + SQL aggregation paths + WS fan-out.

The SQL-aggregation tests (IMPROVEMENT_PLAN 4.2) mix API-level shape checks
with repository-level checks that insert rows directly (backdated
``completed_at`` values are not reachable through the API) and a
Postgres-dialect compilation check for the date_trunc/extract expressions.
"""
import asyncio
from datetime import datetime, time, timedelta

import pytest
from conftest import add_member, make_project, make_task, register_user
from sqlalchemy import func, literal, select
from sqlalchemy.dialects import postgresql
from sqlalchemy.ext.asyncio import async_sessionmaker

from app.core.security import utcnow
from app.models import Task
from app.repositories import analytics_repo
from app.services.analytics_service import _week_buckets, _week_start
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


# --- SQL aggregation paths (IMPROVEMENT_PLAN 4.2) -------------------------


async def test_analytics_overview_mixed_statuses(client):
    """Mixed statuses, unassigned tasks, overdue + upcoming window edges."""
    owner = await register_user(client, "mix-owner@example.test")
    member = await register_user(client, "mix-member@example.test")
    project = await make_project(client, owner["headers"])
    await add_member(client, owner["headers"], project["id"], member["user"]["email"])

    today = utcnow().date()
    yesterday = today - timedelta(days=1)
    hdr = owner["headers"]
    for title, status in (("b", "backlog"), ("p", "in_progress"), ("r", "in_review")):
        await make_task(client, hdr, project["id"], title=title, status=status)
    # Overdue: past due date, not completed.
    await make_task(client, hdr, project["id"], title="late", status="todo",
                    due_date=yesterday.isoformat())
    # Completed tasks (create sets completed_at -> last-7-days counters).
    await make_task(client, hdr, project["id"], title="d1", status="completed",
                    assigned_user_id=member["user"]["id"])
    await make_task(client, hdr, project["id"], title="d2", status="completed")
    # Upcoming window: today and +3 are inside, +8 is outside; the completed
    # task with a due date today must not appear.
    await make_task(client, hdr, project["id"], title="due-today", status="todo",
                    due_date=today.isoformat(), assigned_user_id=member["user"]["id"])
    await make_task(client, hdr, project["id"], title="due-plus3", status="todo",
                    due_date=(today + timedelta(days=3)).isoformat())
    await make_task(client, hdr, project["id"], title="due-plus8", status="todo",
                    due_date=(today + timedelta(days=8)).isoformat())
    await make_task(client, hdr, project["id"], title="done-due", status="completed",
                    due_date=today.isoformat())

    body = (await client.get("/api/analytics/overview", headers=hdr)).json()
    assert body["total_projects"] == 1
    assert body["completed_tasks"] == 3
    assert body["active_tasks"] == 7
    assert body["overdue_tasks"] == 1
    assert body["completion_rate"] == round(3 / 10, 2)
    assert body["tasks_completed_last_7_days"] == 3
    assert body["tasks_completed_last_30_days"] == 3
    assert body["avg_completion_hours"] >= 0.0

    ups = body["upcoming_deadlines"]
    assert [u["title"] for u in ups] == ["due-today", "due-plus3"]
    assert ups[0]["assignee"] == {
        "id": member["user"]["id"],
        "username": member["user"]["username"],
        "avatar_url": member["user"]["avatar_url"],
    }
    assert ups[1]["assignee"] is None
    assert ups[0]["project_id"] == project["id"]
    assert ups[0]["project_name"] == project["name"]
    assert ups[0]["due_date"] == today.isoformat()


async def test_analytics_empty_project_zeroes(client):
    """A project with no tasks must not divide by zero anywhere."""
    owner = await register_user(client, "empty@example.test")
    await make_project(client, owner["headers"])
    hdr = owner["headers"]

    overview = (await client.get("/api/analytics/overview", headers=hdr)).json()
    assert overview["total_projects"] == 1
    assert overview["active_tasks"] == 0
    assert overview["completed_tasks"] == 0
    assert overview["overdue_tasks"] == 0
    assert overview["completion_rate"] == 0.0
    assert overview["avg_completion_hours"] == 0.0
    assert overview["upcoming_deadlines"] == []

    tasks = (await client.get("/api/analytics/tasks", headers=hdr)).json()
    assert tasks["overdue_percentage"] == 0.0
    assert tasks["avg_completion_hours"] == 0.0
    assert len(tasks["completed_per_week"]) == 12
    assert all(row["count"] == 0 for row in tasks["completed_per_week"])
    assert {row["status"]: row["count"] for row in tasks["created_per_status"]} == {
        "backlog": 0, "todo": 0, "in_progress": 0, "in_review": 0, "completed": 0
    }

    projects = (await client.get("/api/analytics/projects", headers=hdr)).json()
    assert len(projects["items"]) == 1
    row = projects["items"][0]
    assert row["total_tasks"] == 0
    assert row["completed_tasks"] == 0
    assert row["completion_percentage"] == 0.0
    assert row["overdue_percentage"] == 0.0

    team = (await client.get("/api/analytics/team", headers=hdr)).json()
    assert len(team["members"]) == 1
    assert team["members"][0]["tasks_assigned"] == 0
    assert team["members"][0]["avg_completion_hours"] == 0.0
    assert team["team_avg_completion_hours"] == 0.0
    assert len(team["completed_per_user_per_week"]) == 12
    assert all(entry["per_user"] == {} for entry in team["completed_per_user_per_week"])


async def test_analytics_no_projects(client):
    """A user with no projects gets zeroed/empty payloads on all endpoints."""
    user = await register_user(client, "noproj@example.test")
    hdr = user["headers"]

    overview = (await client.get("/api/analytics/overview", headers=hdr)).json()
    assert overview["total_projects"] == 0
    assert overview["completion_rate"] == 0.0
    assert overview["avg_completion_hours"] == 0.0
    assert overview["upcoming_deadlines"] == []

    tasks = (await client.get("/api/analytics/tasks", headers=hdr)).json()
    assert tasks["overdue_percentage"] == 0.0
    assert sum(row["count"] for row in tasks["completed_per_week"]) == 0

    assert (await client.get("/api/analytics/projects", headers=hdr)).json()["items"] == []

    team = (await client.get("/api/analytics/team", headers=hdr)).json()
    assert team == {
        "members": [],
        "team_avg_completion_hours": 0.0,
        "completed_per_user_per_week": [],
    }


async def test_analytics_archived_project_excluded(client):
    """Archived projects stay excluded from every analytics endpoint."""
    owner = await register_user(client, "arch-owner@example.test")
    hdr = owner["headers"]
    keep = await make_project(client, hdr, "Keep")
    gone = await make_project(client, hdr, "Gone")
    await make_task(client, hdr, keep["id"], title="k1", status="completed")
    await make_task(client, hdr, gone["id"], title="g1", status="completed")
    await make_task(client, hdr, gone["id"], title="g2", status="todo")
    resp = await client.post(f"/api/projects/{gone['id']}/archive",
                             json={"archived": True}, headers=hdr)
    assert resp.status_code == 200

    overview = (await client.get("/api/analytics/overview", headers=hdr)).json()
    assert overview["total_projects"] == 1
    assert overview["completed_tasks"] == 1

    items = (await client.get("/api/analytics/projects", headers=hdr)).json()["items"]
    assert [row["project_id"] for row in items] == [keep["id"]]

    team = (await client.get("/api/analytics/team", headers=hdr)).json()
    owner_row = next(m for m in team["members"] if m["user_id"] == owner["user"]["id"])
    assert owner_row["tasks_assigned"] == 0  # archived project's tasks not counted


async def test_analytics_team_member_rollup_and_ordering(client):
    """Per-member roll-up comes from the grouped pass; ordering preserved."""
    owner = await register_user(client, "roll-owner@example.test")
    member = await register_user(client, "roll-member@example.test")
    project = await make_project(client, owner["headers"])
    await add_member(client, owner["headers"], project["id"], member["user"]["email"])
    hdr = owner["headers"]
    today = utcnow().date()

    # Member: 2 completed. Owner: 1 completed + 1 overdue assigned task.
    for _ in range(2):
        await make_task(client, hdr, project["id"], title="m", status="completed",
                        assigned_user_id=member["user"]["id"])
    await make_task(client, hdr, project["id"], title="o1", status="completed",
                    assigned_user_id=owner["user"]["id"])
    await make_task(client, hdr, project["id"], title="o2", status="todo",
                    assigned_user_id=owner["user"]["id"],
                    due_date=(today - timedelta(days=1)).isoformat())

    body = (await client.get("/api/analytics/team", headers=hdr)).json()
    members = body["members"]
    # Sorted by (-tasks_completed, user_id): member (2) before owner (1).
    assert members[0]["user_id"] == member["user"]["id"]
    assert members[0]["tasks_assigned"] == 2
    assert members[0]["tasks_completed"] == 2
    assert members[0]["overdue"] == 0
    assert members[1]["user_id"] == owner["user"]["id"]
    assert members[1]["tasks_assigned"] == 2
    assert members[1]["tasks_completed"] == 1
    assert members[1]["overdue"] == 1
    assert body["team_avg_completion_hours"] >= 0.0

    weekly = body["completed_per_user_per_week"]
    assert len(weekly) == 12
    assert weekly[-1]["per_user"] == {
        str(member["user"]["id"]): 2,
        str(owner["user"]["id"]): 1,
    }
    assert all(entry["per_user"] == {} for entry in weekly[:-1])


async def _add_task(session, **fields):
    defaults = dict(project_id=777, title="t", status="todo", priority="medium",
                    position=0.0)
    session.add(Task(**(defaults | fields)))


async def test_week_start_expr_matches_python_on_sqlite(engine):
    """The SQLite week-bucket expression equals the old Python _week_start."""
    factory = async_sessionmaker(engine, expire_on_commit=False)
    today = utcnow().date()
    async with factory() as session:
        for i in range(90):
            day = today - timedelta(days=i)
            for clock in (time(0, 0), time(12, 30), time(23, 59, 59)):
                stamp = datetime.combine(day, clock)
                row = (
                    await session.execute(
                        select(analytics_repo._week_start(
                            literal(stamp.isoformat(sep=" ", timespec="seconds")),
                            "sqlite",
                        ))
                    )
                ).scalar_one()
                assert analytics_repo._as_date(row) == _week_start(day)


async def test_completed_per_week_backdated_buckets(engine):
    """Week boundaries: inside window counted, outside excluded, in SQL."""
    factory = async_sessionmaker(engine, expire_on_commit=False)
    today = utcnow().date()
    weeks = _week_buckets(today)
    first, last = weeks[0], weeks[-1]
    now = utcnow().replace(microsecond=0)

    async with factory() as session:
        # Inside the window (this week).
        await _add_task(session, status="completed", completed_at=now)
        # Boundary: exactly the first bucket's Monday 00:00 -> counted.
        await _add_task(session, status="completed",
                        completed_at=datetime.combine(last, time(0, 0)))
        # Sunday of the previous week -> Monday bucket is weeks[-2].
        await _add_task(session, status="completed",
                        completed_at=datetime.combine(last - timedelta(days=1),
                                                      time(23, 59)))
        # Before the window -> excluded.
        await _add_task(session, status="completed",
                        completed_at=datetime.combine(first - timedelta(days=2),
                                                      time(12, 0)))
        # Non-completed rows never count, even with a completed_at set.
        await _add_task(session, status="todo", completed_at=now)
        await session.commit()

        result = await analytics_repo.completed_per_week(session, [777], first, last)

    assert result == {
        # `now` and the Monday-00:00 boundary task land in the same bucket
        # (this week's Monday == weeks[-1] == `last`).
        last: 2,
        last - timedelta(days=7): 1,  # previous week's Sunday
    }


async def test_team_rollup_and_avg_hours_in_sql(engine):
    """One GROUP BY pass replaces the per-member scans; unassigned tasks
    only feed the team-wide average (matching the old Python behavior)."""
    factory = async_sessionmaker(engine, expire_on_commit=False)
    today = utcnow().date()
    now = utcnow().replace(microsecond=0)

    async with factory() as session:
        await _add_task(session, assigned_user_id=101, status="completed",
                        completed_at=now, created_at=now - timedelta(hours=2))
        await _add_task(session, assigned_user_id=101, status="todo",
                        due_date=today - timedelta(days=1))
        await _add_task(session, assigned_user_id=101, status="backlog")
        await _add_task(session, assigned_user_id=102, status="completed",
                        completed_at=now, created_at=now - timedelta(hours=4))
        # Unassigned: counts toward team avg only.
        await _add_task(session, assigned_user_id=None, status="completed",
                        completed_at=now, created_at=now - timedelta(hours=6))
        await session.commit()

        rollup = await analytics_repo.team_user_rollup(session, [777], today)
        assert rollup[101]["assigned"] == 3
        assert rollup[101]["completed"] == 1
        assert rollup[101]["overdue"] == 1
        assert rollup[101]["avg_hours"] == pytest.approx(2.0, abs=1e-6)
        assert rollup[102]["assigned"] == 1
        assert rollup[102]["completed"] == 1
        assert rollup[102]["avg_hours"] == pytest.approx(4.0, abs=1e-6)

        team_avg = await analytics_repo.avg_completion_hours(session, [777])
        assert team_avg == pytest.approx(4.0, abs=1e-6)  # (2 + 4 + 6) / 3

        weeks = _week_buckets(today)
        weekly = await analytics_repo.team_weekly(session, [777], weeks[0], weeks[-1])
        assert weekly == {101: {_week_start(today): 1}, 102: {_week_start(today): 1}}


def test_postgres_dialect_expressions_compile():
    """The Postgres branches (date_trunc / extract) produce valid SQL."""
    week = analytics_repo._week_start(Task.completed_at, "postgresql")
    hours = analytics_repo._hours_delta("postgresql")
    stmt = (
        select(func.count(Task.id))
        .select_from(Task)
        .where(week.is_not(None), hours >= 0)
        .group_by(week)
    )
    sql = str(stmt.compile(dialect=postgresql.dialect()))
    assert "date_trunc" in sql
    assert "extract" in sql.lower()
    assert "epoch" in sql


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
