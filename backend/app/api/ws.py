"""WebSocket endpoint: ws://host/ws?token=<access_token>.

Security model:
- The access token is validated on connect, from the `Authorization` bearer
  header first and the `?token=` query param second (browsers cannot set
  request headers on a WebSocket, so the query carriage stays; the header
  keeps the JWT out of the request line for non-browser clients — pentest
  #381, CWE-598). Invalid/expired tokens are accepted at the HTTP level and
  then closed with code 4401 — closing *before* accept surfaces as an HTTP
  403 handshake failure, which browsers report as code 1006 and clients can
  never key on.
- A live socket re-resolves its accessible project set and re-checks token
  expiry AND the session epoch at least every ``SCOPE_REFRESH_SECONDS``, so
  membership changes, credential expiry, logout/password-reset revocation
  and user deletion cannot leave a stale socket behind (audit-3 F2).
- The token itself is never logged (it rides in the query string).
"""
from __future__ import annotations

import asyncio
import logging
import time

from fastapi import APIRouter, Depends, HTTPException, WebSocket, WebSocketDisconnect
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.database import SessionLocal, get_db
from app.core.security import ACCESS, TokenError, decode_token
from app.models import User
from app.repositories import project_repo
from app.services.ws_manager import manager

logger = logging.getLogger("taskflow.ws")

router = APIRouter()

# The client pings every 25 s; the receive timeout guarantees a scope refresh
# and expiry check even for silent clients.
SCOPE_REFRESH_SECONDS = 30.0


def _handshake_token(ws: WebSocket) -> tuple[str | None, bool]:
    """`(token, from_header)` — header first, `?token=` second.

    The header carriage accepts the token with or without the ``Bearer``
    scheme (pentest #381 re-test). It also marks the credential as
    non-browser: such clients can key on a handshake HTTP failure, which
    the query carriage cannot, so an invalid header token fails the
    handshake with 401 instead of the accept-then-4401 close.
    """
    header = ws.headers.get("authorization") or ""
    if header.lower().startswith("bearer "):
        value = header[7:].strip()
        return value or None, True
    # A scheme-less header is the bare token; anything with a space is a
    # different scheme (Basic …) and carries no TaskFlow credential.
    if header and " " not in header:
        return header, True
    return ws.query_params.get("token"), False


@router.websocket("/ws")
async def websocket_endpoint(
    ws: WebSocket,
    db: AsyncSession = Depends(get_db),
):
    token, from_header = _handshake_token(ws)
    user: User | None = None
    expires_at = 0.0
    token_epoch = 0
    if token:
        try:
            claims = decode_token(token, ACCESS)
            expires_at = float(claims.get("exp", 0))
            token_epoch = int(claims.get("epoch", 0))
            user = await db.get(User, int(claims["sub"]))
            if user is not None and token_epoch < int(user.token_epoch or 0):
                # Logout or password reset bumped the epoch after this token
                # was issued — same revocation rule as the HTTP dependency
                # (app/core/deps.py, audit-3 F2).
                user = None
        except (TokenError, ValueError, TypeError):
            # TokenError: bad/expired/wrong-type JWT. ValueError/TypeError:
            # a well-signed token whose "sub"/"exp" claims are not usable
            # numbers — previously this escaped the handler and surfaced as
            # a handshake failure instead of the intended 4401 close.
            user = None
    if user is None or expires_at <= time.time():
        if from_header:
            # Non-browser clients can key on the handshake failure itself.
            raise HTTPException(status_code=401, detail="Invalid or expired token")
        # Browser clients cannot: a pre-accept 403 surfaces as code 1006,
        # so accept first and let the 4401 close code be delivered.
        await ws.accept()
        await ws.close(code=4401)
        return

    await ws.accept()
    if manager.at_capacity(user.id):
        # Per-user socket cap (audit-4 B-P3-4): WS handshakes bypass the
        # rate-limit middleware, so enforce it here. Accept first so the
        # close code is actually delivered (same pattern as 4401).
        logger.info("ws rejected user=%s reason=socket_cap", user.id)
        await ws.close(code=4429)
        return
    project_ids = await project_repo.accessible_project_ids(db, user.id)
    # Release the request transaction/connection for the socket's lifetime;
    # later scope refreshes use short-lived sessions of their own.
    await db.commit()
    if not manager.connect(ws, user.id, project_ids):
        # Lost a concurrent-connect race for the last slot.
        await ws.close(code=4429)
        return
    logger.info("ws connected user=%s projects=%d", user.id, len(project_ids))

    last_refresh = time.monotonic()
    try:
        while True:
            message: object = None
            try:
                message = await asyncio.wait_for(
                    ws.receive_json(), timeout=SCOPE_REFRESH_SECONDS
                )
            except TimeoutError:
                pass  # silent client — fall through to the refresh/expiry check
            except WebSocketDisconnect:
                break
            except ValueError:
                pass  # ignore malformed frames

            if time.time() >= expires_at:
                logger.info("ws closed user=%s reason=token_expired", user.id)
                await ws.close(code=4401)
                break

            now = time.monotonic()
            if now - last_refresh >= SCOPE_REFRESH_SECONDS:
                async with SessionLocal() as session:
                    # Re-check revocation on every scope refresh (audit-3 F2):
                    # a socket established before logout must not keep
                    # receiving events until the token naturally expires.
                    current = await session.get(User, user.id)
                    if current is None or token_epoch < int(current.token_epoch or 0):
                        logger.info(
                            "ws closed user=%s reason=session_revoked", user.id
                        )
                        await ws.close(code=4401)
                        return
                    project_ids = await project_repo.accessible_project_ids(session, user.id)
                manager.update_projects(ws, project_ids)
                last_refresh = now
                logger.debug("ws scope refreshed user=%s projects=%d", user.id, len(project_ids))

            if isinstance(message, dict) and message.get("type") == "ping":
                await ws.send_json({"type": "pong"})
    except WebSocketDisconnect:
        pass
    finally:
        manager.disconnect(ws)
        logger.info("ws disconnected user=%s", user.id)