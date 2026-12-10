"""WebSocket endpoint: ws://host/ws?token=<access_token>.

Security model:
- The access token is validated on connect. Invalid/expired tokens are
  accepted at the HTTP level and then closed with code 4401 — closing
  *before* accept surfaces as an HTTP 403 handshake failure, which browsers
  report as code 1006 and clients can never key on.
- A live socket re-resolves its accessible project set and re-checks token
  expiry at least every ``SCOPE_REFRESH_SECONDS``, so membership changes and
  credential expiry cannot leave a stale, over-broad socket behind.
- The token itself is never logged (it rides in the query string).
"""
from __future__ import annotations

import asyncio
import logging
import time

from fastapi import APIRouter, Depends, WebSocket, WebSocketDisconnect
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


@router.websocket("/ws")
async def websocket_endpoint(
    ws: WebSocket,
    token: str | None = None,
    db: AsyncSession = Depends(get_db),
):
    user: User | None = None
    expires_at = 0.0
    if token:
        try:
            claims = decode_token(token, ACCESS)
            expires_at = float(claims.get("exp", 0))
            user = await db.get(User, int(claims["sub"]))
        except (TokenError, ValueError, TypeError):
            # TokenError: bad/expired/wrong-type JWT. ValueError/TypeError:
            # a well-signed token whose "sub"/"exp" claims are not usable
            # numbers — previously this escaped the handler and surfaced as
            # a handshake failure instead of the intended 4401 close.
            user = None
    if user is None or expires_at <= time.time():
        # Accept first so the 4401 close code is actually delivered.
        await ws.accept()
        await ws.close(code=4401)
        return

    await ws.accept()
    project_ids = await project_repo.accessible_project_ids(db, user.id)
    # Release the request transaction/connection for the socket's lifetime;
    # later scope refreshes use short-lived sessions of their own.
    await db.commit()
    manager.connect(ws, user.id, project_ids)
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