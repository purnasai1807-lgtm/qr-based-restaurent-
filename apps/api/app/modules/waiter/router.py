from __future__ import annotations

from datetime import datetime, timezone
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException, Query, status
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.audit import record_audit
from app.core.database import get_db, lock_query
from app.core.rbac import AuthContext, require_permissions
from app.core.websocket import hub
from app.models.dining import DiningSession, ServiceRequest
from app.models.enums import OrderItemPrepStatus, OrderStatus, ServiceRequestStatus, ServiceRequestType, TableStatus
from app.models.menu_orders import Order, OrderItem
from app.models.restaurant import DiningTable
from app.modules.sessions.router import get_active_customer_session

router = APIRouter(tags=["Waiter & Floor Operations"])


class CreateServiceRequestBody(BaseModel):
    request_type: ServiceRequestType
    note: Optional[str] = Field(default=None, max_length=300)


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
        "ready_orders": [
            {
                "id": o.id,
                "order_number": o.order_number,
                "table_id": o.table_id,
                "table_code": table_map[o.table_id].code if o.table_id and o.table_id in table_map else o.order_type,
                "ready_at": o.ready_at,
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
