"""IMPROVEMENT_PLAN 2.7: content sniffing, per-user quota, streamed uploads."""
import io

import pytest
from conftest import make_project, make_task, register_user

from app.core.config import settings
from app.services import attachment_service as svc

PNG_BYTES = (
    b"\x89PNG\r\n\x1a\n\x00\x00\x00\rIHDR\x00\x00\x00\x01\x00\x00\x00\x01\x08\x06"
    b"\x00\x00\x00\x1f\x15\xc4\x89\x00\x00\x00\nIDATx\x9cc\x00\x01\x00\x00\x05\x00"
    b"\x01\r\n-\xb4\x00\x00\x00\x00IEND\xaeB`\x82"
)
HTML_BYTES = b"<html><body><script>alert(1)</script></body></html>"


def _minimal_zip(inner_name: bytes) -> bytes:
    """ZIP-ish stream: local-file-header magic + entry name + payload."""
    return b"PK\x03\x04" + b"\x00" * 26 + inner_name + b"data"


async def _owner_task(client, tag: str):
    owner = await register_user(client, f"hard-{tag}@example.test")
    project = await make_project(client, owner["headers"])
    task = await make_task(client, owner["headers"], project["id"], title="Files")
    return owner, task


async def _upload(client, owner, task, name: str, data: bytes, mime: str):
    return await client.post(
        f"/api/tasks/{task['id']}/attachments",
        files={"file": (name, io.BytesIO(data), mime)},
        headers=owner["headers"],
    )


async def test_png_named_html_rejected(client):
    owner, task = await _owner_task(client, "sniff")
    resp = await _upload(client, owner, task, "evil.png", HTML_BYTES, "image/png")
    assert resp.status_code == 415
    assert "does not match" in resp.json()["detail"]


async def test_valid_png_accepted(client):
    owner, task = await _owner_task(client, "ok")
    resp = await _upload(client, owner, task, "diagram.png", PNG_BYTES, "image/png")
    assert resp.status_code == 201, resp.text
    assert resp.json()["file_size"] == len(PNG_BYTES)


async def test_quota_exceeded_returns_413(client, monkeypatch):
    owner, task = await _owner_task(client, "quota")
    # Just over one PNG: first upload fits, second (used + incoming) does not.
    monkeypatch.setattr(settings, "MAX_USER_UPLOAD_BYTES", len(PNG_BYTES) + 8)
    first = await _upload(client, owner, task, "one.png", PNG_BYTES, "image/png")
    assert first.status_code == 201, first.text
    second = await _upload(client, owner, task, "two.png", PNG_BYTES, "image/png")
    assert second.status_code == 413
    assert "quota" in second.json()["detail"].lower()


class _FakeUpload:
    """UploadFile-like object handing out fixed chunks, recording read sizes."""

    def __init__(self, chunks: list[bytes]) -> None:
        self._chunks = list(chunks)
        self.read_sizes: list[int] = []

    async def read(self, n: int) -> bytes:
        self.read_sizes.append(n)
        if self._chunks:
            return self._chunks.pop(0)
        return b""


async def test_upload_streams_in_chunks_not_whole_file(tmp_path):
    payload = b"A" * (3 * svc.CHUNK_SIZE + 7)
    chunks = [payload[i:i + svc.CHUNK_SIZE] for i in range(0, len(payload), svc.CHUNK_SIZE)]
    fake = _FakeUpload(chunks)
    temp = tmp_path / "blob.part"

    size, head = await svc._stream_to_temp(fake, temp)

    assert size == len(payload)
    assert temp.read_bytes() == payload
    assert len(head) <= svc._SNIFF_LIMIT
    # Every read asked for exactly one chunk size: 4 data chunks + 1 EOF read.
    assert fake.read_sizes == [svc.CHUNK_SIZE] * 5


@pytest.mark.parametrize(
    ("ext", "head", "expected"),
    [
        (".png", PNG_BYTES, True),
        (".png", HTML_BYTES, False),
        (".png", b"", False),  # empty file has no PNG signature
        (".jpg", b"\xff\xd8\xff\xe0JFIF\x00\x01", True),
        (".jpg", PNG_BYTES, False),
        (".gif", b"GIF89a\x01\x00\x01\x00", True),
        (".gif", b"GIF87a\x01\x00\x01\x00", True),
        (".gif", HTML_BYTES, False),
        (".webp", b"RIFF$\x00\x00\x00WEBPVP8 \x00", True),
        (".webp", b"RIFF$\x00\x00\x00JUNK", False),
        (".pdf", b"%PDF-1.7\n%\xe2\xe3\xcf\xd3", True),
        (".pdf", PNG_BYTES, False),
        (".zip", b"PK\x03\x04" + b"\x00" * 26 + b"a.txt", True),
        (".zip", b"PK\x05\x06" + b"\x00" * 18, True),  # empty archive
        (".zip", HTML_BYTES, False),
        (".docx", _minimal_zip(b"word/document.xml"), True),
        (".docx", _minimal_zip(b"[Content_Types].xml"), True),
        (".docx", _minimal_zip(b"xl/workbook.xml"), False),
        (".xlsx", _minimal_zip(b"xl/workbook.xml"), True),
        (".xlsx", _minimal_zip(b"word/document.xml"), False),
        (".txt", b"hello world\n", True),
        (".txt", b"", True),
        (".txt", b"\x00\x01\x02binary", False),
        (".json", b'{"a": 1}', True),
        (".md", b"# Title\n", True),
        (".csv", b"a,b\n1,2\n", True),
    ],
)
def test_sniffer_signature_map(ext, head, expected):
    assert svc._sniff_ok(ext, head) is expected