from __future__ import annotations

from datetime import datetime, timedelta, timezone
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException, Query, status
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.audit import record_audit
from app.core.database import get_db, lock_query
from app.core.rbac import AuthContext, require_permissions
from app.core.redis_store import store
from app.core.security import generate_join_pin, generate_opaque_token, generate_short_code
from app.core.websocket import hub
from app.models.dining import DiningSession, Reservation, WaitlistEntry
from app.models.enums import ReservationStatus, TableStatus, WaitlistStatus
from app.models.platform import Notification
from app.models.restaurant import Branch, DiningTable, Restaurant

router = APIRouter(tags=["Reservations & Waitlist"])


def _as_utc(dt: datetime) -> datetime:
    return dt if dt.tzinfo else dt.replace(tzinfo=timezone.utc)


class CreateReservationRequest(BaseModel):
    branch_id: str
    guest_name: str = Field(min_length=2, max_length=180)
    guest_phone: str = Field(min_length=6, max_length=32)
    guest_email: Optional[str] = None
    party_size: int = Field(ge=1, le=50)
    start_time: datetime
    duration_minutes: Optional[int] = Field(default=None, ge=30, le=360)
    preferred_table_id: Optional[str] = None
    special_requests: Optional[str] = None


class UpdateReservationRequest(BaseModel):
    party_size: Optional[int] = Field(default=None, ge=1, le=50)
    start_time: Optional[datetime] = None
    duration_minutes: Optional[int] = Field(default=None, ge=30, le=360)
    table_id: Optional[str] = None
    special_requests: Optional[str] = None


class WaitlistCreateRequest(BaseModel):
    branch_id: str
    guest_name: str = Field(min_length=2, max_length=180)
    guest_phone: str = Field(min_length=6, max_length=32)
    party_size: int = Field(ge=1, le=50)


class SeatWaitlistRequest(BaseModel):
    table_id: str


def _is_table_available_for_window(
    db: Session,
    table: DiningTable,
    req_start: datetime,
    req_end: datetime,
    cleaning_buffer_minutes: int,
    exclude_reservation_id: Optional[str] = None,
) -> bool:
    buf = timedelta(minutes=cleaning_buffer_minutes)
    req_end_with_buf = req_end + buf

    # Check overlapping reservations
    stmt = select(Reservation).where(
        Reservation.table_id == table.id,
        Reservation.status.in_([
            ReservationStatus.PENDING.value,
            ReservationStatus.CONFIRMED.value,
            ReservationStatus.CHECKED_IN.value,
        ]),
    )
    if exclude_reservation_id:
        stmt = stmt.where(Reservation.id != exclude_reservation_id)

    for existing in db.scalars(stmt):
        ex_start = _as_utc(existing.start_time)
        ex_end = _as_utc(existing.end_time) + timedelta(minutes=existing.cleaning_buffer_minutes)
        if req_start < ex_end and ex_start < req_end_with_buf:
            return False

    # Check active dining session if booking is within near-term window
    now = datetime.now(timezone.utc)
    if req_start <= now + timedelta(minutes=90):
        active_sess = db.scalar(
            select(DiningSession).where(
                DiningSession.table_id == table.id,
                DiningSession.status.in_(["ACTIVE", "BILL_REQUESTED", "PAYMENT_PENDING"]),
            )
        )
        if active_sess:
            return False

    return True


def _allocate_and_create_reservation(
    db: Session,
    *,
    tenant_id: str,
    branch: Branch,
    restaurant: Restaurant,
    payload: CreateReservationRequest,
    created_by_user_id: Optional[str] = None,
    ctx: Optional[AuthContext] = None,
) -> Reservation:
    policy = restaurant.reservation_policy or {}
    duration = payload.duration_minutes or int(policy.get("default_duration_minutes", 90))
    buffer_min = int(policy.get("cleaning_buffer_minutes", 15))
    req_start = _as_utc(payload.start_time)
    req_end = req_start + timedelta(minutes=duration)

    with store.distributed_lock(f"reservation:branch:{branch.id}"):
        db.expire_all()
        # Lock candidate tables ordered by smallest suitable capacity first
        candidates_stmt = (
            select(DiningTable)
            .where(
                DiningTable.tenant_id == tenant_id,
                DiningTable.branch_id == branch.id,
                DiningTable.is_active.is_(True),
                DiningTable.status != TableStatus.OUT_OF_SERVICE.value,
                DiningTable.capacity >= payload.party_size,
            )
            .order_by(DiningTable.capacity.asc(), DiningTable.code.asc())
        )
        if payload.preferred_table_id:
            candidates_stmt = candidates_stmt.where(DiningTable.id == payload.preferred_table_id)

        candidates = list(db.scalars(lock_query(candidates_stmt, db)))
        chosen: Optional[DiningTable] = None
        for tbl in candidates:
            if _is_table_available_for_window(db, tbl, req_start, req_end, buffer_min):
                chosen = tbl
                break

        if not chosen:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail="No suitable table is available for the requested party size and time slot.",
            )

        code = generate_short_code("RSV", 6)
        while db.scalar(select(Reservation).where(Reservation.reservation_code == code)):
            code = generate_short_code("RSV", 6)

        reservation = Reservation(
            tenant_id=tenant_id,
            branch_id=branch.id,
            table_id=chosen.id,
            guest_name=payload.guest_name.strip(),
            guest_phone=payload.guest_phone.strip(),
            guest_email=payload.guest_email,
            party_size=payload.party_size,
            reservation_code=code,
            check_in_token=generate_opaque_token(24),
            start_time=req_start,
            end_time=req_end,
            cleaning_buffer_minutes=buffer_min,
            status=ReservationStatus.CONFIRMED.value,
            special_requests=payload.special_requests,
            created_by_user_id=created_by_user_id,
        )
        db.add(reservation)
        db.flush()

        now = datetime.now(timezone.utc)
        walk_in_buf = int(policy.get("walk_in_buffer_before_reservation_minutes", 60))
        if chosen.status == TableStatus.AVAILABLE.value and req_start <= now + timedelta(minutes=walk_in_buf):
            chosen.status = TableStatus.RESERVED.value
            chosen.version += 1

        db.add(
            Notification(
                tenant_id=tenant_id,
                branch_id=branch.id,
                channel="IN_APP",
                event_type="RESERVATION_CONFIRMED",
                title=f"Reservation {code} confirmed",
                body=f"{reservation.guest_name} (Party of {reservation.party_size}) assigned to Table {chosen.code}.",
                payload_json={"reservation_code": code, "table_code": chosen.code},
            )
        )
        record_audit(
            db,
            action="RESERVATION_CREATED",
            entity_type="Reservation",
            entity_id=reservation.id,
            tenant_id=tenant_id,
            ctx=ctx,
            after={"code": code, "table_id": chosen.id, "party_size": payload.party_size},
        )
        db.commit()
        db.refresh(reservation)

    hub.emit_branch_event(
        tenant_id,
        branch.id,
        ["floor", "waiter"],
        "reservation.created",
        {"reservation_id": reservation.id, "code": code, "table_id": chosen.id, "table_code": chosen.code},
    )
    return reservation


def _serialize_reservation(r: Reservation, table: Optional[DiningTable] = None) -> dict:
    return {
        "id": r.id,
        "branch_id": r.branch_id,
        "table_id": r.table_id,
        "table_code": table.code if table else None,
        "table_name": table.name if table else None,
        "table_capacity": table.capacity if table else None,
        "guest_name": r.guest_name,
        "guest_phone": r.guest_phone,
        "guest_email": r.guest_email,
        "party_size": r.party_size,
        "reservation_code": r.reservation_code,
        "check_in_token": r.check_in_token,
        "start_time": r.start_time,
        "end_time": r.end_time,
        "cleaning_buffer_minutes": r.cleaning_buffer_minutes,
        "status": r.status,
        "special_requests": r.special_requests,
        "checked_in_at": r.checked_in_at,
    }


@router.get("/public/branches/{branch_id}/info")
def get_public_branch_info(branch_id: str, db: Session = Depends(get_db)):
    branch = db.scalar(select(Branch).where(Branch.id == branch_id, Branch.is_active.is_(True)))
    if not branch:
        raise HTTPException(status_code=404, detail="Branch not found.")
    restaurant = db.scalar(select(Restaurant).where(Restaurant.tenant_id == branch.tenant_id, Restaurant.is_active.is_(True)))
    if not restaurant:
        raise HTTPException(status_code=404, detail="Restaurant is not active.")
    tables = list(
        db.scalars(
            select(DiningTable).where(
                DiningTable.branch_id == branch.id,
                DiningTable.is_active.is_(True),
                DiningTable.status != TableStatus.OUT_OF_SERVICE.value,
            )
        )
    )
    max_cap = max((t.capacity for t in tables), default=0)
    return {
        "branch": {
            "id": branch.id,
            "name": branch.name,
            "address": branch.address or restaurant.address,
            "phone": branch.phone or restaurant.contact_phone,
            "operating_hours": branch.operating_hours,
        },
        "restaurant": {
            "name": restaurant.name,
            "logo_url": restaurant.logo_url,
            "brand_primary_color": restaurant.brand_primary_color,
            "timezone": restaurant.timezone,
        },
        "max_party_size": max_cap,
        "total_active_tables": len(tables),
    }


@router.post("/public/branches/{branch_id}/reservations", status_code=status.HTTP_201_CREATED)
def public_create_reservation(branch_id: str, payload: CreateReservationRequest, db: Session = Depends(get_db)):
    branch = db.scalar(select(Branch).where(Branch.id == branch_id, Branch.is_active.is_(True)))
    if not branch:
        raise HTTPException(status_code=404, detail="Branch not found.")
    restaurant = db.scalar(select(Restaurant).where(Restaurant.tenant_id == branch.tenant_id, Restaurant.is_active.is_(True)))
    if not restaurant:
        raise HTTPException(status_code=404, detail="Restaurant is not active.")
    payload.branch_id = branch.id
    res = _allocate_and_create_reservation(db, tenant_id=branch.tenant_id, branch=branch, restaurant=restaurant, payload=payload)
    tbl = db.get(DiningTable, res.table_id)
    return _serialize_reservation(res, tbl)


@router.get("/reservations")
def list_reservations(
    branch_id: Optional[str] = Query(default=None),
    status_filter: Optional[str] = Query(default=None, alias="status"),
    ctx: AuthContext = Depends(require_permissions("reservations:read")),
    db: Session = Depends(get_db),
):
    tenant_id = ctx.assert_tenant_context()
    stmt = select(Reservation).where(Reservation.tenant_id == tenant_id).order_by(Reservation.start_time.asc())
    if branch_id:
        ctx.assert_branch_access(branch_id)
        stmt = stmt.where(Reservation.branch_id == branch_id)
    elif ctx.allowed_branch_ids is not None:
        stmt = stmt.where(Reservation.branch_id.in_(ctx.allowed_branch_ids))
    if status_filter:
        stmt = stmt.where(Reservation.status == status_filter)
    rows = list(db.scalars(stmt))
    tables = {t.id: t for t in db.scalars(select(DiningTable).where(DiningTable.tenant_id == tenant_id))}
    return [_serialize_reservation(r, tables.get(r.table_id)) for r in rows]


@router.post("/reservations", status_code=status.HTTP_201_CREATED)
def staff_create_reservation(
    payload: CreateReservationRequest,
    ctx: AuthContext = Depends(require_permissions("reservations:write")),
    db: Session = Depends(get_db),
):
    tenant_id = ctx.assert_tenant_context()
    ctx.assert_branch_access(payload.branch_id)
    branch = db.scalar(select(Branch).where(Branch.id == payload.branch_id, Branch.tenant_id == tenant_id))
    if not branch:
        raise HTTPException(status_code=404, detail="Branch not found.")
    restaurant = db.scalar(select(Restaurant).where(Restaurant.tenant_id == tenant_id))
    assert restaurant is not None
    res = _allocate_and_create_reservation(
        db,
        tenant_id=tenant_id,
        branch=branch,
        restaurant=restaurant,
        payload=payload,
        created_by_user_id=ctx.user.id,
        ctx=ctx,
    )
    tbl = db.get(DiningTable, res.table_id)
    return _serialize_reservation(res, tbl)


@router.post("/reservations/{reservation_id}/check-in")
def staff_check_in_reservation(
    reservation_id: str,
    ctx: AuthContext = Depends(require_permissions("reservations:write")),
    db: Session = Depends(get_db),
):
    tenant_id = ctx.assert_tenant_context()
    res = db.scalar(select(Reservation).where(Reservation.id == reservation_id, Reservation.tenant_id == tenant_id))
    if not res:
        raise HTTPException(status_code=404, detail="Reservation not found.")
    ctx.assert_branch_access(res.branch_id)
    if res.status not in (ReservationStatus.CONFIRMED.value, ReservationStatus.PENDING.value):
        raise HTTPException(status_code=409, detail=f"Cannot check in reservation in status {res.status}.")

    table = db.scalar(lock_query(select(DiningTable).where(DiningTable.id == res.table_id), db))
    assert table is not None
    existing_sess = db.scalar(
        select(DiningSession).where(
            DiningSession.table_id == table.id,
            DiningSession.status.in_(["ACTIVE", "BILL_REQUESTED", "PAYMENT_PENDING"]),
        )
    )
    if existing_sess:
        raise HTTPException(status_code=409, detail="Assigned table currently has an active dining session.")

    now = datetime.now(timezone.utc)
    res.status = ReservationStatus.CHECKED_IN.value
    res.checked_in_at = now
    table.status = TableStatus.RESERVED_CHECKED_IN.value
    table.version += 1

    session = DiningSession(
        tenant_id=tenant_id,
        branch_id=res.branch_id,
        table_id=table.id,
        reservation_id=res.id,
        guest_name=res.guest_name,
        guest_count=res.party_size,
        session_token=generate_opaque_token(32),
        join_pin=generate_join_pin(),
        status="ACTIVE",
    )
    db.add(session)
    record_audit(db, action="RESERVATION_CHECKED_IN", entity_type="Reservation", entity_id=res.id, ctx=ctx, after={"session_id": session.id})
    db.commit()
    return {
        "reservation": _serialize_reservation(res, table),
        "session": {"id": session.id, "session_token": session.session_token, "join_pin": session.join_pin},
    }


@router.post("/reservations/{reservation_id}/cancel")
def cancel_reservation(
    reservation_id: str,
    ctx: AuthContext = Depends(require_permissions("reservations:write")),
    db: Session = Depends(get_db),
):
    tenant_id = ctx.assert_tenant_context()
    res = db.scalar(select(Reservation).where(Reservation.id == reservation_id, Reservation.tenant_id == tenant_id))
    if not res:
        raise HTTPException(status_code=404, detail="Reservation not found.")
    ctx.assert_branch_access(res.branch_id)
    if res.status in (ReservationStatus.COMPLETED.value, ReservationStatus.CANCELLED.value):
        raise HTTPException(status_code=409, detail=f"Reservation is already {res.status}.")
    res.status = ReservationStatus.CANCELLED.value
    table = db.get(DiningTable, res.table_id)
    if table and table.status == TableStatus.RESERVED.value:
        table.status = TableStatus.AVAILABLE.value
        table.version += 1
    record_audit(db, action="RESERVATION_CANCELLED", entity_type="Reservation", entity_id=res.id, ctx=ctx)
    db.commit()
    return {"id": res.id, "status": res.status}


@router.post("/reservations/{reservation_id}/no-show")
def mark_no_show(
    reservation_id: str,
    ctx: AuthContext = Depends(require_permissions("reservations:write")),
    db: Session = Depends(get_db),
):
    tenant_id = ctx.assert_tenant_context()
    res = db.scalar(select(Reservation).where(Reservation.id == reservation_id, Reservation.tenant_id == tenant_id))
    if not res:
        raise HTTPException(status_code=404, detail="Reservation not found.")
    ctx.assert_branch_access(res.branch_id)
    res.status = ReservationStatus.NO_SHOW.value
    table = db.get(DiningTable, res.table_id)
    if table and table.status == TableStatus.RESERVED.value:
        table.status = TableStatus.AVAILABLE.value
        table.version += 1
    record_audit(db, action="RESERVATION_NO_SHOW", entity_type="Reservation", entity_id=res.id, ctx=ctx)
    db.commit()
    return {"id": res.id, "status": res.status}


# --- WAITLIST MANAGEMENT ---

def _estimate_wait_minutes(db: Session, tenant_id: str, branch_id: str, party_size: int) -> Optional[int]:
    """
    Calculate wait estimate ONLY from real completed dining session durations at this branch.
    Never invent fabricated wait times when insufficient operational data exists.
    """
    closed_sessions = list(
        db.scalars(
            select(DiningSession)
            .where(
                DiningSession.tenant_id == tenant_id,
                DiningSession.branch_id == branch_id,
                DiningSession.status == "CLOSED",
                DiningSession.closed_at.is_not(None),
            )
            .order_by(DiningSession.closed_at.desc())
            .limit(20)
        )
    )
    if len(closed_sessions) < 3:
        return None
    durations = []
    for s in closed_sessions:
        dur = (_as_utc(s.closed_at) - _as_utc(s.started_at)).total_seconds() / 60.0  # type: ignore[arg-type]
        if 5 <= dur <= 300:
            durations.append(dur)
    if not durations:
        return None
    avg_session = sum(durations) / len(durations)
    queue_ahead = len(
        list(
            db.scalars(
                select(WaitlistEntry).where(
                    WaitlistEntry.tenant_id == tenant_id,
                    WaitlistEntry.branch_id == branch_id,
                    WaitlistEntry.status.in_([WaitlistStatus.WAITING.value, WaitlistStatus.NOTIFIED.value]),
                )
            )
        )
    )
    suitable_tables = len(
        list(
            db.scalars(
                select(DiningTable).where(
                    DiningTable.tenant_id == tenant_id,
                    DiningTable.branch_id == branch_id,
                    DiningTable.is_active.is_(True),
                    DiningTable.capacity >= party_size,
                )
            )
        )
    )
    if suitable_tables == 0:
        return None
    return max(5, int(round((avg_session * (queue_ahead + 1)) / (suitable_tables * 2))))


@router.get("/waitlist")
def list_waitlist(
    branch_id: str = Query(...),
    ctx: AuthContext = Depends(require_permissions("waitlist:manage")),
    db: Session = Depends(get_db),
):
    tenant_id = ctx.assert_tenant_context()
    ctx.assert_branch_access(branch_id)
    entries = list(
        db.scalars(
            select(WaitlistEntry)
            .where(
                WaitlistEntry.tenant_id == tenant_id,
                WaitlistEntry.branch_id == branch_id,
                WaitlistEntry.status.in_([WaitlistStatus.WAITING.value, WaitlistStatus.NOTIFIED.value]),
            )
            .order_by(WaitlistEntry.created_at.asc())
        )
    )
    return [
        {
            "id": e.id,
            "position": idx + 1,
            "guest_name": e.guest_name,
            "guest_phone": e.guest_phone,
            "party_size": e.party_size,
            "status": e.status,
            "estimated_wait_minutes": e.estimated_wait_minutes,
            "estimate_note": (
                f"Estimated from recent table turnover (~{e.estimated_wait_minutes} min)"
                if e.estimated_wait_minutes is not None
                else "Estimate unavailable until sufficient table turnover history is recorded"
            ),
            "created_at": e.created_at,
        }
        for idx, e in enumerate(entries)
    ]


@router.post("/waitlist", status_code=status.HTTP_201_CREATED)
def add_to_waitlist(
    payload: WaitlistCreateRequest,
    ctx: AuthContext = Depends(require_permissions("waitlist:manage")),
    db: Session = Depends(get_db),
):
    tenant_id = ctx.assert_tenant_context()
    ctx.assert_branch_access(payload.branch_id)
    est = _estimate_wait_minutes(db, tenant_id, payload.branch_id, payload.party_size)
    entry = WaitlistEntry(
        tenant_id=tenant_id,
        branch_id=payload.branch_id,
        guest_name=payload.guest_name.strip(),
        guest_phone=payload.guest_phone.strip(),
        party_size=payload.party_size,
        status=WaitlistStatus.WAITING.value,
        estimated_wait_minutes=est,
    )
    db.add(entry)
    db.commit()
    return {
        "id": entry.id,
        "guest_name": entry.guest_name,
        "party_size": entry.party_size,
        "status": entry.status,
        "estimated_wait_minutes": entry.estimated_wait_minutes,
    }


@router.post("/waitlist/{entry_id}/notify")
def notify_waitlist_guest(
    entry_id: str,
    ctx: AuthContext = Depends(require_permissions("waitlist:manage")),
    db: Session = Depends(get_db),
):
    tenant_id = ctx.assert_tenant_context()
    entry = db.scalar(select(WaitlistEntry).where(WaitlistEntry.id == entry_id, WaitlistEntry.tenant_id == tenant_id))
    if not entry:
        raise HTTPException(status_code=404, detail="Waitlist entry not found.")
    ctx.assert_branch_access(entry.branch_id)
    entry.status = WaitlistStatus.NOTIFIED.value
    entry.notified_at = datetime.now(timezone.utc)
    db.commit()
    return {"id": entry.id, "status": entry.status}


@router.post("/waitlist/{entry_id}/seat")
def seat_waitlist_guest(
    entry_id: str,
    payload: SeatWaitlistRequest,
    ctx: AuthContext = Depends(require_permissions("waitlist:manage")),
    db: Session = Depends(get_db),
):
    tenant_id = ctx.assert_tenant_context()
    entry = db.scalar(select(WaitlistEntry).where(WaitlistEntry.id == entry_id, WaitlistEntry.tenant_id == tenant_id))
    if not entry:
        raise HTTPException(status_code=404, detail="Waitlist entry not found.")
    ctx.assert_branch_access(entry.branch_id)
    table = db.scalar(
        lock_query(
            select(DiningTable).where(
                DiningTable.id == payload.table_id,
                DiningTable.tenant_id == tenant_id,
                DiningTable.branch_id == entry.branch_id,
            ),
            db,
        )
    )
    if not table or table.status != TableStatus.AVAILABLE.value:
        raise HTTPException(status_code=409, detail="Selected table is not currently AVAILABLE.")

    now = datetime.now(timezone.utc)
    entry.status = WaitlistStatus.SEATED.value
    entry.seated_table_id = table.id
    entry.seated_at = now
    table.status = TableStatus.OCCUPIED.value
    table.version += 1

    session = DiningSession(
        tenant_id=tenant_id,
        branch_id=entry.branch_id,
        table_id=table.id,
        guest_name=entry.guest_name,
        guest_count=entry.party_size,
        session_token=generate_opaque_token(32),
        join_pin=generate_join_pin(),
        status="ACTIVE",
    )
    db.add(session)
    db.commit()
    return {
        "waitlist_id": entry.id,
        "status": entry.status,
        "session_id": session.id,
        "join_pin": session.join_pin,
    }


@router.post("/waitlist/{entry_id}/cancel")
def cancel_waitlist_entry(
    entry_id: str,
    ctx: AuthContext = Depends(require_permissions("waitlist:manage")),
    db: Session = Depends(get_db),
):
    tenant_id = ctx.assert_tenant_context()
    entry = db.scalar(select(WaitlistEntry).where(WaitlistEntry.id == entry_id, WaitlistEntry.tenant_id == tenant_id))
    if not entry:
        raise HTTPException(status_code=404, detail="Waitlist entry not found.")
    ctx.assert_branch_access(entry.branch_id)
    entry.status = WaitlistStatus.CANCELLED.value
    db.commit()
    return {"id": entry.id, "status": entry.status}
