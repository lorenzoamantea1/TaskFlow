"""WebSocket ConnectionManager: connections keyed by user id with the set of
project ids each socket may see (computed at connect time)."""
from __future__ import annotations

import logging

from fastapi import WebSocket

logger = logging.getLogger("taskflow.ws")

#: Cap on concurrent sockets per user. The rate-limit middleware skips WS
#: scopes entirely (audit-4 B-P3-4), so without this one valid token could
#: open unbounded sockets — each an accepted connection with a receive loop.
#: 5 covers a realistic multi-tab/multi-device footprint with headroom.
MAX_SOCKETS_PER_USER = 5


class ConnectionManager:
    def __init__(self) -> None:
        # user_id -> sockets
        self._by_user: dict[int, set[WebSocket]] = {}
        # socket -> accessible project ids
        self._projects: dict[int, set[int]] = {}
        # socket -> user id
        self._ws_user: dict[int, int] = {}

    def at_capacity(self, user_id: int) -> bool:
        """Cheap pre-check so an over-cap handshake can skip the project-id
        query. Authoritative enforcement still happens in ``connect``."""
        sockets = self._by_user.get(user_id)
        return sockets is not None and len(sockets) >= MAX_SOCKETS_PER_USER

    def connect(self, ws: WebSocket, user_id: int, project_ids: set[int]) -> bool:
        """Register a socket; returns False when the user is at the cap
        (audit-4 B-P3-4). Callers close the socket with 4429."""
        sockets = self._by_user.setdefault(user_id, set())
        if len(sockets) >= MAX_SOCKETS_PER_USER:
            return False
        sockets.add(ws)
        self._projects[id(ws)] = project_ids
        self._ws_user[id(ws)] = user_id
        return True

    def update_projects(self, ws: WebSocket, project_ids: set[int]) -> None:
        """Re-resolve a live socket's visible projects (scope refresh)."""
        if id(ws) in self._ws_user:
            self._projects[id(ws)] = project_ids

    def disconnect(self, ws: WebSocket) -> None:
        uid = self._ws_user.pop(id(ws), None)
        self._projects.pop(id(ws), None)
        if uid is not None and uid in self._by_user:
            self._by_user[uid].discard(ws)
            if not self._by_user[uid]:
                del self._by_user[uid]

    async def close_all(self) -> None:
        """Close every open socket (app shutdown)."""
        for sockets in list(self._by_user.values()):
            for ws in list(sockets):
                try:
                    await ws.close(code=1001)
                except Exception:  # pragma: no cover - best effort on shutdown
                    pass
        self._by_user.clear()
        self._projects.clear()
        self._ws_user.clear()

    async def _send(self, ws: WebSocket, event: dict) -> None:
        try:
            await ws.send_json(event)
        except Exception:  # dead socket: drop it
            self.disconnect(ws)

    async def dispatch(self, event: dict) -> None:
        event = dict(event)
        target_user = event.pop("_user_id", None)
        etype = event.get("type", "")
        if etype == "notification.new" or target_user is not None:
            if target_user is None:
                return
            for ws in list(self._by_user.get(int(target_user), ())):
                await self._send(ws, event)
            return
        project_id = event.get("project_id")
        if project_id is None:
            return
        for _user_id, sockets in list(self._by_user.items()):
            for ws in list(sockets):
                if project_id in self._projects.get(id(ws), set()):
                    await self._send(ws, event)


manager = ConnectionManager()
