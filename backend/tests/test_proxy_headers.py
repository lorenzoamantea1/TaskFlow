"""IMPROVEMENT_PLAN 2.6: proxy headers -> real client IP for rate limiting.

Verified against the installed uvicorn (uvicorn/middleware/proxy_headers.py):
when the connecting peer is trusted, ProxyHeadersMiddleware rewrites
scope["client"] from X-Forwarded-For; untrusted peers keep the raw socket
peer. rate_limit._client_ip reads scope["client"], so the fix belongs at the
server edge (entrypoint --proxy-headers + --forwarded-allow-ips), not in
rate_limit.py.
"""
from uvicorn.config import Config
from uvicorn.middleware.proxy_headers import ProxyHeadersMiddleware

from app.middleware import rate_limit
from app.middleware.rate_limit import RateLimitMiddleware, _client_ip


def _http_scope(peer: str, x_forwarded_for: str | None = None) -> dict:
    headers = []
    if x_forwarded_for is not None:
        headers.append((b"x-forwarded-for", x_forwarded_for.encode()))
    return {
        "type": "http",
        "method": "POST",
        "path": "/api/auth/login",
        "client": (peer, 54321),
        "headers": headers,
    }


async def test_trusted_peer_xff_rewrites_client():
    seen: dict = {}

    async def inner(scope, receive, send):
        seen.update(scope)

    mw = ProxyHeadersMiddleware(inner, trusted_hosts="10.0.0.1")
    # Single trusted proxy: the one XFF entry is the real client.
    await mw(_http_scope("10.0.0.1", "198.51.100.9"), None, None)
    assert _client_ip(seen) == "198.51.100.9"


async def test_trusted_chain_picks_first_untrusted_xff_hop():
    # uvicorn walks XFF right-to-left (proxies append) and picks the first
    # untrusted hop — here the middle proxy is trusted, so the leftmost
    # address (the real client) is used.
    seen: dict = {}

    async def inner(scope, receive, send):
        seen.update(scope)

    mw = ProxyHeadersMiddleware(inner, trusted_hosts="10.0.0.1,198.51.100.9")
    await mw(_http_scope("10.0.0.1", "203.0.113.7, 198.51.100.9"), None, None)
    assert _client_ip(seen) == "203.0.113.7"


async def test_untrusted_peer_xff_ignored():
    seen: dict = {}

    async def inner(scope, receive, send):
        seen.update(scope)

    mw = ProxyHeadersMiddleware(inner, trusted_hosts="10.0.0.1")
    await mw(_http_scope("198.51.100.9", "203.0.113.7"), None, None)
    assert _client_ip(seen) == "198.51.100.9"


async def test_rate_limit_key_uses_rewritten_client(monkeypatch):
    keys: list[tuple[str, str]] = []

    async def fake_hit(bucket, key, limit):
        keys.append((bucket, key))
        return True

    async def inner(scope, receive, send):
        return None

    monkeypatch.setattr(rate_limit, "_hit", fake_hit)
    # Emulate uvicorn's server stack: ProxyHeadersMiddleware (outer, added by
    # the server when --proxy-headers is set) rewrites the scope, then the
    # app's RateLimitMiddleware keys its buckets off scope["client"].
    mw = ProxyHeadersMiddleware(RateLimitMiddleware(inner), trusted_hosts="10.0.0.1")
    await mw(_http_scope("10.0.0.1", "203.0.113.7"), None, None)
    assert keys == [("auth", "203.0.113.7")]


def test_uvicorn_default_trusts_loopback_only(monkeypatch):
    # With --proxy-headers but no --forwarded-allow-ips (TRUSTED_PROXY_CIDRS
    # empty), uvicorn must not trust arbitrary peers — the safe default the
    # entrypoint relies on.
    monkeypatch.delenv("FORWARDED_ALLOW_IPS", raising=False)
    cfg = Config("app.main:app")
    assert cfg.proxy_headers is True
    assert cfg.forwarded_allow_ips == "127.0.0.1,::1"