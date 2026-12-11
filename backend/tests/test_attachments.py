"""Attachments: upload/list/download/delete round-trip and guard rails."""
import io

from conftest import add_member, make_project, make_task, register_user

PNG_BYTES = (
    b"\x89PNG\r\n\x1a\n\x00\x00\x00\rIHDR\x00\x00\x00\x01\x00\x00\x00\x01\x08\x06"
    b"\x00\x00\x00\x1f\x15\xc4\x89\x00\x00\x00\nIDATx\x9cc\x00\x01\x00\x00\x05\x00"
    b"\x01\r\n-\xb4\x00\x00\x00\x00IEND\xaeB`\x82"
)


async def _task(client, tag: str):
    owner = await register_user(client, f"att-{tag}@example.test")
    viewer = await register_user(client, f"att-{tag}-viewer@example.test")
    project = await make_project(client, owner["headers"])
    await add_member(client, owner["headers"], project["id"], f"att-{tag}-viewer@example.test",
                     role="viewer")
    task = await make_task(client, owner["headers"], project["id"], title="Files")
    return owner, viewer, task


async def test_upload_list_download_delete(client):
    owner, _viewer, task = await _task(client, "a")
    up = await client.post(
        f"/api/tasks/{task['id']}/attachments",
        files={"file": ("diagram.png", io.BytesIO(PNG_BYTES), "image/png")},
        headers=owner["headers"],
    )
    assert up.status_code == 201, up.text
    attachment = up.json()
    assert attachment["file_size"] == len(PNG_BYTES)

    listed = await client.get(f"/api/tasks/{task['id']}/attachments", headers=owner["headers"])
    assert [a["id"] for a in listed.json()["items"]] == [attachment["id"]]

    down = await client.get(f"/api/attachments/{attachment['id']}/download", headers=owner["headers"])
    assert down.status_code == 200
    assert down.content == PNG_BYTES

    dele = await client.delete(f"/api/attachments/{attachment['id']}", headers=owner["headers"])
    assert dele.status_code in (200, 204)
    assert (await client.get(f"/api/attachments/{attachment['id']}/download",
                             headers=owner["headers"])).status_code == 404


async def test_viewers_cannot_upload(client):
    _owner, viewer, task = await _task(client, "b")
    up = await client.post(
        f"/api/tasks/{task['id']}/attachments",
        files={"file": ("a.png", io.BytesIO(PNG_BYTES), "image/png")},
        headers=viewer["headers"],
    )
    assert up.status_code == 403


async def test_disallowed_type_rejected(client):
    owner, _viewer, task = await _task(client, "c")
    up = await client.post(
        f"/api/tasks/{task['id']}/attachments",
        files={"file": ("evil.sh", io.BytesIO(b"rm -rf /"), "application/x-sh")},
        headers=owner["headers"],
    )
    assert up.status_code == 415


async def test_oversized_upload_rejected(client):
    owner, _viewer, task = await _task(client, "d")
    big = b"x" * (10 * 1024 * 1024 + 10)
    up = await client.post(
        f"/api/tasks/{task['id']}/attachments",
        files={"file": ("big.png", io.BytesIO(big), "image/png")},
        headers=owner["headers"],
    )
    assert up.status_code == 413


async def test_oversized_body_capped_before_parsing(client):
    # audit-7 F1: FastAPI's max_body_size wraps `receive` and counts streamed
    # bytes, so a body far past the 10 MiB file cap is rejected at the ASGI
    # level (413 "Content Too Large") BEFORE Starlette spools it to disk —
    # the in-handler streaming check alone only fired after a full write.
    owner, _viewer, task = await _task(client, "bigbody")
    huge = b"x" * (13 * 1024 * 1024)  # > the 11 MiB request-body cap
    up = await client.post(
        f"/api/tasks/{task['id']}/attachments",
        files={"file": ("big.png", io.BytesIO(huge), "image/png")},
        headers=owner["headers"],
    )
    assert up.status_code == 413
    assert "too large" in up.text.lower()


async def test_attachment_count_bumps_on_task(client):
    owner, _viewer, task = await _task(client, "e")
    up = await client.post(
        f"/api/tasks/{task['id']}/attachments",
        files={"file": ("note.txt", io.BytesIO(b"hello"), "text/plain")},
        headers=owner["headers"],
    )
    assert up.status_code == 201, up.text
    got = await client.get(f"/api/tasks/{task['id']}", headers=owner["headers"])
    assert got.json()["attachment_count"] == 1
