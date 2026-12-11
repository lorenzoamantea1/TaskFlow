"""audit-4 regression tests (B-P2-1 … B-P3-4).

One test per verified finding from the audit-4 backend review, kept in a
single file so the batch is easy to review as a unit.
"""
import io
import os
from datetime import timedelta

from conftest import make_project, make_task, register_user
from sqlalchemy import select, update
from sqlalchemy.ext.asyncio import async_sessionmaker

from app.core.config import settings
from app.core.security import utcnow
from app.models import Attachment, Notification, Project
from app.services.notification_scheduler import run_cleanup_job
from app.services.notification_service import scan_all_users
from app.services.ws_manager import MAX_SOCKETS_PER_USER, ConnectionManager

PNG_BYTES = (
    b"\x89PNG\r\n\x1a\n\x00\x00\x00\rIHDR\x00\x00\x00\x01\x00\x00\x00\x01\x08\x06"
    b"\x00\x00\x00\x1f\x15\xc4\x89\x00\x00\x00\nIDATx\x9cc\x00\x01\x00\x00\x05\x00"
    b"\x01\r\n-\xb4\x00\x00\x00\x00IEND\xaeB`\x82"
)


# --------------------------------------------------------------------------
# B-P2-1: duplicate tags in one request used to violate the (task_id, tag_id)
# PK and surface as a generic 409 on a perfectly valid request.
# --------------------------------------------------------------------------


async def test_duplicate_tags_are_deduped(client):
    owner = await register_user(client, "audit4-tags@example.test")
    project = await make_project(client, owner["headers"])

    task = await make_task(
        client, owner["headers"], project["id"], title="Dupes", tags=["bug", "bug"]
    )
    assert task["tags"] == ["bug"], task["tags"]

    # Case variants resolve to the same row — same guarantee.
    updated = await client.put(
        f"/api/tasks/{task['id']}",
        json={"tags": ["Bug", "bug"]},
        headers=owner["headers"],
    )
    assert updated.status_code == 200, updated.text
    assert updated.json()["tags"] == ["bug"]


async def test_tag_list_is_bounded(client):
    owner = await register_user(client, "audit4-tagcap@example.test")
    project = await make_project(client, owner["headers"])

    resp = await client.post(
        "/api/tasks",
        json={
            "project_id": project["id"],
            "title": "Flood",
            "tags": [f"t{i}" for i in range(51)],
        },
        headers=owner["headers"],
    )
    assert resp.status_code == 422, resp.text


# --------------------------------------------------------------------------
# B-P2-2: cascade deletes left attachment files orphaned on disk forever.
# --------------------------------------------------------------------------


async def _upload_and_get_path(client, owner, task_id, engine, tmp_path, monkeypatch):
    monkeypatch.setattr(settings, "MEDIA_DIR", str(tmp_path))
    resp = await client.post(
        f"/api/tasks/{task_id}/attachments",
        files={"file": ("pic.png", io.BytesIO(PNG_BYTES), "image/png")},
        headers=owner["headers"],
    )
    assert resp.status_code == 201, resp.text
    # The stored path is recorded on the row; grab it before the row dies.
    factory = async_sessionmaker(engine, expire_on_commit=False)
    async with factory() as session:
        row = (
            await session.execute(select(Attachment).where(Attachment.task_id == task_id))
        ).scalar_one()
        return row.file_path


async def test_task_delete_removes_attachment_files(client, engine, tmp_path, monkeypatch):
    owner = await register_user(client, "audit4-cascade-task@example.test")
    project = await make_project(client, owner["headers"])
    task = await make_task(client, owner["headers"], project["id"], title="Files")
    path = await _upload_and_get_path(client, owner, task["id"], engine, tmp_path, monkeypatch)
    assert os.path.exists(path)

    deleted = await client.delete(f"/api/tasks/{task['id']}", headers=owner["headers"])
    assert deleted.status_code == 200, deleted.text
    assert not os.path.exists(path), "orphaned file left on disk after task delete"


async def test_project_delete_removes_attachment_files(client, engine, tmp_path, monkeypatch):
    owner = await register_user(client, "audit4-cascade-proj@example.test")
    project = await make_project(client, owner["headers"])
    task = await make_task(client, owner["headers"], project["id"], title="Files")
    path = await _upload_and_get_path(client, owner, task["id"], engine, tmp_path, monkeypatch)
    assert os.path.exists(path)

    deleted = await client.delete(f"/api/projects/{project['id']}", headers=owner["headers"])
    assert deleted.status_code == 200, deleted.text
    assert not os.path.exists(path), "orphaned file left on disk after project delete"


# --------------------------------------------------------------------------
# B-P2-3: the archive state machine was unguarded.
# --------------------------------------------------------------------------


async def test_archive_is_idempotent_and_restore_correct(client, engine):
    owner = await register_user(client, "audit4-arch@example.test")
    project = await make_project(client, owner["headers"])
    pid = project["id"]

    r1 = await client.post(
        f"/api/projects/{pid}/archive", json={"archived": True}, headers=owner["headers"]
    )
    assert r1.status_code == 200, r1.text
    # Double archive must not overwrite previous_status="active" (it would
    # make the project un-restorable via the endpoint).
    r2 = await client.post(
        f"/api/projects/{pid}/archive", json={"archived": True}, headers=owner["headers"]
    )
    assert r2.status_code == 200, r2.text

    factory = async_sessionmaker(engine, expire_on_commit=False)
    async with factory() as session:
        row = (await session.execute(select(Project).where(Project.id == pid))).scalar_one()
    assert row.status == "archived"
    assert row.previous_status == "active", row.previous_status

    restored = await client.post(
        f"/api/projects/{pid}/archive", json={"archived": False}, headers=owner["headers"]
    )
    assert restored.status_code == 200, restored.text
    assert restored.json()["status"] == "active", restored.json()


async def test_unarchive_non_archived_is_noop(client):
    owner = await register_user(client, "audit4-archnoop@example.test")
    project = await make_project(client, owner["headers"])
    put = await client.put(
        f"/api/projects/{project['id']}", json={"status": "completed"},
        headers=owner["headers"],
    )
    assert put.status_code == 200, put.text

    resp = await client.post(
        f"/api/projects/{project['id']}/archive",
        json={"archived": False},
        headers=owner["headers"],
    )
    assert resp.status_code == 200, resp.text
    # A completed project must not silently become active.
    assert resp.json()["status"] == "completed", resp.json()


async def test_put_cannot_change_status_of_archived_project(client):
    owner = await register_user(client, "audit4-archput@example.test")
    project = await make_project(client, owner["headers"])
    pid = project["id"]
    arch = await client.post(
        f"/api/projects/{pid}/archive", json={"archived": True}, headers=owner["headers"]
    )
    assert arch.status_code == 200, arch.text

    resp = await client.put(
        f"/api/projects/{pid}", json={"status": "active"}, headers=owner["headers"]
    )
    assert resp.status_code == 422, resp.text


# --------------------------------------------------------------------------
# B-P3-1: retention purged dismissed scan notifications while their tasks
# could still regenerate them — resurrecting what the user dismissed.
# --------------------------------------------------------------------------


async def test_retention_keeps_live_scan_targets_then_purges_completed(client, engine):
    owner = await register_user(client, "audit4-retain@example.test")
    project = await make_project(client, owner["headers"])
    task = await make_task(
        client,
        owner["headers"],
        project["id"],
        title="Late",
        due_date=(utcnow().date() - timedelta(days=2)).isoformat(),
        assigned_user_id=owner["user"]["id"],
    )

    factory = async_sessionmaker(engine, expire_on_commit=False)
    async with factory() as session:
        created = await scan_all_users(session)
        await session.commit()
    assert created >= 1

    async with factory() as session:
        note = (
            await session.execute(
                select(Notification).where(
                    Notification.user_id == owner["user"]["id"],
                    Notification.type == "overdue",
                )
            )
        ).scalar_one()
        note_id = note.id

    # User dismisses it; backdate past the retention window.
    dismissed = await client.delete(
        f"/api/notifications/{note_id}", headers=owner["headers"]
    )
    assert dismissed.status_code == 200, dismissed.text
    async with factory() as session:
        await session.execute(
            update(Notification)
            .where(Notification.id == note_id)
            .values(created_at=utcnow() - timedelta(days=31))
        )
        await session.commit()

    # Cleanup must KEEP the row: the task still exists, is not completed,
    # and its project is not archived.
    await run_cleanup_job(session_factory=factory)
    async with factory() as session:
        row = (
            await session.execute(select(Notification).where(Notification.id == note_id))
        ).scalar_one_or_none()
    assert row is not None, "dismissed-but-regenerable notification was purged"

    # Once the task completes, the scan can no longer regenerate it — now the
    # purge is allowed.
    done = await client.patch(
        f"/api/tasks/{task['id']}/status",
        json={"status": "completed"},
        headers=owner["headers"],
    )
    assert done.status_code == 200, done.text
    await run_cleanup_job(session_factory=factory)
    async with factory() as session:
        row = (
            await session.execute(select(Notification).where(Notification.id == note_id))
        ).scalar_one_or_none()
    assert row is None, "stale dismissed notification survived its target completing"


# --------------------------------------------------------------------------
# B-P3-2: TeamUpdate accepted explicit nulls and unstripped names.
# --------------------------------------------------------------------------


async def test_team_update_rejects_null_and_blank_names(client):
    owner = await register_user(client, "audit4-team@example.test")
    team = await client.post(
        "/api/teams", json={"name": "Alpha"}, headers=owner["headers"]
    )
    assert team.status_code == 201, team.text
    tid = team.json()["id"]

    null_resp = await client.put(
        f"/api/teams/{tid}", json={"name": None}, headers=owner["headers"]
    )
    assert null_resp.status_code == 422, null_resp.text

    blank = await client.put(
        f"/api/teams/{tid}", json={"name": "   "}, headers=owner["headers"]
    )
    assert blank.status_code == 422, blank.text

    stripped = await client.put(
        f"/api/teams/{tid}", json={"name": "  Beta  "}, headers=owner["headers"]
    )
    assert stripped.status_code == 200, stripped.text
    assert stripped.json()["name"] == "Beta", stripped.json()


# --------------------------------------------------------------------------
# B-P3-3: status changes kept the old column's position.
# --------------------------------------------------------------------------


async def test_status_change_repositions_to_destination_column(client):
    owner = await register_user(client, "audit4-pos@example.test")
    project = await make_project(client, owner["headers"])

    a = await make_task(client, owner["headers"], project["id"], title="A")
    b = await make_task(client, owner["headers"], project["id"], title="B")
    assert a["position"] < b["position"]

    moved = await client.patch(
        f"/api/tasks/{b['id']}/status", json={"status": "in_review"},
        headers=owner["headers"],
    )
    assert moved.status_code == 200, moved.text
    # B leaves todo (old position 2000) and appends at the end of in_review.
    # SQLAlchemy autoflushes the status change before the column SELECT, so
    # the task itself (at 2000) is counted; the result — 3000 — is still
    # past every other card in the destination column, which is the invariant.
    assert moved.json()["position"] == 3000.0, moved.json()


# --------------------------------------------------------------------------
# B-P3-4: WS handshakes bypassed rate limiting entirely.
# --------------------------------------------------------------------------


def test_ws_manager_caps_sockets_per_user():
    manager = ConnectionManager()
    uid = 42

    class FakeSocket:
        pass

    for _ in range(MAX_SOCKETS_PER_USER):
        assert manager.connect(FakeSocket(), uid, {1}) is True

    assert manager.connect(FakeSocket(), uid, {1}) is False
    assert manager.at_capacity(uid) is True

    # Freeing a slot lets the next connect through.
    manager.disconnect(manager._by_user[uid].pop())
    assert manager.connect(FakeSocket(), uid, {1}) is True