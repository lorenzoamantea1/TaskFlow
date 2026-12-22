"""CORS defaults: the built-in origin regex covers IPv4 hosts out of the box."""
from __future__ import annotations

IP_ORIGIN = "http://87.9.208.171:3000"


async def test_default_regex_allows_ipv4_origins(client):
    """Public/LAN IP deploys (no CORS_ORIGINS entry) must pass preflight and
    get Access-Control-Allow-Origin back."""
    resp = await client.options(
        "/api/auth/login",
        headers={"Origin": IP_ORIGIN, "Access-Control-Request-Method": "POST"},
    )
    assert resp.status_code == 200
    assert resp.headers["access-control-allow-origin"] == IP_ORIGIN

    simple = await client.get("/api/health", headers={"Origin": IP_ORIGIN})
    assert simple.headers["access-control-allow-origin"] == IP_ORIGIN


async def test_default_regex_still_rejects_domains(client):
    """Domain origins stay behind CORS_ORIGINS/CORS_ORIGIN_REGEX config."""
    resp = await client.get("/api/health", headers={"Origin": "http://app.example.com:3000"})
    assert "access-control-allow-origin" not in resp.headers