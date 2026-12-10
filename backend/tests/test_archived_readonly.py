"""Archived projects are read-only (Batch 6).

Writes to comments (create/edit/delete) or attachments (upload/delete) whose
task's project has status='archived' fail with 409. Reads stay available and
unarchiving restores writes.
"""
from __future__ import annotations

import io

from conftest import add_member, make_project, make_task, register_user

PNG_BYTES = (
    b"\x89PNG\r\n\x1a\n\x00\x00\x00\rIHDR\x00\x00\x00\x01\x00\x00\x00\x01\x08\x06"
    b"\x00\x00\x00\x01\x00\x1f\x15\xc4\x89\x00\x00\x00\nIDATx\x9cc\x00\x01\x00\x00\x05\x00"
    b"\x01\r\n-\xb4\x00\x00\x00\x00IEND\xaeB`\x82"
)

ARCHIVED_DETAIL = "This project is archived — unarchive it to make changes."


async def _setup(client, tag: str):
    owner = await register_user(client, f"ar-{tag}@example.test", username=f"ar{tag}owner")
    member = await register_user(client, f"ar-{tag}-m@example.test", username=f"ar{tag}member")
    project = await make_project(client, owner["headers"], name=f"Arch-{tag}")
    await add_member(client, owner["headers"], project["id"], f"ar-{tag}-m@example.test")
    task = await make_task(client, owner["headers"], project["id"], title="Frozen")
    return owner, member, project, task


async def _archive(client, owner, project_id: int, archived: bool = True):
    resp = await client.post(
        f"/api/projects/{project_id}/archive", json={"archived": archived},
        headers=owner["headers"],
    )
    assert resp.status_code == 200, resp.text
    return resp.json()


async def _upload(client, user, task_id: int, name: str = "pic.png"):
    return await client.post(
        f"/api/tasks/{task_id}/attachments",
        files={"file": (name, io.BytesIO(PNG_BYTES), "image/png")},
        headers=user["headers"],
    )


async def test_comment_writes_blocked_while_archived(client):
    owner, member, project, task = await _setup(client, "c")
    created = await client.post(f"/api/tasks/{task['id']}/comments",
                                json={"content": "pre-archive"}, headers=owner["headers"])
    assert created.status_code == 201
    await _archive(client, owner, project["id"])

    # Create (member+) -> 409.
    resp = await client.post(f"/api/tasks/{task['id']}/comments",
                             json={"content": "nope"}, headers=member["headers"])
    assert resp.status_code == 409, resp.text
    assert resp.json()["detail"] == ARCHIVED_DETAIL

    # Edit (author) -> 409.
    resp = await client.put(f"/api/comments/{created.json()['id']}",
                            json={"content": "edited?"}, headers=owner["headers"])
    assert resp.status_code == 409

    # Delete (author) -> 409.
    resp = await client.delete(f"/api/comments/{created.json()['id']}",
                               headers=owner["headers"])
    assert resp.status_code == 409

    # Reads still work: the pre-archive comment is intact.
    listed = await client.get(f"/api/tasks/{task['id']}/comments", headers=owner["headers"])
    assert listed.status_code == 200
    assert [c["content"] for c in listed.json()["items"]] == ["pre-archive"]


async def test_attachment_writes_blocked_while_archived(client):
    owner, member, project, task = await _setup(client, "a")
    up = await _upload(client, owner, task["id"])
    assert up.status_code == 201, up.text
    attachment = up.json()
    await _archive(client, owner, project["id"])

    # Upload -> 409 (before any file I/O).
    resp = await _upload(client, member, task["id"], name="second.png")
    assert resp.status_code == 409, resp.text
    assert resp.json()["detail"] == ARCHIVED_DETAIL

    # Delete (uploader) -> 409.
    resp = await client.delete(f"/api/attachments/{attachment['id']}",
                               headers=owner["headers"])
    assert resp.status_code == 409

    # Reads still work.
    listed = await client.get(f"/api/tasks/{task['id']}/attachments", headers=owner["headers"])
    assert listed.status_code == 200
    assert [a["id"] for a in listed.json()["items"]] == [attachment["id"]]
    down = await client.get(f"/api/attachments/{attachment['id']}/download",
                            headers=owner["headers"])
    assert down.status_code == 200


async def test_unarchive_restores_writes(client):
    owner, member, project, task = await _setup(client, "u")
    await _archive(client, owner, project["id"])
    resp = await client.post(f"/api/tasks/{task['id']}/comments",
                             json={"content": "blocked"}, headers=member["headers"])
    assert resp.status_code == 409

    unarchived = await _archive(client, owner, project["id"], archived=False)
    assert unarchived["status"] == "active"

    resp = await client.post(f"/api/tasks/{task['id']}/comments",
                             json={"content": "allowed again"}, headers=member["headers"])
    assert resp.status_code == 201, resp.text
    resp = await _upload(client, member, task["id"])
    assert resp.status_code == 201, resp.text


async def test_archived_blocks_writes_but_not_task_reads(client):
    """DEVIATIONS #6: tasks of archived projects stay reachable for
    history/audit — only the comment/attachment writes are blocked."""
    owner, _member, project, task = await _setup(client, "r")
    await _archive(client, owner, project["id"])
    resp = await client.get(f"/api/tasks/{task['id']}", headers=owner["headers"])
    assert resp.status_code == 200
    listed = await client.get("/api/activity", params={"task_id": task["id"]},
                              headers=owner["headers"])
    assert listed.status_code == 200
