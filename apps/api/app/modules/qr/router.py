from __future__ import annotations

from urllib.parse import urlparse
import io
from datetime import datetime, timedelta, timezone
from typing import Optional

import segno
from fastapi import APIRouter, Depends, Header, HTTPException, Query, Request, Response, status
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.core.audit import record_audit
from app.core.config import get_settings
from app.core.database import get_db, lock_query
from app.core.rbac import AuthContext, require_permissions
from app.core.redis_store import store
from app.core.security import generate_join_pin, generate_opaque_token
from app.core.websocket import hub
from app.models.dining import DiningSession, Reservation
from app.models.enums import ReservationStatus, TableStatus
from app.models.platform import Tenant
from app.models.restaurant import Branch, DiningTable, Floor, QrCode, Restaurant

router = APIRouter(tags=["QR Code System"])

RESERVED_MESSAGE = "This table is reserved. Please contact restaurant staff for assistance."


class StartSessionRequest(BaseModel):
    guest_count: int = Field(default=2, ge=1, le=50)
    guest_name: Optional[str] = Field(default=None, max_length=180)


class VerifyReservationRequest(BaseModel):
    reservation_code: Optional[str] = None
    check_in_token: Optional[str] = None
    guest_phone_last4: Optional[str] = None


class JoinSessionRequest(BaseModel):
    join_pin: str = Field(min_length=4, max_length=12)


class RegenerateQrRequest(BaseModel):
    reason: Optional[str] = Field(default="Manual regeneration", max_length=200)


def _as_utc(dt: datetime) -> datetime:
    return dt if dt.tzinfo else dt.replace(tzinfo=timezone.utc)


def _find_blocking_reservation(
    db: Session, table: DiningTable, restaurant: Restaurant, now: datetime
) -> Optional[Reservation]:
    policy = restaurant.reservation_policy or {}
    walk_in_buffer = int(policy.get("walk_in_buffer_before_reservation_minutes", 60))
    allow_walk_in_before = bool(policy.get("allow_walk_in_before_reservation", True))

    upcoming = list(
        db.scalars(
            select(Reservation)
            .where(
                Reservation.table_id == table.id,
                Reservation.status.in_([ReservationStatus.CONFIRMED.value, ReservationStatus.PENDING.value]),
            )
            .order_by(Reservation.start_time.asc())
        )
    )
    for res in upcoming:
        start = _as_utc(res.start_time)
        end = _as_utc(res.end_time)
        if start <= now <= end:
            return res
        if now < start:
            if not allow_walk_in_before:
                if start - now <= timedelta(hours=4):
                    return res
            elif start - now < timedelta(minutes=walk_in_buffer):
                return res
    return None


def _resolve_qr_entities(db: Session, token: str):
    qr = db.scalar(select(QrCode).where(QrCode.token == token, QrCode.is_active.is_(True)))
    if not qr:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="This QR code is invalid or has been replaced.")

    tenant = db.get(Tenant, qr.tenant_id)
    restaurant = db.scalar(select(Restaurant).where(Restaurant.tenant_id == qr.tenant_id))
    branch = db.get(Branch, qr.branch_id)
    floor = db.get(Floor, qr.floor_id)
    table = db.get(DiningTable, qr.table_id)

    if not tenant or tenant.status == "SUSPENDED" or not restaurant or not restaurant.is_active:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="This restaurant is currently unavailable.")
    if not branch or not branch.is_active or not branch.is_accepting_orders:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="This branch is currently closed for ordering.")
    if not table or not table.is_active or table.status == TableStatus.OUT_OF_SERVICE.value:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="This table is currently out of service.")

    return qr, tenant, restaurant, branch, floor, table


@router.get("/branches/{branch_id}/qr-codes")
def list_branch_qr_codes(
    branch_id: str,
    ctx: AuthContext = Depends(require_permissions("qr:read")),
    db: Session = Depends(get_db),
):
    tenant_id = ctx.assert_tenant_context()
    ctx.assert_branch_access(branch_id)
    branch = db.scalar(select(Branch).where(Branch.id == branch_id, Branch.tenant_id == tenant_id))
    if not branch:
        raise HTTPException(status_code=404, detail="Branch not found.")

    settings = get_settings()
    floors = {f.id: f for f in db.scalars(select(Floor).where(Floor.branch_id == branch_id))}
    tables = {t.id: t for t in db.scalars(select(DiningTable).where(DiningTable.branch_id == branch_id))}
    qrs = list(
        db.scalars(
            select(QrCode)
            .where(QrCode.tenant_id == tenant_id, QrCode.branch_id == branch_id, QrCode.is_active.is_(True))
            .order_by(QrCode.created_at.asc())
        )
    )
    return [
        {
            "id": q.id,
            "table_id": q.table_id,
            "table_code": tables[q.table_id].code if q.table_id in tables else "",
            "table_name": tables[q.table_id].name if q.table_id in tables else "",
            "floor_name": floors[q.floor_id].name if q.floor_id in floors else "",
            "token": q.token,
            "scan_url": f"{settings.PUBLIC_APP_URL}/q/{q.token}",
            "svg_url": f"{settings.API_V1_PREFIX}/qr-codes/{q.id}/svg",
            "created_at": q.created_at,
        }
        for q in qrs
        if q.table_id in tables and tables[q.table_id].is_active
    ]


@router.post("/branches/{branch_id}/qr-codes/bulk-generate")
def bulk_generate_qr_codes(
    branch_id: str,
    ctx: AuthContext = Depends(require_permissions("qr:manage")),
    db: Session = Depends(get_db),
):
    tenant_id = ctx.assert_tenant_context()
    ctx.assert_branch_access(branch_id)
    branch = db.scalar(select(Branch).where(Branch.id == branch_id, Branch.tenant_id == tenant_id))
    if not branch:
        raise HTTPException(status_code=404, detail="Branch not found.")

    tables = list(
        db.scalars(
            select(DiningTable).where(
                DiningTable.tenant_id == tenant_id,
                DiningTable.branch_id == branch_id,
                DiningTable.is_active.is_(True),
            )
        )
    )
    existing_table_ids = set(
        db.scalars(select(QrCode.table_id).where(QrCode.branch_id == branch_id, QrCode.is_active.is_(True)))
    )
    generated = 0
    for t in tables:
        if t.id not in existing_table_ids:
            db.add(
                QrCode(
                    tenant_id=tenant_id,
                    branch_id=branch_id,
                    floor_id=t.floor_id,
                    table_id=t.id,
                    token=generate_opaque_token(32),
                    is_active=True,
                )
            )
            generated += 1

    record_audit(db, action="QR_BULK_GENERATED", entity_type="Branch", entity_id=branch_id, ctx=ctx, after={"generated": generated, "total_tables": len(tables)})
    db.commit()
    return {"branch_id": branch_id, "newly_generated": generated, "total_active_tables": len(tables)}


@router.post("/tables/{table_id}/qr-code/regenerate")
def regenerate_table_qr(
    table_id: str,
    payload: RegenerateQrRequest,
    ctx: AuthContext = Depends(require_permissions("qr:manage")),
    db: Session = Depends(get_db),
):
    tenant_id = ctx.assert_tenant_context()
    table = db.scalar(select(DiningTable).where(DiningTable.id == table_id, DiningTable.tenant_id == tenant_id))
    if not table:
        raise HTTPException(status_code=404, detail="Table not found.")
    ctx.assert_branch_access(table.branch_id)

    now = datetime.now(timezone.utc)
    old_qrs = list(db.scalars(select(QrCode).where(QrCode.table_id == table.id, QrCode.is_active.is_(True))))
    for old in old_qrs:
        old.is_active = False
        old.revoked_at = now
        old.revoked_reason = payload.reason
    db.flush()

    new_qr = QrCode(
        tenant_id=tenant_id,
        branch_id=table.branch_id,
        floor_id=table.floor_id,
        table_id=table.id,
        token=generate_opaque_token(32),
        is_active=True,
    )
    db.add(new_qr)
    db.flush()
    record_audit(
        db,
        action="QR_REGENERATED",
        entity_type="DiningTable",
        entity_id=table.id,
        ctx=ctx,
        after={"new_qr_id": new_qr.id, "reason": payload.reason},
    )
    db.commit()
    settings = get_settings()
    return {
        "id": new_qr.id,
        "table_id": table.id,
        "token": new_qr.token,
        "scan_url": f"{settings.PUBLIC_APP_URL}/q/{new_qr.token}",
    }


def _safe_base_url(base_url: Optional[str], default_url: str) -> str:
    candidate = (base_url or default_url).strip().rstrip("/")
    parsed = urlparse(candidate)
    if parsed.scheme in ("http", "https") and parsed.netloc:
        return f"{parsed.scheme}://{parsed.netloc}"
    return default_url.rstrip("/")


@router.get("/public/app-origin")
def get_public_app_origin():
    settings = get_settings()
    return {"public_app_url": settings.PUBLIC_APP_URL.rstrip("/")}


@router.get("/qr-codes/{qr_id}/svg")
def download_qr_svg(
    qr_id: str,
    base_url: Optional[str] = Query(default=None),
    ctx: AuthContext = Depends(require_permissions("qr:read")),
    db: Session = Depends(get_db),
):
    tenant_id = ctx.assert_tenant_context()
    qr = db.scalar(select(QrCode).where(QrCode.id == qr_id, QrCode.tenant_id == tenant_id, QrCode.is_active.is_(True)))
    if not qr:
        raise HTTPException(status_code=404, detail="QR code not found.")
    ctx.assert_branch_access(qr.branch_id)
    settings = get_settings()
    origin = _safe_base_url(base_url, settings.PUBLIC_APP_URL)
    scan_url = f"{origin}/q/{qr.token}"
    qr_obj = segno.make(scan_url, error="m")
    buf = io.BytesIO()
    qr_obj.save(buf, kind="svg", scale=7, border=2, xmldecl=True)
    return Response(content=buf.getvalue(), media_type="image/svg+xml")


@router.get("/public/qr/{token}/svg")
def public_qr_svg(
    token: str,
    base_url: Optional[str] = Query(default=None),
    db: Session = Depends(get_db),
):
    """Render a real, scannable SVG QR code for an active opaque table token."""
    qr = db.scalar(select(QrCode).where(QrCode.token == token, QrCode.is_active.is_(True)))
    if not qr:
        raise HTTPException(status_code=404, detail="QR code not found or revoked.")
    settings = get_settings()
    origin = _safe_base_url(base_url, settings.PUBLIC_APP_URL)
    scan_url = f"{origin}/q/{qr.token}"
    qr_obj = segno.make(scan_url, error="m")
    buf = io.BytesIO()
    qr_obj.save(buf, kind="svg", scale=7, border=2, xmldecl=True)
    return Response(
        content=buf.getvalue(),
        media_type="image/svg+xml",
        headers={"Cache-Control": "public, max-age=120"},
    )


@router.get("/public/qr/{token}")
def resolve_public_qr(
    token: str,
    request: Request,
    x_session_token: Optional[str] = Header(default=None),
    db: Session = Depends(get_db),
):
    settings = get_settings()
    ip = request.client.host if request.client else "unknown"
    if not store.allow_request(f"qr:resolve:{ip}", settings.RATE_LIMIT_DEFAULT_PER_MINUTE):
        raise HTTPException(status_code=429, detail="Too many requests.")

    _, _, restaurant, branch, floor, table = _resolve_qr_entities(db, token)
    now = datetime.now(timezone.utc)

    # Check active dining session first
    active_session = db.scalar(
        select(DiningSession).where(
            DiningSession.table_id == table.id,
            DiningSession.status.in_(["ACTIVE", "BILL_REQUESTED", "PAYMENT_PENDING"]),
        )
    )

    # IMPORTANT: Never expose internal database UUIDs or another guest's private info!
    base_response = {
        "restaurant": {
            "name": restaurant.name,
            "logo_url": restaurant.logo_url,
            "brand_primary_color": restaurant.brand_primary_color,
            "brand_accent_color": restaurant.brand_accent_color,
            "currency": restaurant.currency,
            "language": restaurant.language,
            "veg_filter_enabled": restaurant.veg_filter_enabled,
            "feedback_enabled": restaurant.feedback_enabled,
            "loyalty_enabled": restaurant.loyalty_enabled,
            "enabled_order_types": restaurant.enabled_order_types,
            "enabled_payment_methods": restaurant.enabled_payment_methods,
        },
        "branch": {"name": branch.name},
        "floor": {"name": floor.name},
        "table": {"code": table.code, "name": table.name, "capacity": table.capacity, "status": table.status},
    }

    if active_session:
        # Only recognize the caller as part of the session if they hold the exact opaque X-Session-Token
        if x_session_token and x_session_token == active_session.session_token:
            return {
                **base_response,
                "experience": "SESSION_JOINED",
                "session_status": active_session.status,
                "join_pin": active_session.join_pin,
                "message": "Welcome back to your table.",
            }
        return {
            **base_response,
            "experience": "SESSION_ACTIVE",
            "requires_join_pin": True,
            "message": "This table already has an active dining session. Enter the 6-digit table PIN to join, or contact staff.",
        }

    # Check cleaning state
    if table.status == TableStatus.CLEANING.value:
        return {
            **base_response,
            "experience": "TABLE_CLEANING",
            "message": "This table is currently being prepared for the next guests. Please check with our staff.",
        }

    # Check reservation protection
    blocking_res = _find_blocking_reservation(db, table, restaurant, now)
    if table.status == TableStatus.RESERVED.value or blocking_res is not None:
        return {
            **base_response,
            "experience": "TABLE_RESERVED",
            "can_verify_reservation": True,
            "message": RESERVED_MESSAGE,
        }

    return {
        **base_response,
        "experience": "READY_TO_START",
        "message": "Table is ready. Tap Start Dining to browse the menu and order.",
    }


@router.post("/public/qr/{token}/start-session", status_code=status.HTTP_201_CREATED)
def start_walkin_session(
    token: str,
    payload: StartSessionRequest,
    db: Session = Depends(get_db),
):
    qr, _, restaurant, branch, _, table = _resolve_qr_entities(db, token)
    now = datetime.now(timezone.utc)

    # Lock table row to serialize concurrent scans
    locked_table = db.scalar(lock_query(select(DiningTable).where(DiningTable.id == table.id), db))
    assert locked_table is not None

    if locked_table.status == TableStatus.CLEANING.value:
        raise HTTPException(status_code=409, detail="This table is currently being cleaned. Please contact staff.")

    existing = db.scalar(
        select(DiningSession).where(
            DiningSession.table_id == locked_table.id,
            DiningSession.status.in_(["ACTIVE", "BILL_REQUESTED", "PAYMENT_PENDING"]),
        )
    )
    if existing:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="This table already has an active dining session. Use the 6-digit table PIN to join.",
        )

    blocking_res = _find_blocking_reservation(db, locked_table, restaurant, now)
    if locked_table.status == TableStatus.RESERVED.value or blocking_res is not None:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail=RESERVED_MESSAGE)

    session = DiningSession(
        tenant_id=qr.tenant_id,
        branch_id=branch.id,
        table_id=locked_table.id,
        guest_name=payload.guest_name,
        guest_count=payload.guest_count,
        session_token=generate_opaque_token(32),
        join_pin=generate_join_pin(),
        status="ACTIVE",
    )
    locked_table.status = TableStatus.OCCUPIED.value
    locked_table.version += 1
    db.add(session)
    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="A dining session was just started on this table. Ask your party for the 6-digit table PIN to join.",
        )

    hub.emit_branch_event(
        qr.tenant_id,
        branch.id,
        ["floor", "waiter", "pos"],
        "session.started",
        {"table_id": locked_table.id, "table_code": locked_table.code, "session_id": session.id},
    )
    return {
        "session_token": session.session_token,
        "join_pin": session.join_pin,
        "table_code": locked_table.code,
        "table_name": locked_table.name,
        "status": session.status,
    }


@router.post("/public/qr/{token}/verify-reservation", status_code=status.HTTP_201_CREATED)
def verify_reservation_and_start_session(
    token: str,
    payload: VerifyReservationRequest,
    db: Session = Depends(get_db),
):
    qr, _, _, branch, _, table = _resolve_qr_entities(db, token)
    locked_table = db.scalar(lock_query(select(DiningTable).where(DiningTable.id == table.id), db))
    assert locked_table is not None

    if not payload.reservation_code and not payload.check_in_token:
        raise HTTPException(status_code=400, detail="Provide your reservation code or check-in token.")

    stmt = select(Reservation).where(
        Reservation.tenant_id == qr.tenant_id,
        Reservation.table_id == locked_table.id,
        Reservation.status.in_([ReservationStatus.CONFIRMED.value, ReservationStatus.PENDING.value]),
    )
    if payload.reservation_code:
        stmt = stmt.where(Reservation.reservation_code == payload.reservation_code.strip().upper())
    if payload.check_in_token:
        stmt = stmt.where(Reservation.check_in_token == payload.check_in_token.strip())

    reservation = db.scalar(stmt)
    if not reservation:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail=RESERVED_MESSAGE)

    if payload.guest_phone_last4 and not reservation.guest_phone.endswith(payload.guest_phone_last4.strip()):
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Reservation verification failed.")

    existing = db.scalar(
        select(DiningSession).where(
            DiningSession.table_id == locked_table.id,
            DiningSession.status.in_(["ACTIVE", "BILL_REQUESTED", "PAYMENT_PENDING"]),
        )
    )
    if existing:
        raise HTTPException(status_code=409, detail="This table already has an active dining session.")

    now = datetime.now(timezone.utc)
    reservation.status = ReservationStatus.CHECKED_IN.value
    reservation.checked_in_at = now

    session = DiningSession(
        tenant_id=qr.tenant_id,
        branch_id=branch.id,
        table_id=locked_table.id,
        reservation_id=reservation.id,
        guest_name=reservation.guest_name,
        guest_count=reservation.party_size,
        session_token=generate_opaque_token(32),
        join_pin=generate_join_pin(),
        status="ACTIVE",
    )
    locked_table.status = TableStatus.RESERVED_CHECKED_IN.value
    locked_table.version += 1
    db.add(session)
    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        raise HTTPException(status_code=409, detail="A dining session is already active on this table.")

    hub.emit_branch_event(
        qr.tenant_id,
        branch.id,
        ["floor", "waiter"],
        "reservation.checked_in",
        {"reservation_code": reservation.reservation_code, "table_code": locked_table.code},
    )
    return {
        "session_token": session.session_token,
        "join_pin": session.join_pin,
        "reservation_code": reservation.reservation_code,
        "guest_name": reservation.guest_name,
        "table_code": locked_table.code,
        "status": session.status,
    }


@router.post("/public/qr/{token}/join-session")
def join_existing_session(
    token: str,
    payload: JoinSessionRequest,
    db: Session = Depends(get_db),
):
    _, _, _, _, _, table = _resolve_qr_entities(db, token)
    session = db.scalar(
        select(DiningSession).where(
            DiningSession.table_id == table.id,
            DiningSession.status.in_(["ACTIVE", "BILL_REQUESTED", "PAYMENT_PENDING"]),
        )
    )
    if not session:
        raise HTTPException(status_code=404, detail="No active dining session on this table.")
    if session.join_pin != payload.join_pin.strip():
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Invalid 6-digit table PIN.")

    return {
        "session_token": session.session_token,
        "join_pin": session.join_pin,
        "table_code": table.code,
        "table_name": table.name,
        "status": session.status,
    }
