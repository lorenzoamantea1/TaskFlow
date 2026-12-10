"""Global tag listing (Batch 6) and the tag upsert race fix."""
from conftest import add_member, make_project, make_task, register_user
from sqlalchemy.ext.asyncio import async_sessionmaker

from app.models import Tag
from app.repositories import tag_repo


async def test_global_tags_scoped_to_accessible_projects(client):
    owner = await register_user(client, "gtag-owner@example.test")
    project_a = await make_project(client, owner["headers"], "Proj A")
    project_b = await make_project(client, owner["headers"], "Proj B")
    await make_task(client, owner["headers"], project_a["id"], title="a1",
                    tags=["alpha", "shared"])
    await make_task(client, owner["headers"], project_b["id"], title="b1",
                    tags=["beta", "shared"])

    # No accessible projects -> empty listing.
    outsider = await register_user(client, "gtag-out@example.test")
    resp = await client.get("/api/tags", headers=outsider["headers"])
    assert resp.status_code == 200
    assert resp.json()["items"] == []

    # Member of A only sees A's tags ("shared" appears once, deduped by name).
    member = await register_user(client, "gtag-mem@example.test")
    await add_member(client, owner["headers"], project_a["id"], "gtag-mem@example.test")
    resp = await client.get("/api/tags", headers=member["headers"])
    assert resp.status_code == 200
    assert [t["name"] for t in resp.json()["items"]] == ["alpha", "shared"]

    # The owner of both projects sees the union.
    resp = await client.get("/api/tags", headers=owner["headers"])
    assert [t["name"] for t in resp.json()["items"]] == ["alpha", "beta", "shared"]

    # Anonymous callers are rejected.
    assert (await client.get("/api/tags")).status_code == 401


async def test_global_tags_project_id_scoping(client):
    owner = await register_user(client, "gtag2-owner@example.test")
    project_a = await make_project(client, owner["headers"], "Proj A")
    project_b = await make_project(client, owner["headers"], "Proj B")
    await make_task(client, owner["headers"], project_a["id"], title="a1", tags=["alpha"])
    await make_task(client, owner["headers"], project_b["id"], title="b1", tags=["beta"])

    member = await register_user(client, "gtag2-mem@example.test")
    await add_member(client, owner["headers"], project_a["id"], "gtag2-mem@example.test")

    # Scoped to an accessible project.
    resp = await client.get("/api/tags", params={"project_id": project_a["id"]},
                            headers=member["headers"])
    assert resp.status_code == 200
    assert [t["name"] for t in resp.json()["items"]] == ["alpha"]

    # project_id the caller cannot access -> 403.
    resp = await client.get("/api/tags", params={"project_id": project_b["id"]},
                            headers=member["headers"])
    assert resp.status_code == 403

    # Unknown project -> 404.
    resp = await client.get("/api/tags", params={"project_id": 999999},
                            headers=owner["headers"])
    assert resp.status_code == 404


async def test_tag_creation_with_preinserted_name_does_not_409(client, engine):
    """Race simulation: a tag row already exists (as if a concurrent creator
    won the insert race), then a task is created referencing that name.

    Before the fix the check-then-insert could surface the unique-constraint
    violation as a generic 409; the upsert must adopt the existing row.
    """
    owner = await register_user(client, "gtag3-owner@example.test")
    project = await make_project(client, owner["headers"])

    # Pre-insert the tag directly in the DB (bypassing the API).
    async with engine.begin() as conn:
        await conn.run_sync(
            lambda sync_conn: sync_conn.execute(Tag.__table__.insert().values(name="racytag"))
        )

    resp = await client.post(
        "/api/tasks",
        json={"project_id": project["id"], "title": "Race", "tags": ["racytag"]},
        headers=owner["headers"],
    )
    assert resp.status_code == 201, resp.text
    assert resp.json()["tags"] == ["racytag"]

    # No duplicate tag row was created.
    resp = await client.get(f"/api/projects/{project['id']}/tags", headers=owner["headers"])
    assert [t["name"] for t in resp.json()["items"]] == ["racytag"]


async def test_tag_insert_conflict_is_suppressed_at_repo_level(engine):
    """Direct exercise of the ON CONFLICT DO NOTHING path: inserting a tag
    whose name already exists must not raise — the existing row is adopted."""
    session_factory = async_sessionmaker(engine, expire_on_commit=False)
    async with session_factory() as session:
        existing = Tag(name="conflictag")
        session.add(existing)
        await session.flush()

        tag = await tag_repo._insert_tag_ignore_conflict(session, "conflictag")
        assert tag.id == existing.id

        # And the plain repo entry point resolves an existing name the same
        # way, without creating a second row.
        tags = await tag_repo.get_or_create_tags(session, ["conflictag", "  ", " brandnew "])
        assert [t.name for t in tags] == ["conflictag", "brandnew"]
        await session.commit()