from __future__ import annotations

from fastapi import APIRouter, Query, WebSocket, WebSocketDisconnect
from sqlalchemy import select

from app.core.database import SessionLocal
from app.core.rbac import resolve_auth_context_from_token
from app.core.websocket import hub
from app.models.dining import DiningSession
from app.models.restaurant import Branch

router = APIRouter(tags=["Real-Time WebSockets"])


@router.websocket("/ws/branch/{branch_id}")
async def branch_ws(
    websocket: WebSocket,
    branch_id: str,
    token: str = Query(...),
    channel: str = Query(default="floor"),
):
    if channel not in ("kds", "waiter", "pos", "floor"):
        await websocket.close(code=1008)
        return

    db = SessionLocal()
    try:
        ctx = resolve_auth_context_from_token(token, db)
        tenant_id = ctx.assert_tenant_context()
        ctx.assert_branch_access(branch_id)
        branch = db.scalar(select(Branch).where(Branch.id == branch_id, Branch.tenant_id == tenant_id))
        if not branch:
            await websocket.close(code=1008)
            return
    except Exception:
        await websocket.close(code=1008)
        return
    finally:
        db.close()

    room = f"tenant:{tenant_id}:branch:{branch_id}:{channel}"
    await hub.connect(room, websocket)
    try:
        while True:
            msg = await websocket.receive_text()
            if msg == "ping":
                await websocket.send_text('{"event":"pong"}')
    except WebSocketDisconnect:
        await hub.disconnect(room, websocket)


@router.websocket("/ws/session/{session_token}")
async def customer_session_ws(websocket: WebSocket, session_token: str):
    db = SessionLocal()
    try:
        sess = db.scalar(select(DiningSession).where(DiningSession.session_token == session_token))
        if not sess:
            await websocket.close(code=1008)
            return
        session_id = sess.id
    finally:
        db.close()

    room = f"session:{session_id}"
    await hub.connect(room, websocket)
    try:
        while True:
            msg = await websocket.receive_text()
            if msg == "ping":
                await websocket.send_text('{"event":"pong"}')
    except WebSocketDisconnect:
        await hub.disconnect(room, websocket)
