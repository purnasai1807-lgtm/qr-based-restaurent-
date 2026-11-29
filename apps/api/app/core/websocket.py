from __future__ import annotations

import asyncio
import json
import logging
from collections import defaultdict
from datetime import datetime, timezone
from typing import Any

from fastapi import WebSocket

logger = logging.getLogger(__name__)


class RealtimeHub:
    """
    Tenant- and branch-namespaced WebSocket broadcast hub.
    Room format:
      - tenant:{tenant_id}:branch:{branch_id}:{channel}  (channels: kds, waiter, pos, floor)
      - session:{session_id}                              (customer live order/bill tracking)
    """

    def __init__(self) -> None:
        self._rooms: dict[str, set[WebSocket]] = defaultdict(set)
        self._lock = asyncio.Lock()

    async def connect(self, room: str, websocket: WebSocket) -> None:
        await websocket.accept()
        async with self._lock:
            self._rooms[room].add(websocket)

    async def disconnect(self, room: str, websocket: WebSocket) -> None:
        async with self._lock:
            if room in self._rooms:
                self._rooms[room].discard(websocket)
                if not self._rooms[room]:
                    del self._rooms[room]

    async def broadcast(self, room: str, event_type: str, payload: dict[str, Any]) -> None:
        message = json.dumps(
            {
                "event": event_type,
                "timestamp": datetime.now(timezone.utc).isoformat(),
                "payload": payload,
            },
            default=str,
        )
        async with self._lock:
            sockets = list(self._rooms.get(room, set()))

        dead: list[WebSocket] = []
        for ws in sockets:
            try:
                await ws.send_text(message)
            except Exception:
                dead.append(ws)
        if dead:
            async with self._lock:
                for ws in dead:
                    self._rooms.get(room, set()).discard(ws)

    def emit_sync(self, room: str, event_type: str, payload: dict[str, Any]) -> None:
        """Fire-and-forget broadcast helper callable from synchronous FastAPI endpoints."""
        try:
            loop = asyncio.get_running_loop()
            loop.create_task(self.broadcast(room, event_type, payload))
        except RuntimeError:
            # No active event loop (e.g., synchronous worker / unit test)
            pass

    def emit_branch_event(
        self,
        tenant_id: str,
        branch_id: str,
        channels: list[str],
        event_type: str,
        payload: dict[str, Any],
    ) -> None:
        for ch in channels:
            self.emit_sync(f"tenant:{tenant_id}:branch:{branch_id}:{ch}", event_type, payload)

    def emit_session_event(self, session_id: str, event_type: str, payload: dict[str, Any]) -> None:
        self.emit_sync(f"session:{session_id}", event_type, payload)


hub = RealtimeHub()
