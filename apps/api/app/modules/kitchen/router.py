from __future__ import annotations

from datetime import datetime, timezone
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException, Query, status
from pydantic import BaseModel
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.audit import record_audit
from app.core.database import get_db
from app.core.rbac import AuthContext, require_permissions
from app.core.websocket import hub
from app.models.enums import OrderItemPrepStatus, OrderStatus, TableStatus
from app.models.menu_orders import Order, OrderItem
from app.models.restaurant import DiningTable

router = APIRouter(prefix="/kitchen", tags=["Kitchen Display System"])

ALLOWED_KITCHEN_TRANSITIONS = {
    OrderStatus.PLACED.value: {OrderStatus.ACCEPTED.value, OrderStatus.PREPARING.value, OrderStatus.REJECTED.value},
    OrderStatus.ACCEPTED.value: {OrderStatus.PREPARING.value, OrderStatus.READY.value, OrderStatus.REJECTED.value},
    OrderStatus.PREPARING.value: {OrderStatus.READY.value},
}


class KitchenOrderStatusRequest(BaseModel):
    status: OrderStatus
    reason: Optional[str] = None


class KitchenItemStatusRequest(BaseModel):
    prep_status: OrderItemPrepStatus


@router.get("/queue")
def get_kitchen_queue(
    branch_id: str = Query(...),
    station: Optional[str] = Query(default=None),
    ctx: AuthContext = Depends(require_permissions("kitchen:read")),
    db: Session = Depends(get_db),
):
    tenant_id = ctx.assert_tenant_context()
    ctx.assert_branch_access(branch_id)

    orders = list(
        db.scalars(
            select(Order)
            .where(
                Order.tenant_id == tenant_id,
                Order.branch_id == branch_id,
                Order.status.in_([
                    OrderStatus.PLACED.value,
                    OrderStatus.ACCEPTED.value,
                    OrderStatus.PREPARING.value,
                    OrderStatus.READY.value,
                ]),
            )
            .order_by(Order.priority.desc(), Order.placed_at.asc())
        )
    )
    oids = [o.id for o in orders]
    items_by_order: dict[str, list[dict]] = {oid: [] for oid in oids}
    if oids:
        for oi in db.scalars(select(OrderItem).where(OrderItem.order_id.in_(oids))):
            if station and oi.kitchen_station.upper() != station.upper():
                continue
            items_by_order[oi.order_id].append(
                {
                    "id": oi.id,
                    "item_name": oi.item_name_snapshot,
                    "variant_name": oi.variant_name_snapshot,
                    "addons": oi.addons_snapshot,
                    "quantity": oi.quantity,
                    "special_instructions": oi.special_instructions,
                    "kitchen_station": oi.kitchen_station,
                    "prep_status": oi.prep_status,
                }
            )
    tables = {t.id: t for t in db.scalars(select(DiningTable).where(DiningTable.branch_id == branch_id))}
    now = datetime.now(timezone.utc)
    tickets = []
    for o in orders:
        o_items = items_by_order.get(o.id, [])
        if station and not o_items:
            continue
        placed = o.placed_at if o.placed_at.tzinfo else o.placed_at.replace(tzinfo=timezone.utc)
        elapsed_seconds = int((now - placed).total_seconds())
        tbl = tables.get(o.table_id) if o.table_id else None
        tickets.append(
            {
                "id": o.id,
                "order_number": o.order_number,
                "order_type": o.order_type,
                "table_code": tbl.code if tbl else o.order_type,
                "table_name": tbl.name if tbl else o.order_type,
                "status": o.status,
                "priority": o.priority,
                "special_instructions": o.special_instructions,
                "placed_at": o.placed_at,
                "elapsed_seconds": elapsed_seconds,
                "items": o_items,
            }
        )
    return tickets


@router.post("/orders/{order_id}/status")
def update_kitchen_order_status(
    order_id: str,
    payload: KitchenOrderStatusRequest,
    ctx: AuthContext = Depends(require_permissions("kitchen:update")),
    db: Session = Depends(get_db),
):
    tenant_id = ctx.assert_tenant_context()
    order = db.scalar(select(Order).where(Order.id == order_id, Order.tenant_id == tenant_id))
    if not order:
        raise HTTPException(status_code=404, detail="Order not found.")
    ctx.assert_branch_access(order.branch_id)

    target = payload.status.value
    allowed = ALLOWED_KITCHEN_TRANSITIONS.get(order.status, set())
    if target not in allowed:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"Cannot transition order from {order.status} to {target} in kitchen.",
        )

    now = datetime.now(timezone.utc)
    old_status = order.status
    order.status = target
    order_items = list(db.scalars(select(OrderItem).where(OrderItem.order_id == order.id)))

    if target == OrderStatus.ACCEPTED.value:
        order.accepted_at = now
    elif target == OrderStatus.PREPARING.value:
        if not order.accepted_at:
            order.accepted_at = now
        order.preparing_at = now
        for oi in order_items:
            if oi.prep_status == OrderItemPrepStatus.PENDING.value:
                oi.prep_status = OrderItemPrepStatus.PREPARING.value
    elif target == OrderStatus.READY.value:
        order.ready_at = now
        for oi in order_items:
            if oi.prep_status not in (OrderItemPrepStatus.SERVED.value, OrderItemPrepStatus.CANCELLED.value):
                oi.prep_status = OrderItemPrepStatus.READY.value
        if order.table_id:
            tbl = db.get(DiningTable, order.table_id)
            if tbl and tbl.status in (TableStatus.FOOD_PREPARATION.value, TableStatus.OCCUPIED.value, TableStatus.ORDERING.value):
                tbl.status = TableStatus.AWAITING_SERVICE.value
                tbl.version += 1
    elif target == OrderStatus.REJECTED.value:
        order.cancelled_at = now
        order.cancel_reason = payload.reason or "Rejected by kitchen"
        for oi in order_items:
            oi.prep_status = OrderItemPrepStatus.CANCELLED.value
        db.flush()
        from app.modules.orders.router import _sync_open_session_bill

        _sync_open_session_bill(db, tenant_id, order.dining_session_id)

    record_audit(
        db,
        action="KITCHEN_ORDER_STATUS_UPDATED",
        entity_type="Order",
        entity_id=order.id,
        ctx=ctx,
        before={"status": old_status},
        after={"status": target},
    )
    db.commit()

    event_payload = {"order_id": order.id, "order_number": order.order_number, "status": order.status}
    hub.emit_branch_event(tenant_id, order.branch_id, ["kds", "waiter", "floor"], "order.status_changed", event_payload)
    if order.dining_session_id:
        hub.emit_session_event(order.dining_session_id, "order.status_changed", event_payload)

    return event_payload


@router.post("/order-items/{item_id}/status")
def update_kitchen_item_status(
    item_id: str,
    payload: KitchenItemStatusRequest,
    ctx: AuthContext = Depends(require_permissions("kitchen:update")),
    db: Session = Depends(get_db),
):
    tenant_id = ctx.assert_tenant_context()
    item = db.scalar(select(OrderItem).where(OrderItem.id == item_id, OrderItem.tenant_id == tenant_id))
    if not item:
        raise HTTPException(status_code=404, detail="Order item not found.")
    order = db.get(Order, item.order_id)
    assert order is not None
    ctx.assert_branch_access(order.branch_id)

    item.prep_status = payload.prep_status.value
    now = datetime.now(timezone.utc)

    siblings = list(db.scalars(select(OrderItem).where(OrderItem.order_id == order.id)))
    active_siblings = [s for s in siblings if s.prep_status != OrderItemPrepStatus.CANCELLED.value]
    if active_siblings and all(s.prep_status == OrderItemPrepStatus.READY.value for s in active_siblings):
        order.status = OrderStatus.READY.value
        order.ready_at = now
        if order.table_id:
            tbl = db.get(DiningTable, order.table_id)
            if tbl and tbl.status == TableStatus.FOOD_PREPARATION.value:
                tbl.status = TableStatus.AWAITING_SERVICE.value
                tbl.version += 1
    elif payload.prep_status == OrderItemPrepStatus.PREPARING and order.status in (OrderStatus.PLACED.value, OrderStatus.ACCEPTED.value):
        order.status = OrderStatus.PREPARING.value
        order.preparing_at = now

    db.commit()
    hub.emit_branch_event(
        tenant_id,
        order.branch_id,
        ["kds", "waiter"],
        "order_item.status_changed",
        {"order_id": order.id, "item_id": item.id, "prep_status": item.prep_status, "order_status": order.status},
    )
    if order.dining_session_id:
        hub.emit_session_event(
            order.dining_session_id,
            "order.status_changed",
            {"order_id": order.id, "status": order.status},
        )
    return {"item_id": item.id, "prep_status": item.prep_status, "order_status": order.status}
