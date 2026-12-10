"""Comment editing (Batch 6): PUT /api/comments/{id}.

Covers the authorization ladder (author OR project admin+, mirroring
delete), edited_at stamping, @mention re-notification (editor excluded),
the ``comment.updated`` WS outbox event (service-level, mirroring
test_notification_events.py) and the ``comment.updated`` activity row.
"""
from __future__ import annotations

from conftest import add_member, make_project, make_task, register_user
from sqlalchemy import select
from sqlalchemy.ext.asyncio import async_sessionmaker

from app.models import ActivityLog, Comment, Project, ProjectMember, Task, User
from app.services import comment_service


async def _setup(client):
    owner = await register_user(client, "ce-owner@example.test", username="ceowner")
    author = await register_user(client, "ce-author@example.test", username="ceauthor")
    member = await register_user(client, "ce-member@example.test", username="cemember")
    admin = await register_user(client, "ce-admin@example.test", username="ceadmin")
    project = await make_project(client, owner["headers"])
    await add_member(client, owner["headers"], project["id"], "ce-author@example.test")
    await add_member(client, owner["headers"], project["id"], "ce-member@example.test")
    await add_member(client, owner["headers"], project["id"], "ce-admin@example.test", role="admin")
    task = await make_task(client, owner["headers"], project["id"], title="Editable")
    return owner, author, member, admin, project, task


async def _comment(client, user, task_id: int, content: str) -> dict:
    resp = await client.post(
        f"/api/tasks/{task_id}/comments", json={"content": content}, headers=user["headers"]
    )
    assert resp.status_code == 201, resp.text
    return resp.json()


async def test_author_can_edit_their_comment(client):
    _owner, author, _member, _admin, _project, task = await _setup(client)
    created = await _comment(client, author, task["id"], "original content")
    assert created["edited_at"] is None  # never edited until now

    resp = await client.put(
        f"/api/comments/{created['id']}",
        json={"content": "updated content"},
        headers=author["headers"],
    )
    assert resp.status_code == 200, resp.text
    out = resp.json()
    assert out["id"] == created["id"]
    assert out["content"] == "updated content"
    assert out["user_id"] == author["user"]["id"]
    assert out["edited_at"] is not None
    assert out["created_at"] == created["created_at"]  # creation time preserved

    # The list endpoint serves the edited row.
    listed = await client.get(f"/api/tasks/{task['id']}/comments", headers=author["headers"])
    row = next(c for c in listed.json()["items"] if c["id"] == created["id"])
    assert row["content"] == "updated content"
    assert row["edited_at"] is not None


async def test_non_author_member_cannot_edit(client):
    _owner, author, member, _admin, _project, task = await _setup(client)
    created = await _comment(client, author, task["id"], "original")
    resp = await client.put(
        f"/api/comments/{created['id']}",
        json={"content": "hijacked"},
        headers=member["headers"],
    )
    assert resp.status_code == 403, resp.text
    # Content untouched.
    listed = await client.get(f"/api/tasks/{task['id']}/comments", headers=author["headers"])
    row = next(c for c in listed.json()["items"] if c["id"] == created["id"])
    assert row["content"] == "original"
    assert row["edited_at"] is None


async def test_admin_can_edit_someone_elses_comment(client):
    _owner, author, _member, admin, project, task = await _setup(client)
    created = await _comment(client, author, task["id"], "original")
    resp = await client.put(
        f"/api/comments/{created['id']}",
        json={"content": "moderated"},
        headers=admin["headers"],
    )
    assert resp.status_code == 200, resp.text
    out = resp.json()
    assert out["content"] == "moderated"
    assert out["edited_at"] is not None
    # The author stays the author — the admin is only the editor.
    assert out["user_id"] == author["user"]["id"]
    assert out["author"]["username"] == "ceauthor"


async def test_viewer_cannot_edit(client):
    owner, author, _member, _admin, _project, task = await _setup(client)
    viewer = await register_user(client, "ce-viewer@example.test", username="ceviewer")
    await add_member(client, owner["headers"], task["project_id"], "ce-viewer@example.test",
                     role="viewer")
    created = await _comment(client, author, task["id"], "original")
    resp = await client.put(
        f"/api/comments/{created['id']}",
        json={"content": "nope"},
        headers=viewer["headers"],
    )
    assert resp.status_code == 403


async def test_outsider_cannot_edit(client):
    _owner, author, _member, _admin, _project, task = await _setup(client)
    outsider = await register_user(client, "ce-outsider@example.test")
    created = await _comment(client, author, task["id"], "original")
    resp = await client.put(
        f"/api/comments/{created['id']}",
        json={"content": "nope"},
        headers=outsider["headers"],
    )
    assert resp.status_code == 403


async def test_edit_missing_comment_404(client):
    _owner, author, _member, _admin, _project, _task = await _setup(client)
    resp = await client.put(
        "/api/comments/999999", json={"content": "x"}, headers=author["headers"]
    )
    assert resp.status_code == 404


async def test_edit_content_validation_matches_create(client):
    _owner, author, _member, _admin, _project, task = await _setup(client)
    created = await _comment(client, author, task["id"], "original")
    for bad in ("", "x" * 10001):
        resp = await client.put(
            f"/api/comments/{created['id']}",
            json={"content": bad},
            headers=author["headers"],
        )
        assert resp.status_code == 422, bad[:20]
    # Boundary lengths still accepted (same rules as create).
    resp = await client.put(
        f"/api/comments/{created['id']}", json={"content": "x" * 10000},
        headers=author["headers"],
    )
    assert resp.status_code == 200


async def test_edit_re_notifies_new_mentions_excluding_editor(client):
    _owner, author, member, _admin, project, task = await _setup(client)
    created = await _comment(client, author, task["id"], "plain content, no mentions")

    resp = await client.put(
        f"/api/comments/{created['id']}",
        json={"content": "thanks @cemember for the review"},
        headers=author["headers"],
    )
    assert resp.status_code == 200, resp.text

    notes = await client.get("/api/notifications", params={"type": "mention"},
                             headers=member["headers"])
    mentions = [n for n in notes.json()["items"] if n["type"] == "mention"]
    assert len(mentions) == 1
    assert mentions[0]["message"] == "ceauthor mentioned you in a comment on 'Editable'"
    assert mentions[0]["link"] == f"/projects/{project['id']}/tasks/{task['id']}"

    # The editor (here the author) is never notified about their own mention;
    # editing a comment that mentions the editor stays silent.
    resp = await client.put(
        f"/api/comments/{created['id']}",
        json={"content": "self note @ceauthor"},
        headers=author["headers"],
    )
    assert resp.status_code == 200
    own = await client.get("/api/notifications", params={"type": "mention"},
                           headers=author["headers"])
    assert own.json()["items"] == []


async def test_edit_logs_comment_updated_activity(client):
    _owner, author, _member, _admin, project, task = await _setup(client)
    created = await _comment(client, author, task["id"], "original")
    resp = await client.put(
        f"/api/comments/{created['id']}",
        json={"content": "updated"},
        headers=author["headers"],
    )
    assert resp.status_code == 200

    feed = await client.get(f"/api/projects/{project['id']}/activity",
                            headers=author["headers"])
    assert feed.status_code == 200
    entry = next(
        e for e in feed.json()["items"] if e["action"] == "comment.updated"
    )
    assert entry["metadata"] == {"comment_id": created["id"], "task_id": task["id"]}
    assert entry["user_id"] == author["user"]["id"]


async def _session(engine):
    factory = async_sessionmaker(engine, expire_on_commit=False)
    session = factory()
    session.info.setdefault("outbox", [])
    return session


async def test_edit_enqueues_comment_updated_event_with_author_payload(engine):
    """Service-level outbox inspection (the pattern from
    test_notification_events.py): an admin editing someone else's comment
    must emit ``comment.updated`` scoped to the project, with the ORIGINAL
    author in the payload, plus the mention fan-out for newly mentioned
    members."""
    async with await _session(engine) as session:
        owner = User(email="ow@ex.test", username="owex", password_hash="h")
        author = User(email="au@ex.test", username="auex", password_hash="h")
        member = User(email="me@ex.test", username="meex", password_hash="h")
        admin = User(email="ad@ex.test", username="adex", password_hash="h")
        session.add_all([owner, author, member, admin])
        await session.flush()
        project = Project(name="P", owner_id=owner.id)
        session.add(project)
        await session.flush()
        session.add_all(
            [
                ProjectMember(project_id=project.id, user_id=author.id, role="member"),
                ProjectMember(project_id=project.id, user_id=member.id, role="member"),
                ProjectMember(project_id=project.id, user_id=admin.id, role="admin"),
            ]
        )
        task = Task(project_id=project.id, title="T")
        session.add(task)
        await session.flush()
        comment = Comment(task_id=task.id, user_id=author.id, content="original")
        session.add(comment)
        await session.flush()

        out = await comment_service.edit_comment(session, comment.id, admin, "edited @meex")

        assert out["content"] == "edited @meex"
        assert out["edited_at"] is not None
        assert comment.edited_at is not None  # persisted on the row

        events = session.info["outbox"]
        updated = [e for e in events if e["type"] == "comment.updated"]
        assert len(updated) == 1
        event = updated[0]
        assert event["project_id"] == project.id  # project-scoped, like comment.new
        assert event["timestamp"]  # stamped by outbox.enqueue
        # Payload carries the comment's AUTHOR, not the editing admin.
        assert event["payload"]["id"] == comment.id
        assert event["payload"]["content"] == "edited @meex"
        assert event["payload"]["user_id"] == author.id
        assert event["payload"]["author"]["username"] == "auex"
        assert event["payload"]["edited_at"] is not None

        # Mention fan-out mirrors create: exactly one directed notification
        # for the newly mentioned member.
        mentions = [e for e in events if e["type"] == "notification.new"]
        assert len(mentions) == 1
        assert mentions[0]["_user_id"] == member.id
        assert mentions[0]["payload"]["type"] == "mention"

        # The activity row was written.
        await session.commit()
        rows = (
            await session.execute(
                select(ActivityLog).where(ActivityLog.action == "comment.updated")
            )
        ).scalars().all()
        assert len(rows) == 1
        assert rows[0].task_id == task.id
        assert rows[0].extra == {"comment_id": comment.id, "task_id": task.id}
