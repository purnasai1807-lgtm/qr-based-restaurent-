from __future__ import annotations

from datetime import datetime, timezone
from typing import Optional

from fastapi import APIRouter, Depends, Header, HTTPException, Query, status
from pydantic import BaseModel
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.audit import record_audit
from app.core.database import get_db, lock_query
from app.core.rbac import AuthContext, require_permissions
from app.core.websocket import hub
from app.models.billing import Bill
from app.models.dining import DiningSession, Reservation
from app.models.enums import BillStatus, OrderStatus, ReservationStatus, TableStatus
from app.models.menu_orders import Order, OrderItem
from app.models.restaurant import DiningTable

router = APIRouter(tags=["Dining Sessions"])


class CloseSessionRequest(BaseModel):
    force_without_payment: bool = False
    reason: Optional[str] = None


def get_active_customer_session(
    x_session_token: Optional[str] = Header(default=None),
    db: Session = Depends(get_db),
) -> DiningSession:
    if not x_session_token:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="X-Session-Token header required.")
    sess = db.scalar(select(DiningSession).where(DiningSession.session_token == x_session_token))
    if not sess:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid dining session token.")
    if sess.status in ("CLOSED", "ABANDONED"):
        raise HTTPException(status_code=status.HTTP_410_GONE, detail="This dining session has already ended.")
    return sess


@router.get("/sessions")
def list_sessions(
    branch_id: Optional[str] = Query(default=None),
    active_only: bool = Query(default=True),
    ctx: AuthContext = Depends(require_permissions("sessions:read")),
    db: Session = Depends(get_db),
):
    tenant_id = ctx.assert_tenant_context()
    stmt = select(DiningSession).where(DiningSession.tenant_id == tenant_id).order_by(DiningSession.started_at.desc())
    if branch_id:
        ctx.assert_branch_access(branch_id)
        stmt = stmt.where(DiningSession.branch_id == branch_id)
    elif ctx.allowed_branch_ids is not None:
        stmt = stmt.where(DiningSession.branch_id.in_(ctx.allowed_branch_ids))
    if active_only:
        stmt = stmt.where(DiningSession.status.in_(["ACTIVE", "BILL_REQUESTED", "PAYMENT_PENDING"]))

    sessions = list(db.scalars(stmt.limit(100)))
    tables = {t.id: t for t in db.scalars(select(DiningTable).where(DiningTable.tenant_id == tenant_id))}
    bills = {
        b.dining_session_id: b
        for b in db.scalars(select(Bill).where(Bill.tenant_id == tenant_id, Bill.dining_session_id.is_not(None)))
    }
    now = datetime.now(timezone.utc)
    result = []
    for s in sessions:
        tbl = tables.get(s.table_id)
        bill = bills.get(s.id)
        started = s.started_at if s.started_at.tzinfo else s.started_at.replace(tzinfo=timezone.utc)
        ended = (s.closed_at if s.closed_at.tzinfo else s.closed_at.replace(tzinfo=timezone.utc)) if s.closed_at else now
        result.append(
            {
                "id": s.id,
                "branch_id": s.branch_id,
                "table_id": s.table_id,
                "table_code": tbl.code if tbl else "",
                "table_name": tbl.name if tbl else "",
                "table_status": tbl.status if tbl else "",
                "guest_name": s.guest_name,
                "guest_count": s.guest_count,
                "join_pin": s.join_pin,
                "status": s.status,
                "started_at": s.started_at,
                "closed_at": s.closed_at,
                "duration_minutes": int((ended - started).total_seconds() // 60),
                "bill": {
                    "id": bill.id,
                    "invoice_number": bill.invoice_number,
                    "total_minor": bill.total_minor,
                    "paid_minor": bill.paid_minor,
                    "status": bill.status,
                }
                if bill
                else None,
            }
        )
    return result


@router.get("/sessions/{session_id}")
def get_session_detail(
    session_id: str,
    ctx: AuthContext = Depends(require_permissions("sessions:read")),
    db: Session = Depends(get_db),
):
    tenant_id = ctx.assert_tenant_context()
    sess = db.scalar(select(DiningSession).where(DiningSession.id == session_id, DiningSession.tenant_id == tenant_id))
    if not sess:
        raise HTTPException(status_code=404, detail="Dining session not found.")
    ctx.assert_branch_access(sess.branch_id)
    return _build_session_summary(db, sess)


@router.get("/public/sessions/current")
def get_public_current_session(
    x_session_token: Optional[str] = Header(default=None),
    db: Session = Depends(get_db),
):
    if not x_session_token:
        raise HTTPException(status_code=401, detail="X-Session-Token required.")
    sess = db.scalar(select(DiningSession).where(DiningSession.session_token == x_session_token))
    if not sess:
        raise HTTPException(status_code=401, detail="Invalid session token.")
    return _build_session_summary(db, sess)


def _build_session_summary(db: Session, sess: DiningSession) -> dict:
    table = db.get(DiningTable, sess.table_id)
    orders = list(
        db.scalars(select(Order).where(Order.dining_session_id == sess.id).order_by(Order.placed_at.asc()))
    )
    order_ids = [o.id for o in orders]
    items_by_order: dict[str, list[dict]] = {oid: [] for oid in order_ids}
    if order_ids:
        for oi in db.scalars(select(OrderItem).where(OrderItem.order_id.in_(order_ids))):
            items_by_order[oi.order_id].append(
                {
                    "id": oi.id,
                    "item_name": oi.item_name_snapshot,
                    "variant_name": oi.variant_name_snapshot,
                    "addons": oi.addons_snapshot,
                    "quantity": oi.quantity,
                    "unit_price_minor": oi.unit_price_minor_snapshot,
                    "line_total_minor": oi.line_total_minor,
                    "prep_status": oi.prep_status,
                    "special_instructions": oi.special_instructions,
                }
            )
    bill = db.scalar(select(Bill).where(Bill.dining_session_id == sess.id))
    return {
        "id": sess.id,
        "status": sess.status,
        "join_pin": sess.join_pin,
        "guest_count": sess.guest_count,
        "started_at": sess.started_at,
        "closed_at": sess.closed_at,
        "table": {
            "code": table.code if table else "",
            "name": table.name if table else "",
            "status": table.status if table else "",
        },
        "orders": [
            {
                "id": o.id,
                "order_number": o.order_number,
                "status": o.status,
                "subtotal_minor": o.subtotal_minor,
                "tax_minor": o.tax_minor,
                "total_minor": o.total_minor,
                "placed_at": o.placed_at,
                "items": items_by_order.get(o.id, []),
            }
            for o in orders
        ],
        "receipt_available": bool(bill and bill.status == BillStatus.PAID.value),
        "bill": {
            "id": bill.id,
            "invoice_number": bill.invoice_number,
            "subtotal_minor": bill.subtotal_minor,
            "discount_minor": bill.discount_minor,
            "service_charge_minor": bill.service_charge_minor,
            "tax_minor": bill.tax_minor,
            "total_minor": bill.total_minor,
            "paid_minor": bill.paid_minor,
            "balance_minor": max(0, bill.total_minor - bill.paid_minor),
            "status": bill.status,
            "tax_breakdown": bill.tax_breakdown_json,
        }
        if bill
        else None,
    }


@router.post("/sessions/{session_id}/close")
def close_dining_session(
    session_id: str,
    payload: CloseSessionRequest,
    ctx: AuthContext = Depends(require_permissions("sessions:close")),
    db: Session = Depends(get_db),
):
    tenant_id = ctx.assert_tenant_context()
    sess = db.scalar(
        lock_query(select(DiningSession).where(DiningSession.id == session_id, DiningSession.tenant_id == tenant_id), db)
    )
    if not sess:
        raise HTTPException(status_code=404, detail="Dining session not found.")
    ctx.assert_branch_access(sess.branch_id)
    if sess.status == "CLOSED":
        return {"id": sess.id, "status": "CLOSED", "table_status": db.get(DiningTable, sess.table_id).status}

    orders = list(
        db.scalars(
            select(Order).where(
                Order.dining_session_id == sess.id,
                Order.status.notin_([OrderStatus.CANCELLED.value, OrderStatus.REJECTED.value]),
            )
        )
    )
    bill = db.scalar(select(Bill).where(Bill.dining_session_id == sess.id))

    if orders and (not bill or bill.status != BillStatus.PAID.value):
        if not payload.force_without_payment:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail="Session has unpaid orders. Settle the bill before closing the dining session.",
            )
        if not ctx.has_permission("billing:void"):
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Manager authorization required to close a session with an unpaid balance.",
            )

    now = datetime.now(timezone.utc)
    sess.status = "CLOSED"
    sess.closed_at = now
    sess.closed_by_user_id = ctx.user.id

    for o in orders:
        if o.status not in (OrderStatus.COMPLETED.value, OrderStatus.CANCELLED.value):
            o.status = OrderStatus.COMPLETED.value

    if sess.reservation_id:
        res = db.get(Reservation, sess.reservation_id)
        if res and res.status == ReservationStatus.CHECKED_IN.value:
            res.status = ReservationStatus.COMPLETED.value

    # CRITICAL RULE: Closing a session moves the table to CLEANING, NEVER directly to AVAILABLE.
    table = db.scalar(lock_query(select(DiningTable).where(DiningTable.id == sess.table_id), db))
    assert table is not None
    table.status = TableStatus.CLEANING.value
    table.version += 1

    record_audit(
        db,
        action="DINING_SESSION_CLOSED",
        entity_type="DiningSession",
        entity_id=sess.id,
        ctx=ctx,
        after={"table_status": TableStatus.CLEANING.value, "reason": payload.reason},
    )
    db.commit()
    hub.emit_branch_event(
        tenant_id,
        sess.branch_id,
        ["floor", "waiter", "pos"],
        "session.closed",
        {"session_id": sess.id, "table_id": table.id, "table_code": table.code, "table_status": TableStatus.CLEANING.value},
    )
    hub.emit_session_event(sess.id, "session.closed", {"status": "CLOSED"})
    return {"id": sess.id, "status": sess.status, "table_status": table.status}
