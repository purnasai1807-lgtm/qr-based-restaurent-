from __future__ import annotations

from datetime import datetime, timezone
import secrets
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException, Query, status
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.audit import record_audit
from app.core.database import get_db, lock_query
from app.core.rbac import AuthContext, require_permissions
from app.core.security import generate_join_pin, generate_opaque_token
from app.core.websocket import hub
from app.models.billing import Bill, CashRegisterShift, Payment
from app.models.dining import DiningSession, ServiceRequest
from app.models.enums import (
    BillStatus,
    CashShiftStatus,
    OrderItemPrepStatus,
    OrderStatus,
    PaymentMethod,
    PaymentProvider,
    PaymentStatus,
    ServiceRequestStatus,
    ServiceRequestType,
    TableStatus,
)
from app.models.menu_orders import Order, OrderItem
from app.models.restaurant import DiningTable, Restaurant
from app.modules.billing.router import _generate_or_refresh_session_bill
from app.modules.payments.router import _apply_captured_payment_to_bill
from app.modules.qr.router import _find_blocking_reservation
from app.modules.sessions.router import get_active_customer_session

router = APIRouter(tags=["Waiter & Floor Operations"])


class CreateServiceRequestBody(BaseModel):
    request_type: ServiceRequestType
    note: Optional[str] = Field(default=None, max_length=300)


class WaiterCollectPaymentRequest(BaseModel):
    method: PaymentMethod  # ONLINE, CASH, UPI, CARD
    reference: Optional[str] = Field(default=None, max_length=120)


class WaiterSeatWalkinRequest(BaseModel):
    guest_count: int = Field(default=2, ge=1, le=50)
    guest_name: Optional[str] = Field(default=None, max_length=180)


@router.post("/public/sessions/service-requests", status_code=status.HTTP_201_CREATED)
def customer_create_service_request(
    payload: CreateServiceRequestBody,
    sess: DiningSession = Depends(get_active_customer_session),
    db: Session = Depends(get_db),
):
    table = db.scalar(lock_query(select(DiningTable).where(DiningTable.id == sess.table_id), db))
    assert table is not None

    sr = ServiceRequest(
        tenant_id=sess.tenant_id,
        branch_id=sess.branch_id,
        floor_id=table.floor_id,
        table_id=table.id,
        dining_session_id=sess.id,
        request_type=payload.request_type.value,
        note=payload.note,
        status=ServiceRequestStatus.OPEN.value,
        assigned_waiter_id=table.assigned_waiter_id,
    )
    db.add(sr)

    if payload.request_type == ServiceRequestType.BILL_REQUEST:
        sess.status = "BILL_REQUESTED"
        if table.status not in (TableStatus.PAYMENT_PENDING.value, TableStatus.CLEANING.value):
            table.status = TableStatus.BILL_REQUESTED.value
            table.version += 1

    db.commit()
    event_data = {
        "id": sr.id,
        "table_id": table.id,
        "table_code": table.code,
        "request_type": sr.request_type,
        "note": sr.note,
        "status": sr.status,
    }
    hub.emit_branch_event(sess.tenant_id, sess.branch_id, ["waiter", "floor", "pos"], "service_request.created", event_data)
    hub.emit_session_event(sess.id, "service_request.created", event_data)
    return event_data


@router.get("/waiter/dashboard")
def waiter_dashboard(
    branch_id: str = Query(...),
    assigned_only: bool = Query(default=False),
    ctx: AuthContext = Depends(require_permissions("waiter:read")),
    db: Session = Depends(get_db),
):
    tenant_id = ctx.assert_tenant_context()
    ctx.assert_branch_access(branch_id)

    tbl_stmt = select(DiningTable).where(
        DiningTable.tenant_id == tenant_id,
        DiningTable.branch_id == branch_id,
        DiningTable.is_active.is_(True),
    )
    if assigned_only:
        tbl_stmt = tbl_stmt.where(DiningTable.assigned_waiter_id == ctx.user.id)
    tables = list(db.scalars(tbl_stmt.order_by(DiningTable.code.asc())))
    table_map = {t.id: t for t in tables}

    ready_orders = list(
        db.scalars(
            select(Order)
            .where(
                Order.tenant_id == tenant_id,
                Order.branch_id == branch_id,
                Order.status == OrderStatus.READY.value,
            )
            .order_by(Order.ready_at.asc())
        )
    )
    ready_order_ids = [o.id for o in ready_orders]
    ready_items_map: dict[str, list[dict]] = {oid: [] for oid in ready_order_ids}
    if ready_order_ids:
        for oi in db.scalars(select(OrderItem).where(OrderItem.order_id.in_(ready_order_ids))):
            ready_items_map[oi.order_id].append(
                {
                    "id": oi.id,
                    "item_name": oi.item_name_snapshot,
                    "variant_name": oi.variant_name_snapshot,
                    "quantity": oi.quantity,
                }
            )
    open_requests = list(
        db.scalars(
            select(ServiceRequest)
            .where(
                ServiceRequest.tenant_id == tenant_id,
                ServiceRequest.branch_id == branch_id,
                ServiceRequest.status.in_([ServiceRequestStatus.OPEN.value, ServiceRequestStatus.ACKNOWLEDGED.value]),
            )
            .order_by(ServiceRequest.created_at.asc())
        )
    )
    active_sessions = list(
        db.scalars(
            select(DiningSession)
            .where(
                DiningSession.tenant_id == tenant_id,
                DiningSession.branch_id == branch_id,
                DiningSession.status.in_(["ACTIVE", "BILL_REQUESTED", "PAYMENT_PENDING"]),
            )
            .order_by(DiningSession.started_at.asc())
        )
    )
    sess_ids = [s.id for s in active_sessions]
    orders_by_sess: dict[str, list[Order]] = {sid: [] for sid in sess_ids}
    bills_by_sess: dict[str, Bill] = {}
    if sess_ids:
        for o in db.scalars(
            select(Order).where(
                Order.dining_session_id.in_(sess_ids),
                Order.status.notin_([OrderStatus.CANCELLED.value, OrderStatus.REJECTED.value]),
            )
        ):
            if o.dining_session_id:
                orders_by_sess[o.dining_session_id].append(o)
        for b in db.scalars(select(Bill).where(Bill.dining_session_id.in_(sess_ids))):
            if b.dining_session_id:
                bills_by_sess[b.dining_session_id] = b

    return {
        "tables": [
            {
                "id": t.id,
                "code": t.code,
                "name": t.name,
                "capacity": t.capacity,
                "status": t.status,
                "assigned_waiter_id": t.assigned_waiter_id,
            }
            for t in tables
        ],
        "active_sessions": [
            {
                "id": s.id,
                "table_id": s.table_id,
                "table_code": table_map[s.table_id].code if s.table_id in table_map else "",
                "table_name": table_map[s.table_id].name if s.table_id in table_map else "",
                "guest_name": s.guest_name,
                "guest_count": s.guest_count,
                "join_pin": s.join_pin,
                "status": s.status,
                "order_count": len(orders_by_sess.get(s.id, [])),
                "orders_total_minor": sum(o.total_minor for o in orders_by_sess.get(s.id, [])),
                "bill": {
                    "id": bills_by_sess[s.id].id,
                    "invoice_number": bills_by_sess[s.id].invoice_number,
                    "total_minor": bills_by_sess[s.id].total_minor,
                    "paid_minor": bills_by_sess[s.id].paid_minor,
                    "balance_minor": max(0, bills_by_sess[s.id].total_minor - bills_by_sess[s.id].paid_minor),
                    "status": bills_by_sess[s.id].status,
                }
                if s.id in bills_by_sess
                else None,
            }
            for s in active_sessions
        ],
        "ready_orders": [
            {
                "id": o.id,
                "order_number": o.order_number,
                "table_id": o.table_id,
                "table_code": table_map[o.table_id].code if o.table_id and o.table_id in table_map else o.order_type,
                "ready_at": o.ready_at,
                "items": ready_items_map.get(o.id, []),
            }
            for o in ready_orders
        ],
        "service_requests": [
            {
                "id": sr.id,
                "table_id": sr.table_id,
                "table_code": table_map[sr.table_id].code if sr.table_id in table_map else "",
                "request_type": sr.request_type,
                "note": sr.note,
                "status": sr.status,
                "created_at": sr.created_at,
            }
            for sr in open_requests
        ],
        "cleaning_tables": [
            {"id": t.id, "code": t.code, "name": t.name}
            for t in tables
            if t.status == TableStatus.CLEANING.value
        ],
    }


@router.post("/waiter/orders/{order_id}/serve")
def mark_order_served(
    order_id: str,
    ctx: AuthContext = Depends(require_permissions("waiter:update")),
    db: Session = Depends(get_db),
):
    tenant_id = ctx.assert_tenant_context()
    order = db.scalar(select(Order).where(Order.id == order_id, Order.tenant_id == tenant_id))
    if not order:
        raise HTTPException(status_code=404, detail="Order not found.")
    ctx.assert_branch_access(order.branch_id)
    if order.status != OrderStatus.READY.value:
        raise HTTPException(status_code=409, detail=f"Only READY orders can be marked served (current: {order.status}).")

    now = datetime.now(timezone.utc)
    order.status = OrderStatus.SERVED.value
    order.served_at = now
    for oi in db.scalars(select(OrderItem).where(OrderItem.order_id == order.id)):
        if oi.prep_status != OrderItemPrepStatus.CANCELLED.value:
            oi.prep_status = OrderItemPrepStatus.SERVED.value

    if order.table_id and order.dining_session_id:
        pending_other = db.scalar(
            select(Order).where(
                Order.dining_session_id == order.dining_session_id,
                Order.id != order.id,
                Order.status.in_([
                    OrderStatus.PLACED.value,
                    OrderStatus.ACCEPTED.value,
                    OrderStatus.PREPARING.value,
                    OrderStatus.READY.value,
                ]),
            )
        )
        tbl = db.get(DiningTable, order.table_id)
        if tbl and not pending_other and tbl.status in (TableStatus.AWAITING_SERVICE.value, TableStatus.FOOD_PREPARATION.value):
            tbl.status = TableStatus.SERVED.value
            tbl.version += 1

    record_audit(db, action="ORDER_SERVED", entity_type="Order", entity_id=order.id, ctx=ctx)
    db.commit()
    payload = {"order_id": order.id, "order_number": order.order_number, "status": order.status}
    hub.emit_branch_event(tenant_id, order.branch_id, ["waiter", "floor", "kds"], "order.served", payload)
    if order.dining_session_id:
        hub.emit_session_event(order.dining_session_id, "order.status_changed", payload)
    return payload


@router.post("/waiter/service-requests/{request_id}/acknowledge")
def acknowledge_service_request(
    request_id: str,
    ctx: AuthContext = Depends(require_permissions("waiter:update")),
    db: Session = Depends(get_db),
):
    tenant_id = ctx.assert_tenant_context()
    sr = db.scalar(select(ServiceRequest).where(ServiceRequest.id == request_id, ServiceRequest.tenant_id == tenant_id))
    if not sr:
        raise HTTPException(status_code=404, detail="Service request not found.")
    ctx.assert_branch_access(sr.branch_id)
    sr.status = ServiceRequestStatus.ACKNOWLEDGED.value
    sr.acknowledged_at = datetime.now(timezone.utc)
    sr.assigned_waiter_id = ctx.user.id
    db.commit()
    return {"id": sr.id, "status": sr.status}


@router.post("/waiter/service-requests/{request_id}/resolve")
def resolve_service_request(
    request_id: str,
    ctx: AuthContext = Depends(require_permissions("waiter:update")),
    db: Session = Depends(get_db),
):
    tenant_id = ctx.assert_tenant_context()
    sr = db.scalar(select(ServiceRequest).where(ServiceRequest.id == request_id, ServiceRequest.tenant_id == tenant_id))
    if not sr:
        raise HTTPException(status_code=404, detail="Service request not found.")
    ctx.assert_branch_access(sr.branch_id)
    sr.status = ServiceRequestStatus.RESOLVED.value
    sr.resolved_at = datetime.now(timezone.utc)
    db.commit()
    if sr.dining_session_id:
        hub.emit_session_event(sr.dining_session_id, "service_request.resolved", {"id": sr.id, "status": sr.status})
    return {"id": sr.id, "status": sr.status}


@router.post("/waiter/tables/{table_id}/confirm-cleaned")
def confirm_table_cleaned(
    table_id: str,
    ctx: AuthContext = Depends(require_permissions("waiter:update")),
    db: Session = Depends(get_db),
):
    tenant_id = ctx.assert_tenant_context()
    table = db.scalar(lock_query(select(DiningTable).where(DiningTable.id == table_id, DiningTable.tenant_id == tenant_id), db))
    if not table:
        raise HTTPException(status_code=404, detail="Table not found.")
    ctx.assert_branch_access(table.branch_id)
    if table.status != TableStatus.CLEANING.value:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"Table must be in CLEANING status before confirming cleaned (current: {table.status}).",
        )
    active_sess = db.scalar(
        select(DiningSession).where(
            DiningSession.table_id == table.id,
            DiningSession.status.in_(["ACTIVE", "BILL_REQUESTED", "PAYMENT_PENDING"]),
        )
    )
    if active_sess:
        raise HTTPException(status_code=409, detail="Cannot mark table AVAILABLE while a dining session is open.")

    table.status = TableStatus.AVAILABLE.value
    table.version += 1
    record_audit(db, action="TABLE_CLEANING_CONFIRMED", entity_type="DiningTable", entity_id=table.id, ctx=ctx)
    db.commit()
    hub.emit_branch_event(
        tenant_id,
        table.branch_id,
        ["floor", "waiter", "pos"],
        "table.status_changed",
        {"table_id": table.id, "code": table.code, "status": table.status},
    )
    return {"id": table.id, "code": table.code, "status": table.status}


@router.post("/waiter/sessions/{session_id}/collect-payment", status_code=status.HTTP_201_CREATED)
def waiter_collect_payment(
    session_id: str,
    payload: WaiterCollectPaymentRequest,
    ctx: AuthContext = Depends(require_permissions("waiter:update", "payments:record")),
    db: Session = Depends(get_db),
):
    """
    Waiter-initiated payment confirmation (Online / Cash / UPI / Card) strictly after orders exist.
    Generates/refreshes the session bill, records full remaining balance, unlocks the customer's
    digital receipt, and keeps table in PAYMENT_PENDING until closed to CLEANING.
    """
    allowed_methods = {
        PaymentMethod.ONLINE,
        PaymentMethod.CASH,
        PaymentMethod.UPI,
        PaymentMethod.CARD,
    }
    if payload.method not in allowed_methods:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Waiter payment collection supports ONLINE, CASH, UPI, or CARD only.",
        )

    tenant_id = ctx.assert_tenant_context()
    sess = db.scalar(
        lock_query(select(DiningSession).where(DiningSession.id == session_id, DiningSession.tenant_id == tenant_id), db)
    )
    if not sess:
        raise HTTPException(status_code=404, detail="Dining session not found.")
    ctx.assert_branch_access(sess.branch_id)

    bill = _generate_or_refresh_session_bill(db, sess)
    if bill.status == BillStatus.PAID.value:
        return {
            "bill_id": bill.id,
            "invoice_number": bill.invoice_number,
            "bill_status": bill.status,
            "paid_minor": bill.paid_minor,
            "total_minor": bill.total_minor,
            "method": payload.method.value,
        }

    remaining = max(0, bill.total_minor - bill.paid_minor)
    if remaining <= 0:
        raise HTTPException(status_code=409, detail="Bill already settled.")

    provider = (
        PaymentProvider.CASH.value
        if payload.method == PaymentMethod.CASH
        else PaymentProvider.UPI_MANUAL.value
        if payload.method == PaymentMethod.UPI
        else PaymentProvider.ONLINE_MANUAL.value
        if payload.method == PaymentMethod.ONLINE
        else PaymentProvider.CARD_TERMINAL.value
    )
    payment = Payment(
        tenant_id=tenant_id,
        branch_id=bill.branch_id,
        bill_id=bill.id,
        provider=provider,
        method=payload.method.value,
        amount_minor=remaining,
        currency=bill.currency,
        status=PaymentStatus.CAPTURED.value,
        idempotency_key=f"waiter_{bill.id}_{secrets.token_hex(8)}",
        recorded_by_user_id=ctx.user.id,
        verified_at=datetime.now(timezone.utc),
        raw_metadata={"collected_by_waiter": True, "reference": payload.reference},
    )
    db.add(payment)
    db.flush()
    _apply_captured_payment_to_bill(db, bill, payment)

    if payload.method == PaymentMethod.CASH:
        open_shift = db.scalar(
            lock_query(
                select(CashRegisterShift).where(
                    CashRegisterShift.tenant_id == tenant_id,
                    CashRegisterShift.branch_id == bill.branch_id,
                    CashRegisterShift.status == CashShiftStatus.OPEN.value,
                ),
                db,
            )
        )
        if open_shift:
            open_shift.expected_cash_minor += remaining

    record_audit(
        db,
        action="WAITER_PAYMENT_COLLECTED",
        entity_type="Payment",
        entity_id=payment.id,
        ctx=ctx,
        after={"bill_id": bill.id, "method": payload.method.value, "amount_minor": remaining},
    )
    db.commit()

    event_data = {
        "bill_id": bill.id,
        "bill_status": bill.status,
        "paid_minor": bill.paid_minor,
        "payment_id": payment.id,
        "method": payload.method.value,
    }
    hub.emit_branch_event(tenant_id, bill.branch_id, ["waiter", "pos", "floor"], "payment.captured", event_data)
    hub.emit_session_event(sess.id, "payment.captured", event_data)

    return {
        "payment_id": payment.id,
        "bill_id": bill.id,
        "invoice_number": bill.invoice_number,
        "bill_status": bill.status,
        "paid_minor": bill.paid_minor,
        "total_minor": bill.total_minor,
        "method": payload.method.value,
    }


@router.post("/waiter/tables/{table_id}/seat-walkin", status_code=status.HTTP_201_CREATED)
def waiter_seat_walkin(
    table_id: str,
    payload: WaiterSeatWalkinRequest,
    ctx: AuthContext = Depends(require_permissions("waiter:update")),
    db: Session = Depends(get_db),
):
    """Staff-initiated seating for walk-in guests on an AVAILABLE table."""
    tenant_id = ctx.assert_tenant_context()
    table = db.scalar(lock_query(select(DiningTable).where(DiningTable.id == table_id, DiningTable.tenant_id == tenant_id), db))
    if not table or not table.is_active:
        raise HTTPException(status_code=404, detail="Table not found.")
    ctx.assert_branch_access(table.branch_id)

    if table.status != TableStatus.AVAILABLE.value:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"Table {table.code} is currently {table.status} and cannot accept walk-ins.",
        )

    existing = db.scalar(
        select(DiningSession).where(
            DiningSession.table_id == table.id,
            DiningSession.status.in_(["ACTIVE", "BILL_REQUESTED", "PAYMENT_PENDING"]),
        )
    )
    if existing:
        raise HTTPException(status_code=409, detail="This table already has an active dining session.")

    restaurant = db.scalar(select(Restaurant).where(Restaurant.tenant_id == tenant_id))
    assert restaurant is not None
    blocking_res = _find_blocking_reservation(db, table, restaurant, datetime.now(timezone.utc))
    if blocking_res is not None:
        raise HTTPException(
            status_code=409,
            detail=f"Table {table.code} has an upcoming reservation ({blocking_res.reservation_code}). Seat reservation instead.",
        )

    session = DiningSession(
        tenant_id=tenant_id,
        branch_id=table.branch_id,
        table_id=table.id,
        guest_name=payload.guest_name.strip() if payload.guest_name else None,
        guest_count=payload.guest_count,
        session_token=generate_opaque_token(32),
        join_pin=generate_join_pin(),
        status="ACTIVE",
    )
    table.status = TableStatus.OCCUPIED.value
    table.version += 1
    db.add(session)
    db.flush()
    record_audit(
        db,
        action="WAITER_SEATED_WALKIN",
        entity_type="DiningSession",
        entity_id=session.id,
        ctx=ctx,
        after={"table_code": table.code, "guest_count": payload.guest_count},
    )
    db.commit()

    hub.emit_branch_event(
        tenant_id,
        table.branch_id,
        ["floor", "waiter", "pos"],
        "session.started",
        {"table_id": table.id, "table_code": table.code, "session_id": session.id},
    )
    return {
        "session_id": session.id,
        "table_id": table.id,
        "table_code": table.code,
        "join_pin": session.join_pin,
        "status": session.status,
    }
