"""WebSocket endpoint: ws://host/ws?token=<access_token>."""
from __future__ import annotations

import logging

from fastapi import APIRouter, Depends, WebSocket, WebSocketDisconnect
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.database import get_db
from app.core.security import ACCESS, TokenError, decode_token
from app.models import User
from app.repositories import project_repo
from app.services.ws_manager import manager

logger = logging.getLogger("taskflow.ws")

router = APIRouter()


async def _user_from_token(db: AsyncSession, token: str | None) -> User | None:
    if not token:
        return None
    try:
        claims = decode_token(token, ACCESS)
    except TokenError:
        return None
    return await db.get(User, int(claims["sub"]))


@router.websocket("/ws")
async def websocket_endpoint(
    ws: WebSocket,
    token: str | None = None,
    db: AsyncSession = Depends(get_db),
):
    user = await _user_from_token(db, token)
    if user is None:
        await ws.close(code=4401)
        return
    await ws.accept()
    project_ids = await project_repo.accessible_project_ids(db, user.id)
    # Release the DB transaction/connection for the lifetime of the socket.
    await db.commit()
    manager.connect(ws, user.id, project_ids)
    try:
        while True:
            try:
                message = await ws.receive_json()
            except WebSocketDisconnect:
                break
            except ValueError:
                continue  # ignore malformed frames
            if isinstance(message, dict) and message.get("type") == "ping":
                await ws.send_json({"type": "pong"})
    except WebSocketDisconnect:
        pass
    finally:
        manager.disconnect(ws)
