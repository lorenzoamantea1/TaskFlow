"""GET /api/notifications `type` filter (Batch 6).

Optional comma-separated csv of notification types, validated against the
NotificationType enum (unknown -> 422), combinable with unread_only. The
pagination envelope and the unread_count semantics are unchanged:
unread_count stays the user's total unread count regardless of filters.
"""
from __future__ import annotations

from conftest import register_user
from sqlalchemy.ext.asyncio import async_sessionmaker

from app.models import Notification


async def _seed(engine, user_id: int, specs: list[tuple[str, bool]]) -> None:
    """Insert notifications (type, is_read) directly for the user."""
    factory = async_sessionmaker(engine, expire_on_commit=False)
    async with factory() as session:
        for ntype, is_read in specs:
            session.add(
                Notification(
                    user_id=user_id, type=ntype, title="t", message="m", is_read=is_read
                )
            )
        await session.commit()


async def test_type_filter_csv(client, engine):
    user = await register_user(client, "nf-alice@example.test")
    uid = user["user"]["id"]
    await _seed(
        engine,
        uid,
        [("comment", False), ("mention", False), ("assignment", False), ("invitation", True)],
    )

    resp = await client.get(
        "/api/notifications", params={"type": "comment,mention"}, headers=user["headers"]
    )
    assert resp.status_code == 200, resp.text
    out = resp.json()
    assert {n["type"] for n in out["items"]} == {"comment", "mention"}
    assert out["total"] == 2
    # Envelope keys unchanged; unread_count is the user's TOTAL unread count
    # (3 here), not filtered by type.
    assert out["unread_count"] == 3
    assert set(out) == {"items", "total", "page", "page_size", "unread_count"}

    # Single value works too.
    one = await client.get("/api/notifications", params={"type": "mention"},
                           headers=user["headers"])
    assert [n["type"] for n in one.json()["items"]] == ["mention"]

    # Duplicated values are deduplicated server-side.
    dup = await client.get("/api/notifications", params={"type": "comment,comment"},
                           headers=user["headers"])
    assert dup.json()["total"] == 1


async def test_type_filter_without_param_returns_everything(client, engine):
    user = await register_user(client, "nf-bob@example.test")
    await _seed(engine, user["user"]["id"], [("comment", False), ("assignment", False)])
    resp = await client.get("/api/notifications", headers=user["headers"])
    assert resp.json()["total"] == 2


async def test_unknown_type_returns_422(client, engine):
    user = await register_user(client, "nf-carol@example.test")
    await _seed(engine, user["user"]["id"], [("comment", False)])
    for bad in ("bogus", "comment,bogus", "COMMENT"):
        resp = await client.get("/api/notifications", params={"type": bad},
                                headers=user["headers"])
        assert resp.status_code == 422, bad

    # An empty value means "no filter" (unified with the task status/priority
    # filters via parse_csv_enum), not a client error.
    empty = await client.get("/api/notifications", params={"type": ""},
                             headers=user["headers"])
    assert empty.status_code == 200
    assert empty.json()["total"] == 1


async def test_type_filter_combines_with_unread_only(client, engine):
    user = await register_user(client, "nf-dave@example.test")
    uid = user["user"]["id"]
    await _seed(
        engine,
        uid,
        [
            ("comment", False),  # unread comment -> shown
            ("comment", True),   # read comment -> hidden by unread_only
            ("mention", False),  # unread but filtered out by type
            ("assignment", True),
        ],
    )
    resp = await client.get(
        "/api/notifications",
        params={"type": "comment", "unread_only": "true"},
        headers=user["headers"],
    )
    assert resp.status_code == 200, resp.text
    out = resp.json()
    assert out["total"] == 1
    assert all(n["type"] == "comment" and n["is_read"] is False for n in out["items"])
    # unread_count stays unfiltered: unread comment + unread mention.
    assert out["unread_count"] == 2


async def test_type_filter_is_per_user(client, engine):
    alice = await register_user(client, "nf-eve@example.test")
    bob = await register_user(client, "nf-mallory@example.test")
    await _seed(engine, alice["user"]["id"], [("comment", False)])
    await _seed(engine, bob["user"]["id"], [("mention", False)])
    resp = await client.get("/api/notifications", params={"type": "comment"},
                            headers=alice["headers"])
    assert resp.json()["total"] == 1
    resp = await client.get("/api/notifications", params={"type": "comment"},
                            headers=bob["headers"])
    assert resp.json()["total"] == 0
