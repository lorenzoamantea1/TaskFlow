"""Batch 4 (IMPROVEMENT_PLAN 4.3 + 4.5): teams-list batching and search.

4.3 — GET /api/teams must build a whole page with ONE grouped member query
instead of one team_members query per team.
4.5 — task search: PostgreSQL uses the generated tsvector column (FTS),
SQLite keeps the LIKE fallback. The tests here cover the SQLite path and the
shape of the generated PostgreSQL SQL; the FTS path itself is exercised
against a real PostgreSQL database (see migration a7c2e9f41b83).
"""
from __future__ import annotations

from typing import Any

import pytest
from conftest import make_project, make_task, register_user
from sqlalchemy import event, select
from sqlalchemy.dialects import postgresql
from sqlalchemy.ext.asyncio import async_sessionmaker, create_async_engine
from sqlalchemy.pool import StaticPool

from app.models import Base, Task, Team, TeamMember, User
from app.repositories import task_repo
from app.services import team_service

# ---------------------------------------------------------------------------
# 4.3 — teams list batching
# ---------------------------------------------------------------------------


@pytest.fixture()
async def seeded_teams_engine():
    eng = create_async_engine(
        "sqlite+aiosqlite://",
        poolclass=StaticPool,
        connect_args={"check_same_thread": False},
    )
    async with eng.begin() as conn:
        await conn.run_sync(Base.metadata.create_all)
    Session = async_sessionmaker(eng, expire_on_commit=False)
    async with Session() as session:
        users = [
            User(username=f"u{i}", email=f"u{i}@example.test", password_hash="x")
            for i in range(4)
        ]
        session.add_all(users)
        await session.flush()
        teams: list[Team] = []
        for t in range(5):
            team = Team(name=f"Team {t}", owner_id=users[0].id)
            session.add(team)
            await session.flush()
            teams.append(team)
            # every team gets an owner row plus a varying number of members
            session.add(TeamMember(team_id=team.id, user_id=users[0].id, role="owner"))
            for u in users[1 : 1 + (t % 4)]:
                session.add(TeamMember(team_id=team.id, user_id=u.id, role="member"))
        await session.commit()
        team_objs = list((await session.execute(select(Team))).scalars().all())
    yield eng, Session, team_objs
    await eng.dispose()


async def test_build_team_outs_uses_single_member_query(seeded_teams_engine):
    """N+1 regression: 5 teams must cost exactly ONE team_members query."""
    eng, Session, teams = seeded_teams_engine
    statements: list[str] = []

    def _capture(conn, cursor, statement, parameters, context, executemany):
        statements.append(statement)

    event.listen(eng.sync_engine, "before_cursor_execute", _capture)
    try:
        async with Session() as session:
            outs = await team_service.build_team_outs(session, teams)
    finally:
        event.remove(eng.sync_engine, "before_cursor_execute", _capture)

    member_queries = [s for s in statements if "team_members" in s]
    assert len(member_queries) == 1, (
        f"expected 1 grouped member query, got {len(member_queries)}: {member_queries}"
    )
    assert len(outs) == len(teams)


async def test_build_team_outs_matches_single_team_shape(seeded_teams_engine):
    """Batched output must be identical to the per-team build_team_out shape."""
    eng, Session, teams = seeded_teams_engine
    async with Session() as session:
        batched = await team_service.build_team_outs(session, teams)
        singles = [await team_service.build_team_out(session, t) for t in teams]
    assert batched == singles
    expected_keys = {"id", "name", "description", "owner_id", "created_at", "members"}
    member_keys = {"user_id", "username", "email", "avatar_url", "role", "joined_at"}
    for out in batched:
        assert set(out) == expected_keys
        for m in out["members"]:
            assert set(m) == member_keys
    # member ordering follows team_members.id (insertion order), owner first
    assert all(out["members"][0]["role"] == "owner" for out in batched)


async def test_teams_list_endpoint_shape(client):
    """GET /api/teams still returns the documented envelope + member rows."""
    owner = await register_user(client, "b4-owner@example.test")
    mate = await register_user(client, "b4-mate@example.test")
    created = await client.post(
        "/api/teams",
        json={"name": "Batch", "members": [{"email": mate["user"]["email"], "role": "member"}]},
        headers=owner["headers"],
    )
    assert created.status_code == 201, created.text
    resp = await client.get("/api/teams", headers=owner["headers"])
    assert resp.status_code == 200
    body: dict[str, Any] = resp.json()
    assert set(body) == {"items", "total", "page", "page_size"}
    team = next(t for t in body["items"] if t["id"] == created.json()["id"])
    assert {m["email"] for m in team["members"]} == {
        owner["user"]["email"],
        mate["user"]["email"],
    }


# ---------------------------------------------------------------------------
# 4.5 — search: SQLite LIKE fallback + PostgreSQL FTS SQL shape
# ---------------------------------------------------------------------------


async def test_search_like_path_on_sqlite(client):
    """The LIKE fallback still finds title and description matches."""
    user = await register_user(client, "b4-search@example.test")
    project = await make_project(client, user["headers"], name="Searchable")
    await make_task(client, user["headers"], project_id=project["id"], title="Fix login bug")
    await make_task(
        client,
        user["headers"],
        project_id=project["id"],
        title="Polish sidebar",
        description="The auth crash only happens on Safari",
    )
    await make_task(client, user["headers"], project_id=project["id"], title="Unrelated chore")

    by_title = await client.get("/api/tasks", params={"q": "login"}, headers=user["headers"])
    assert by_title.status_code == 200
    assert [t["title"] for t in by_title.json()["items"]] == ["Fix login bug"]

    by_description = await client.get(
        "/api/tasks", params={"q": "safari"}, headers=user["headers"]
    )
    assert [t["title"] for t in by_description.json()["items"]] == ["Polish sidebar"]

    none = await client.get("/api/tasks", params={"q": "zzz-no-match"}, headers=user["headers"])
    assert none.json()["items"] == []
    assert none.json()["total"] == 0

    # Wildcard safety: a literal '%' must not match everything (escaped LIKE).
    wild = await client.get("/api/tasks", params={"q": "%"}, headers=user["headers"])
    assert wild.status_code == 200
    assert wild.json()["items"] == []


def test_apply_filters_postgresql_uses_fts_sql():
    """On PostgreSQL the q filter must compile to tsvector @@ websearch_to_tsquery."""
    stmt = task_repo._apply_filters(
        select(Task).where(Task.id == 1), {"q": "hello world"}, "postgresql"
    )
    sql = str(stmt.compile(dialect=postgresql.dialect(), compile_kwargs={"literal_binds": False}))
    assert "search_vector @@ websearch_to_tsquery('english'" in sql
    assert "LIKE" not in sql.upper()


def test_apply_filters_sqlite_keeps_like_path():
    """On SQLite the q filter must stay on the escaped LIKE fallback."""
    stmt = task_repo._apply_filters(
        select(Task).where(Task.id == 1), {"q": "hello world"}, "sqlite"
    )
    sql = str(stmt.compile())
    assert "LIKE" in sql.upper()
    assert "search_vector" not in sql


def test_fts_rank_fragment_shape():
    from app.repositories import _search

    rank = _search.fts_rank("demo query")
    compiled = str(rank.compile())
    assert compiled.startswith("ts_rank(search_vector, websearch_to_tsquery('english'")
    assert compiled.endswith(") DESC")
    assert rank.compile().params.get("fts_q") == "demo query"