"""Email sending: branded HTML mail (logo, layout, date footer) with a
plain-text alternative; console logging when SMTP_HOST is unset.

The HTML is table-based with inline styles only — the subset Gmail, Outlook
and Apple Mail all render. The logo ships next to this module
(``email_logo.png``, the Lucide square-kanban mark at the app's ink colour,
2× sized for a 32 px display) and rides along as a CID attachment, so mail
needs no reachable image host. When the asset is missing the header simply
degrades to the wordmark.
"""
from __future__ import annotations

import functools
import logging
import smtplib
from datetime import UTC, datetime
from email.message import EmailMessage
from html import escape
from pathlib import Path

from app.core.config import settings

logger = logging.getLogger("taskflow.email")

_LOGO_PATH = Path(__file__).with_name("email_logo.png")
_LOGO_CID = "taskflow-logo"

# App palette (frontend globals.css, light theme): warm-paper canvas, white
# card, single signal accent.
_ACCENT = "#3e6b94"
_INK = "#191a1c"
_INK_2 = "#4a4e53"
_INK_3 = "#64696f"
_LINE = "#e4e4df"
_CANVAS = "#f6f6f4"
_SURFACE_2 = "#f1f1ee"
_FONT = "-apple-system,'Segoe UI',Roboto,Helvetica,Arial,sans-serif"


@functools.lru_cache(maxsize=1)
def _logo_bytes() -> bytes | None:
    try:
        return _LOGO_PATH.read_bytes()
    except OSError:
        return None


def _base(base_url: str | None) -> str:
    """Link origin: the caller's base (browser Origin from the API route),
    falling back to the configured APP_URL for non-browser callers."""
    return (base_url or settings.APP_URL).rstrip("/")


def _expiry_note() -> str:
    return f"This link expires in {settings.EMAIL_TOKEN_EXPIRE_HOURS} hours."


def _p(text: str) -> str:
    return (
        f'<p style="margin:0 0 14px;font-family:{_FONT};font-size:14px;'
        f'line-height:22px;color:{_INK_2};">{escape(text)}</p>'
    )


def _note(text: str) -> str:
    return (
        f'<p style="margin:0 0 4px;font-family:{_FONT};font-size:12px;'
        f'line-height:18px;color:{_INK_3};">{escape(text)}</p>'
    )


def _button(label: str, href: str) -> str:
    # table-cell button: the only form Outlook renders as a real button.
    return (
        '<table role="presentation" cellpadding="0" cellspacing="0" border="0"'
        ' style="margin:6px 0 20px;"><tr>'
        f'<td style="border-radius:6px;background:{_ACCENT};">'
        f'<a href="{escape(href, quote=True)}" style="display:inline-block;'
        f'padding:11px 24px;font-family:{_FONT};font-size:14px;line-height:20px;'
        f'font-weight:600;color:#ffffff;text-decoration:none;">'
        f"{escape(label)}</a></td></tr></table>"
    )


def _fallback_link(url: str) -> str:
    return (
        f'<p style="margin:0 0 16px;font-family:{_FONT};font-size:12px;'
        f'line-height:18px;color:{_INK_3};">Or paste this link into your '
        f'browser:<br><a href="{escape(url, quote=True)}" '
        f'style="color:{_ACCENT};word-break:break-all;">{escape(url)}</a></p>'
    )


def _token_box(token: str) -> str:
    return (
        '<table role="presentation" cellpadding="0" cellspacing="0" border="0"'
        ' width="100%" style="margin:0 0 18px;"><tr>'
        f'<td style="background:{_SURFACE_2};border:1px solid {_LINE};'
        'border-radius:6px;padding:10px 14px;font-family:Menlo,Consolas,'
        "monospace;font-size:13px;line-height:19px;color:"
        f"{_INK};word-break:break-all;\">{escape(token)}</td></tr></table>"
    )


def _layout(*, preheader: str, heading: str, content: str, footer_note: str) -> str:
    """Wrap mail content in the TaskFlow card: accent bar, logo header,
    heading, content, and a footer carrying the send date."""
    now = datetime.now(UTC)
    sent_on = f"{now:%B} {now.day}, {now.year}"
    logo = (
        '<td style="padding-right:10px;"><img'
        f' src="cid:{_LOGO_CID}" width="32" height="32" alt="" style="display:block;'
        'border:0;outline:none;text-decoration:none;"></td>'
        if _logo_bytes() is not None
        else ""
    )
    return f"""<!doctype html>
<html>
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>{escape(heading)}</title>
</head>
<body style="margin:0;padding:0;background:{_CANVAS};">
<div style="display:none;max-height:0;overflow:hidden;opacity:0;font-family:{_FONT};font-size:1px;color:{_CANVAS};">{escape(preheader)}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:{_CANVAS};">
<tr><td align="center" style="padding:24px 12px;">
<table role="presentation" width="600" cellpadding="0" cellspacing="0" border="0" style="width:600px;max-width:100%;background:#ffffff;border:1px solid {_LINE};border-radius:10px;">
<tr><td style="height:4px;line-height:4px;font-size:0;background:{_ACCENT};border-radius:9px 9px 0 0;">&nbsp;</td></tr>
<tr><td style="padding:24px 32px 16px;">
<table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr>
{logo}<td style="vertical-align:middle;font-family:{_FONT};font-size:17px;font-weight:600;color:{_INK};letter-spacing:-0.01em;">TaskFlow</td>
</tr></table>
</td></tr>
<tr><td style="padding:8px 32px;">
<h1 style="margin:0 0 12px;font-family:{_FONT};font-size:20px;line-height:27px;font-weight:600;color:{_INK};">{escape(heading)}</h1>
{content}
</td></tr>
<tr><td style="padding:16px 32px 26px;border-top:1px solid {_LINE};">
<div style="font-family:{_FONT};font-size:12px;line-height:18px;color:{_INK_3};">TaskFlow · Sent on {sent_on}</div>
<div style="font-family:{_FONT};font-size:12px;line-height:18px;color:{_INK_3};margin-top:4px;">{escape(footer_note)}</div>
</td></tr>
</table>
</td></tr>
</table>
</body>
</html>"""


def _send(to: str, subject: str, text_body: str, html_body: str) -> None:
    if not settings.SMTP_HOST:
        logger.info("[email] to=%s subject=%r body=%s", to, subject, text_body)
        return
    try:
        msg = EmailMessage()
        msg["From"] = settings.SMTP_FROM
        msg["To"] = to
        msg["Subject"] = subject
        msg.set_content(text_body)
        html_part = EmailMessage()
        html_part.set_content(html_body, subtype="html")
        msg.make_alternative()
        msg.attach(html_part)
        logo = _logo_bytes()
        if logo is not None:
            html_part.add_related(logo, maintype="image", subtype="png", cid=_LOGO_CID)
        with smtplib.SMTP(settings.SMTP_HOST, settings.SMTP_PORT, timeout=10) as server:
            if settings.SMTP_TLS:
                server.starttls()
            if settings.SMTP_USER:
                server.login(settings.SMTP_USER, settings.SMTP_PASSWORD or "")
            server.send_message(msg)
    except Exception:  # never break a request because of email
        logger.exception("SMTP send failed for %s", to)


def send_verification(
    to: str, username: str, token: str, base_url: str | None = None
) -> None:
    """Registration / verification-resend mail: one-click verify CTA."""
    url = f"{_base(base_url)}/verify-email?token={token}"
    subject = "Verify your TaskFlow email"
    text_body = (
        f"Welcome {username}! Verify your email address:\n\n"
        f"{url}\n\n{_expiry_note()}"
    )
    html_body = _layout(
        preheader=subject,
        heading="Verify your email",
        content=(
            _p(f"Welcome {username}! Click the button below to verify your "
               "email address.")
            + _button("Verify email", url)
            + _fallback_link(url)
            + _note(_expiry_note())
        ),
        footer_note="You're receiving this because a TaskFlow account was "
                    "created for this address.",
    )
    _send(to, subject, text_body, html_body)


def send_password_reset(to: str, token: str, base_url: str | None = None) -> None:
    """Password-reset mail: one-click CTA plus the raw token as copy-paste
    fallback (the reset page reads the token from ``?token=``)."""
    url = f"{_base(base_url)}/reset-password?token={token}"
    subject = "Reset your TaskFlow password"
    text_body = (
        "Reset your TaskFlow password.\n\n"
        f"Open this link to choose a new password (expires in "
        f"{settings.EMAIL_TOKEN_EXPIRE_HOURS} hours):\n{url}\n\n"
        f"Your reset token: {token}"
    )
    html_body = _layout(
        preheader=subject,
        heading="Reset your password",
        content=(
            _p("A password reset was requested for your TaskFlow account. "
               "Click the button below to choose a new password.")
            + _button("Reset password", url)
            + _note("Or paste this token on the reset page:")
            + _token_box(token)
            + _fallback_link(url)
            + _note(_expiry_note())
        ),
        footer_note="You're receiving this because a password reset was "
                    "requested for your account.",
    )
    _send(to, subject, text_body, html_body)