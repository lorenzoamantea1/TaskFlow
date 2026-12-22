"""Email rendering: branded HTML + plain-text alternative, console fallback,
failure containment, APP_URL-based links."""
from __future__ import annotations

import logging
from datetime import UTC, datetime

import pytest

from app.core.config import settings
from app.services import email_service


class FakeSMTP:
    """Captures everything _send would hand to smtplib."""

    def __init__(self, host: str, port: int, timeout: float | None = None):
        self.host = host
        self.port = port
        self.timeout = timeout
        self.tls_started = False
        self.login_args: tuple[str, str] | None = None
        self.sent: object | None = None
        self.fail_on_send = False

    def __enter__(self):
        return self

    def __exit__(self, *exc):
        return False

    def starttls(self):
        self.tls_started = True

    def login(self, user: str, password: str):
        self.login_args = (user, password)

    def send_message(self, msg):
        if self.fail_on_send:
            raise RuntimeError("relay on fire")
        self.sent = msg


@pytest.fixture()
def smtp(monkeypatch):
    created: list[FakeSMTP] = []

    def factory(host, port, timeout=None):
        s = FakeSMTP(host, port, timeout)
        created.append(s)
        return s

    monkeypatch.setattr(email_service.smtplib, "SMTP", factory)
    monkeypatch.setattr(settings, "SMTP_HOST", "smtp.example.com")
    monkeypatch.setattr(settings, "SMTP_PORT", 587)
    monkeypatch.setattr(settings, "SMTP_USER", None)
    monkeypatch.setattr(settings, "SMTP_PASSWORD", None)
    monkeypatch.setattr(settings, "SMTP_TLS", True)
    monkeypatch.setattr(settings, "SMTP_FROM", "TaskFlow <no-reply@taskflow.test>")
    monkeypatch.setattr(settings, "APP_URL", "https://app.example.com")
    return created


def _part(msg, content_type: str):
    for part in msg.walk():
        if part.get_content_type() == content_type:
            return part
    raise AssertionError(f"no {content_type} part in {msg}")


def test_verification_email(smtp):
    email_service.send_verification("bob@example.com", "bob", "tok123")
    assert len(smtp) == 1
    s = smtp[0]
    assert (s.host, s.port) == ("smtp.example.com", 587)
    assert s.tls_started
    assert s.login_args is None  # SMTP_USER empty -> no LOGIN

    msg = s.sent
    assert msg["Subject"] == "Verify your TaskFlow email"
    assert msg["From"] == "TaskFlow <no-reply@taskflow.test>"
    assert msg["To"] == "bob@example.com"

    text = _part(msg, "text/plain").get_content()
    assert "Welcome bob!" in text
    assert "https://app.example.com/verify-email?token=tok123" in text
    assert "expires in 24 hours" in text

    html = _part(msg, "text/html").get_content()
    # Logo rides as a CID attachment referenced by the header.
    assert 'src="cid:taskflow-logo"' in html
    logo = _part(msg, "image/png")
    # cpython stores the bare id; clients resolve it against cid: references.
    assert logo["Content-ID"] == "taskflow-logo"
    assert logo.get_content() == email_service._logo_bytes()
    # Header wordmark, CTA, greeting, expiry note, date footer.
    assert ">TaskFlow</td>" in html
    assert "Verify email</a>" in html
    assert 'href="https://app.example.com/verify-email?token=tok123"' in html
    assert "Welcome bob!" in html
    assert "expires in 24 hours" in html
    assert f"Sent on {datetime.now(UTC):%B}" in html


def test_password_reset_email(smtp):
    email_service.send_password_reset("bob@example.com", "rst456")
    msg = smtp[0].sent
    assert msg["Subject"] == "Reset your TaskFlow password"

    text = _part(msg, "text/plain").get_content()
    assert "rst456" in text
    assert "https://app.example.com/reset-password?token=rst456" in text

    html = _part(msg, "text/html").get_content()
    assert "Reset password</a>" in html
    assert 'href="https://app.example.com/reset-password?token=rst456"' in html
    # The raw token also appears in the copy-paste box.
    assert "rst456" in html
    assert f"Sent on {datetime.now(UTC):%B}" in html


def test_app_url_trailing_slash_is_normalized(smtp, monkeypatch):
    monkeypatch.setattr(settings, "APP_URL", "https://app.example.com/")
    email_service.send_verification("bob@example.com", "bob", "tok123")
    text = _part(smtp[0].sent, "text/plain").get_content()
    assert "https://app.example.com/verify-email?token=tok123" in text


def test_base_url_overrides_app_url(smtp):
    email_service.send_verification(
        "bob@example.com", "bob", "tok123", "https://tailnet.test:3000"
    )
    text = _part(smtp[0].sent, "text/plain").get_content()
    assert "https://tailnet.test:3000/verify-email?token=tok123" in text


async def test_register_link_follows_request_origin(client, caplog):
    """Browser callers carry an Origin header — the mail link must follow the
    page URL the user is on, not the configured APP_URL."""
    with caplog.at_level(logging.INFO, logger="taskflow.email"):
        resp = await client.post(
            "/api/auth/register",
            json={
                "email": "origin@example.test",
                "username": "origin",
                "password": "sup3rsecret",
            },
            headers={"Origin": "http://tailnet.test:3000"},
        )
    assert resp.status_code == 201
    assert "http://tailnet.test:3000/verify-email?token=" in caplog.text


async def test_register_without_origin_falls_back_to_app_url(client, caplog, monkeypatch):
    monkeypatch.setattr(settings, "APP_URL", "https://app.example.com")
    with caplog.at_level(logging.INFO, logger="taskflow.email"):
        resp = await client.post(
            "/api/auth/register",
            json={
                "email": "noorigin@example.test",
                "username": "noorigin",
                "password": "sup3rsecret",
            },
        )
    assert resp.status_code == 201
    assert "https://app.example.com/verify-email?token=" in caplog.text


def test_console_mode_when_smtp_host_empty(monkeypatch, caplog):
    monkeypatch.setattr(settings, "SMTP_HOST", "")
    with caplog.at_level(logging.INFO, logger="taskflow.email"):
        email_service.send_verification("bob@example.com", "bob", "tok123")
    assert "[email] to=bob@example.com" in caplog.text
    assert "subject='Verify your TaskFlow email'" in caplog.text
    assert "tok123" in caplog.text


def test_send_failure_is_swallowed(monkeypatch, caplog):
    def factory(host, port, timeout=None):
        s = FakeSMTP(host, port, timeout)
        s.fail_on_send = True
        return s

    monkeypatch.setattr(email_service.smtplib, "SMTP", factory)
    monkeypatch.setattr(settings, "SMTP_HOST", "smtp.example.com")
    monkeypatch.setattr(settings, "SMTP_USER", None)
    monkeypatch.setattr(settings, "SMTP_TLS", False)
    with caplog.at_level(logging.ERROR, logger="taskflow.email"):
        email_service.send_verification("bob@example.com", "bob", "tok123")
    assert "SMTP send failed for bob@example.com" in caplog.text