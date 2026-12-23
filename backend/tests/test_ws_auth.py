"""WS handshake token resolution: bearer header first, ?token= second."""
from __future__ import annotations

from starlette.websockets import WebSocket

from app.api.ws import _handshake_token


async def _receive() -> dict:
    return {"type": "websocket.receive", "text": ""}


async def _send(message: dict) -> None:
    return None


def _ws(headers: dict[str, str] | None = None, query: str = "") -> WebSocket:
    scope = {
        "type": "websocket",
        "headers": [(k.lower().encode(), v.encode()) for k, v in (headers or {}).items()],
        "query_string": query.encode(),
        "path": "/ws",
        "raw_path": b"/ws",
        "root_path": "",
        "scheme": "ws",
        "server": ("test", 80),
        "client": ("test", 1234),
    }
    return WebSocket(scope, _receive, _send)


def test_bearer_header_wins_over_query():
    ws = _ws({"authorization": "Bearer hdr-token"}, "token=query-token")
    assert _handshake_token(ws) == ("hdr-token", True)


def test_raw_header_token_accepted_without_scheme():
    # The re-test sent a header-only Authorization with no Bearer prefix.
    ws = _ws({"authorization": "hdr-token"}, "token=query-token")
    assert _handshake_token(ws) == ("hdr-token", True)


def test_query_carriage_stays_for_browsers():
    # The browser WebSocket API cannot set request headers.
    assert _handshake_token(_ws(None, "token=query-token")) == ("query-token", False)


def test_no_credentials():
    assert _handshake_token(_ws(None)) == (None, False)
    assert _handshake_token(_ws({"authorization": "Basic dXNlcjpwYXNz"})) == (None, False)