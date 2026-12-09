"""Kanban position semantics (IMPROVEMENT_PLAN 4.4).

Covers the server-side position recompute, renormalization and create-position
assignment. NOTE on concurrency: true cross-session concurrency cannot be
exercised on SQLite — it has no advisory locks (the lock path is gated to the
PostgreSQL dialect and is a no-op elsewhere) and serializes writers anyway.
Instead we verify (a) the advisory-lock SQL compiles against the Postgres
dialect and (b) sequential creates never collide; the lock itself is verified
manually against a real PostgreSQL stack.
"""
import pytest
from conftest import make_project, make_task, register_user
from sqlalchemy import update
from sqlalchemy.dialects import postgresql
from sqlalchemy.ext.asyncio import async_sessionmaker

from app.models import Task
from app.repositories import task_repo


async def _board(client, headers, project_id) -> list[dict]:
    resp = await client.get(f"/api/projects/{project_id}/tasks", headers=headers)
    assert resp.status_code == 200
    return resp.json()["items"]


async def test_move_recomputes_position_between_real_neighbours(client):
    owner = await register_user(client, "pos-nb@example.test")
    project = await make_project(client, owner["headers"])
    t1 = await make_task(client, owner["headers"], project["id"], title="A", status="todo")
    t2 = await make_task(client, owner["headers"], project["id"], title="B", status="todo")
    t3 = await make_task(client, owner["headers"], project["id"], title="C", status="todo")
    # Fresh column: 1000 / 2000 / 3000.
    assert (t1["position"], t2["position"], t3["position"]) == (1000.0, 2000.0, 3000.0)

    mover = await make_task(client, owner["headers"], project["id"],
                            title="Mover", status="in_progress")
    assert mover["position"] == 1000.0

    # Hint 2500 falls between B(2000) and C(3000): the server persists the
    # midpoint of the *real* neighbours, and the other tasks keep positions.
    resp = await client.patch(f"/api/tasks/{mover['id']}/move",
                              json={"status": "todo", "position": 2500.0},
                              headers=owner["headers"])
    assert resp.status_code == 200
    assert resp.json()["position"] == 2500.0

    board = {t["id"]: t for t in await _board(client, owner["headers"], project["id"])}
    todo = sorted((t for t in board.values() if t["status"] == "todo"),
                  key=lambda t: (t["position"], t["id"]))
    assert [t["id"] for t in todo] == [t1["id"], t2["id"], mover["id"], t3["id"]]
    assert [t["position"] for t in todo] == [1000.0, 2000.0, 2500.0, 3000.0]


async def test_move_uses_real_neighbours_when_hint_is_stale(client):
    # A stale client hint far outside the column must still land on the
    # correct side: hints beyond the end append, hints below the first prepend.
    owner = await register_user(client, "pos-stale@example.test")
    project = await make_project(client, owner["headers"])
    t1 = await make_task(client, owner["headers"], project["id"], title="A", status="todo")
    t2 = await make_task(client, owner["headers"], project["id"], title="B", status="todo")
    mover = await make_task(client, owner["headers"], project["id"],
                            title="Mover", status="in_progress")

    resp = await client.patch(f"/api/tasks/{mover['id']}/move",
                              json={"status": "todo", "position": 999999.0},
                              headers=owner["headers"])
    assert resp.json()["position"] == t2["position"] + task_repo.POSITION_GAP

    resp = await client.patch(f"/api/tasks/{mover['id']}/move",
                              json={"status": "todo", "position": -5000.0},
                              headers=owner["headers"])
    assert resp.json()["position"] == t1["position"] - task_repo.POSITION_GAP

    board = {t["id"]: t for t in await _board(client, owner["headers"], project["id"])}
    todo = sorted((t for t in board.values() if t["status"] == "todo"),
                  key=lambda t: (t["position"], t["id"]))
    assert [t["id"] for t in todo] == [mover["id"], t1["id"], t2["id"]]


async def test_move_within_same_column_reorders(client):
    owner = await register_user(client, "pos-same@example.test")
    project = await make_project(client, owner["headers"])
    t1 = await make_task(client, owner["headers"], project["id"], title="A", status="todo")
    t2 = await make_task(client, owner["headers"], project["id"], title="B", status="todo")
    t3 = await make_task(client, owner["headers"], project["id"], title="C", status="todo")

    # Drag A between B and C within the same column (hint 2500).
    resp = await client.patch(f"/api/tasks/{t1['id']}/move",
                              json={"status": "todo", "position": 2500.0},
                              headers=owner["headers"])
    assert resp.status_code == 200
    assert resp.json()["position"] == 2500.0

    board = {t["id"]: t for t in await _board(client, owner["headers"], project["id"])}
    todo = sorted((t for t in board.values() if t["status"] == "todo"),
                  key=lambda t: (t["position"], t["id"]))
    assert [t["id"] for t in todo] == [t2["id"], t1["id"], t3["id"]]
    # Untouched neighbours keep their positions (no gratuitous renormalization).
    assert board[t2["id"]]["position"] == 2000.0
    assert board[t3["id"]]["position"] == 3000.0


async def test_renormalization_triggers_on_collapsed_gaps(client, engine):
    # Drive a column into float-collapse territory (gaps < POSITION_MIN_GAP),
    # then move a task in: the column is rewritten to evenly spaced integers
    # inside the same (locked) transaction before the insert position is
    # derived from the real neighbours.
    owner = await register_user(client, "pos-renorm@example.test")
    project = await make_project(client, owner["headers"])
    t1 = await make_task(client, owner["headers"], project["id"], title="A", status="todo")
    t2 = await make_task(client, owner["headers"], project["id"], title="B", status="todo")
    t3 = await make_task(client, owner["headers"], project["id"], title="C", status="todo")
    mover = await make_task(client, owner["headers"], project["id"],
                            title="Mover", status="in_progress")

    maker = async_sessionmaker(engine, expire_on_commit=False)
    async with maker() as session:
        # Simulate years of midpoint insertions: three near-equal positions.
        for task_id, pos in ((t1["id"], 1000.0), (t2["id"], 1000.0000004),
                             (t3["id"], 1000.0000008)):
            await session.execute(
                update(Task).where(Task.id == task_id).values(position=pos)
            )
        await session.commit()

    # Hint between the first two collapsed positions.
    resp = await client.patch(f"/api/tasks/{mover['id']}/move",
                              json={"status": "todo", "position": 1000.0000002},
                              headers=owner["headers"])
    assert resp.status_code == 200
    # Renormalized: A=1000, B=2000, C=3000; mover lands between A and B -> 1500.
    assert resp.json()["position"] == 1500.0

    board = {t["id"]: t for t in await _board(client, owner["headers"], project["id"])}
    todo = sorted((t for t in board.values() if t["status"] == "todo"),
                  key=lambda t: (t["position"], t["id"]))
    assert [t["id"] for t in todo] == [t1["id"], mover["id"], t2["id"], t3["id"]]
    assert [t["position"] for t in todo] == [1000.0, 1500.0, 2000.0, 3000.0]


async def test_create_positions_do_not_collide_sequentially(client):
    owner = await register_user(client, "pos-create@example.test")
    project = await make_project(client, owner["headers"])

    created = [
        await make_task(client, owner["headers"], project["id"], title=f"T{i}", status="todo")
        for i in range(3)
    ]
    positions = [t["position"] for t in created]
    assert positions == [1000.0, 2000.0, 3000.0]
    assert len(set(positions)) == 3

    # The old `1000 * count` scheme reused positions after deletions; appending
    # at max + gap must not.
    await client.delete(f"/api/tasks/{created[1]['id']}", headers=owner["headers"])
    after_delete = await make_task(client, owner["headers"], project["id"],
                                   title="T4", status="todo")
    assert after_delete["position"] == 4000.0

    # Other columns are independent.
    other = await make_task(client, owner["headers"], project["id"], title="O1",
                            status="in_progress")
    assert other["position"] == 1000.0

    board = await _board(client, owner["headers"], project["id"])
    todo_positions = sorted(t["position"] for t in board if t["status"] == "todo")
    assert todo_positions == [1000.0, 3000.0, 4000.0]
    assert len(set(todo_positions)) == len(todo_positions)


def test_advisory_lock_sql_compiles_on_postgres_dialect():
    # SQLite tests cannot exercise the lock (no advisory locks there), so we at
    # least pin the SQL shape the PostgreSQL path executes.
    stmt = task_repo.column_lock_statement("taskflow:task_position:7:todo")
    sql = str(stmt.compile(dialect=postgresql.dialect()))
    assert "pg_advisory_xact_lock(hashtext(" in sql

    # Lock keys are scoped per (project, status) — different columns never
    # contend, and the key is stable for the same column.
    assert task_repo._column_lock_key(7, "todo") == "taskflow:task_position:7:todo"
    assert task_repo._column_lock_key(7, "todo") != task_repo._column_lock_key(8, "todo")
    assert task_repo._column_lock_key(7, "todo") != task_repo._column_lock_key(7, "done")


@pytest.mark.parametrize("status", ["todo", "in_progress", "completed"])
async def test_lock_is_a_noop_on_sqlite(engine, status):
    # The move/create paths call lock_task_column unconditionally; on SQLite it
    # must be a silent no-op (documented limitation: real serialization only
    # exists on the PostgreSQL dialect).
    maker = async_sessionmaker(engine, expire_on_commit=False)
    async with maker() as session:
        await task_repo.lock_task_column(session, 1, status)