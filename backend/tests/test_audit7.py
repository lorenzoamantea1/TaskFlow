"""audit-7 security batch regressions.

Covers the hardening items from the adversarial security review:
- F1 request-body cap (test lives in test_attachments.py next to the upload
  suite: ``test_oversized_body_capped_before_parsing``)
- F4 description caps (64 KiB on task/project/team descriptions)
- F6 read rate limiting (per-user GET bucket)
- F3a login timing equalization (behavioural: unknown email still 401s with
  the same detail; the dummy-bcrypt path is exercised by every unknown-login
  test in the suite)
"""
from __future__ import annotations

from conftest import make_project, register_user
from httpx import AsyncClient

from app.core.config import settings
from app.middleware import rate_limit

# ---------------------------------------------------------------------------
# F4 — description caps
# ---------------------------------------------------------------------------

async def test_task_description_capped_at_64k(client: AsyncClient):
    alice = await register_user(client, "desc-alice@test.dev", username="desalice")
    project = await make_project(client, alice["headers"], name="DescCap")

    too_big = "x" * 65_537
    resp = await client.post(
        "/api/tasks",
        json={"project_id": project["id"], "title": "big", "description": too_big},
        headers=alice["headers"],
    )
    assert resp.status_code == 422

    ok = await client.post(
        "/api/tasks",
        json={"project_id": project["id"], "title": "big", "description": "x" * 65_536},
        headers=alice["headers"],
    )
    assert ok.status_code == 201


async def test_project_and_team_description_capped(client: AsyncClient):
    alice = await register_user(client, "desc-bob@test.dev", username="descbob")
    too_big = "y" * 65_537

    resp = await client.post(
        "/api/projects", json={"name": "Proj", "description": too_big}, headers=alice["headers"]
    )
    assert resp.status_code == 422

    resp = await client.post(
        "/api/teams", json={"name": "Team", "description": too_big}, headers=alice["headers"]
    )
    assert resp.status_code == 422


# ---------------------------------------------------------------------------
# F6 — read rate limiting
# ---------------------------------------------------------------------------

async def test_read_rate_limit_returns_429(client: AsyncClient, monkeypatch):
    rate_limit._buckets.clear()
    monkeypatch.setattr(settings, "RATE_LIMIT_READ_PER_MIN", 2)
    try:
        # Unauthenticated GETs still pass through the middleware (keyed by
        # client IP); the handler's 401 proves requests 1-2 were allowed,
        # request 3 must be cut off by the bucket.
        first = await client.get("/api/projects")
        second = await client.get("/api/projects")
        assert first.status_code == 401
        assert second.status_code == 401
        third = await client.get("/api/projects")
        assert third.status_code == 429
        assert "rate limit" in third.json()["detail"].lower()
    finally:
        rate_limit._buckets.clear()
        monkeypatch.undo()


async def test_health_endpoint_exempt_from_read_limit(client: AsyncClient, monkeypatch):
    rate_limit._buckets.clear()
    monkeypatch.setattr(settings, "RATE_LIMIT_READ_PER_MIN", 1)
    try:
        for _ in range(5):
            resp = await client.get("/api/health")
            assert resp.status_code == 200
    finally:
        rate_limit._buckets.clear()
        monkeypatch.undo()