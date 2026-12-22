"""Docs gate: /docs + /openapi.json open in DEBUG, bearer-gated otherwise."""
from __future__ import annotations

from conftest import register_user

from app.core.config import settings
from app.core.security import create_access_token


async def test_open_in_debug(client):
    # conftest runs the suite with DEBUG=true: anonymous callers get both.
    assert (await client.get("/openapi.json")).status_code == 200
    assert (await client.get("/docs")).status_code == 200


async def test_anonymous_denied_when_debug_off(client, monkeypatch):
    monkeypatch.setattr(settings, "DEBUG", False)
    assert (await client.get("/openapi.json")).status_code == 401
    assert (await client.get("/docs")).status_code == 401
    assert (await client.get("/docs", params={"token": "not-a-jwt"})).status_code == 401


async def test_bearer_header_and_query_token_pass(client, monkeypatch):
    monkeypatch.setattr(settings, "DEBUG", False)
    token = create_access_token(1)
    assert (await client.get("/openapi.json", headers={"Authorization": f"Bearer {token}"})).status_code == 200
    assert (await client.get("/openapi.json", params={"token": token})).status_code == 200
    html = await client.get("/docs", params={"token": token})
    assert html.status_code == 200
    # Swagger UI must fetch the spec through the gate, not around it.
    assert f"/openapi.json?token={token}" in html.text


async def test_spec_body_still_the_full_app(client, monkeypatch):
    monkeypatch.setattr(settings, "DEBUG", False)
    token = create_access_token(1)
    spec = (await client.get("/openapi.json", params={"token": token})).json()
    assert spec["info"]["title"] == "TaskFlow API"
    # The gated routes themselves stay out of the spec.
    assert "/openapi.json" not in spec["paths"] and "/docs" not in spec["paths"]


async def test_register_flow_unaffected_by_gate(client, monkeypatch):
    # The gate covers docs paths only; the API keeps its own auth rules.
    monkeypatch.setattr(settings, "DEBUG", False)
    user = await register_user(client, "docs-gate@testflow.local")
    assert (await client.get("/api/projects", headers=user["headers"])).status_code == 200
    assert (await client.get("/api/projects")).status_code == 401