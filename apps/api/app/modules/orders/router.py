from __future__ import annotations

from datetime import datetime, timezone
from decimal import Decimal
from typing import Any, Optional

from fastapi import APIRouter, Depends, Header, HTTPException, Query, status
from pydantic import BaseModel, Field
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.core.audit import record_audit
from app.core.database import get_db, lock_query
from app.core.idempotency import check_idempotency, save_idempotency
from app.core.rbac import AuthContext, require_permissions
from app.core.websocket import hub
from app.models.billing import Bill
from app.models.business import Ingredient, Recipe, StockMovement
from app.models.dining import DiningSession
from app.models.enums import BillStatus, OrderStatus, OrderType, TableStatus
from app.models.menu_orders import MenuItem, MenuItemAddon, MenuItemVariant, Order, OrderItem
from app.models.platform import Notification
from app.models.restaurant import Branch, DiningTable, Restaurant
from app.modules.billing.calculator import calculate_bill_totals
from app.modules.sessions.router import get_active_customer_session

router = APIRouter(tags=["Order Management"])


class OrderItemRequest(BaseModel):
    menu_item_id: str
    quantity: int = Field(ge=1, le=99)
    variant_id: Optional[str] = None
    addon_ids: list[str] = Field(default_factory=list)
    special_instructions: Optional[str] = Field(default=None, max_length=300)


class CreateDineInOrderRequest(BaseModel):
    items: list[OrderItemRequest] = Field(min_length=1)
    special_instructions: Optional[str] = Field(default=None, max_length=500)


class CreateOmnichannelOrderRequest(BaseModel):
    order_type: OrderType
    items: list[OrderItemRequest] = Field(min_length=1)
    customer_name: Optional[str] = Field(default=None, max_length=180)
    customer_phone: Optional[str] = Field(default=None, max_length=32)
    delivery_address: Optional[str] = Field(default=None, max_length=500)
    special_instructions: Optional[str] = Field(default=None, max_length=500)


class CancelOrderRequest(BaseModel):
    reason: str = Field(min_length=2, max_length=300)


def _round_bps(amount_minor: int, bps: int) -> int:
    """Exact integer round-half-up basis-point calculation. Zero floating-point math."""
    return (amount_minor * bps + 5000) // 10000


def _generate_order_number(db: Session, tenant_id: str, branch_code: str) -> str:
    count = db.scalar(select(func.count(Order.id)).where(Order.tenant_id == tenant_id)) or 0
    return f"{branch_code[:4].upper()}-{count + 1001}"


def _sync_open_session_bill(db: Session, tenant_id: str, session_id: Optional[str]) -> None:
    """Keep any unpaid OPEN bill synced automatically when orders are added or cancelled."""
    if not session_id:
        return
    bill = db.scalar(
        lock_query(
            select(Bill).where(
                Bill.dining_session_id == session_id,
                Bill.tenant_id == tenant_id,
                Bill.status == BillStatus.OPEN.value,
                Bill.paid_minor == 0,
            ),
            db,
        )
    )
    if not bill:
        return
    restaurant = db.scalar(select(Restaurant).where(Restaurant.tenant_id == tenant_id))
    if not restaurant:
        return
    active_orders = list(
        db.scalars(
            select(Order).where(
                Order.dining_session_id == session_id,
                Order.status.notin_([OrderStatus.CANCELLED.value, OrderStatus.REJECTED.value]),
            )
        )
    )
    if not active_orders:
        bill.subtotal_minor = 0
        bill.discount_minor = 0
        bill.service_charge_minor = 0
        bill.tax_minor = 0
        bill.delivery_fee_minor = 0
        bill.total_minor = 0
        bill.tax_breakdown_json = {}
        bill.version += 1
        return
    calc = calculate_bill_totals(
        subtotal_minor=sum(o.subtotal_minor for o in active_orders),
        discount_minor=bill.discount_minor,
        service_charge_bps=restaurant.service_charge_bps,
        tax_rate_bps=restaurant.default_tax_rate_bps,
        tax_inclusive=restaurant.tax_inclusive,
        delivery_fee_minor=sum(o.delivery_fee_minor for o in active_orders),
        gstin=restaurant.gstin,
    )
    bill.subtotal_minor = calc.subtotal_minor
    bill.discount_minor = calc.discount_minor
    bill.service_charge_minor = calc.service_charge_minor
    bill.tax_minor = calc.tax_minor
    bill.delivery_fee_minor = calc.delivery_fee_minor
    bill.total_minor = calc.total_minor
    bill.tax_breakdown_json = calc.tax_breakdown
    bill.version += 1


def _consume_recipes_for_order(db: Session, order: Order, order_items: list[OrderItem]) -> int:
    """Deduct inventory ONLY for menu items that have explicitly configured recipes."""
    movements = 0
    for oi in order_items:
        if not oi.menu_item_id:
            continue
        recipes = list(
            db.scalars(
                select(Recipe).where(
                    Recipe.tenant_id == order.tenant_id,
                    Recipe.menu_item_id == oi.menu_item_id,
                )
            )
        )
        for rec in recipes:
            ing = db.scalar(
                lock_query(
                    select(Ingredient).where(
                        Ingredient.id == rec.ingredient_id,
                        Ingredient.tenant_id == order.tenant_id,
                    ),
                    db,
                )
            )
            if not ing:
                continue
            delta = -(Decimal(rec.quantity_required) * Decimal(oi.quantity))
            ing.current_stock = Decimal(ing.current_stock) + delta
            db.add(
                StockMovement(
                    tenant_id=order.tenant_id,
                    branch_id=order.branch_id,
                    ingredient_id=ing.id,
                    movement_type="CONSUMPTION",
                    quantity_delta=delta,
                    unit_cost_minor=ing.unit_cost_minor,
                    reference_type="ORDER",
                    reference_id=order.id,
                    reason=f"Order {order.order_number} ({oi.quantity}x {oi.item_name_snapshot})",
                )
            )
            movements += 1
    return movements


def _build_and_save_order(
    db: Session,
    *,
    tenant_id: str,
    branch: Branch,
    restaurant: Restaurant,
    order_type: str,
    item_reqs: list[OrderItemRequest],
    special_instructions: Optional[str],
    dining_session: Optional[DiningSession] = None,
    table: Optional[DiningTable] = None,
    delivery_address: Optional[str] = None,
    delivery_fee_minor: int = 0,
) -> dict[str, Any]:
    subtotal_minor = 0
    tax_minor = 0
    order_items_to_create: list[OrderItem] = []

    for req in item_reqs:
        mi = db.scalar(
            select(MenuItem).where(
                MenuItem.id == req.menu_item_id,
                MenuItem.tenant_id == tenant_id,
                MenuItem.is_active.is_(True),
            )
        )
        if not mi:
            raise HTTPException(status_code=404, detail=f"Menu item {req.menu_item_id} not found.")
        if mi.branch_id and mi.branch_id != branch.id:
            raise HTTPException(status_code=400, detail=f"Item '{mi.name}' is not available at this branch.")
        if not mi.is_available:
            raise HTTPException(status_code=409, detail=f"'{mi.name}' is currently out of stock.")

        variant_name = None
        variant_delta = 0
        if req.variant_id:
            v = db.scalar(
                select(MenuItemVariant).where(
                    MenuItemVariant.id == req.variant_id,
                    MenuItemVariant.menu_item_id == mi.id,
                    MenuItemVariant.tenant_id == tenant_id,
                )
            )
            if not v or not v.is_available:
                raise HTTPException(status_code=400, detail="Selected item variant is unavailable.")
            variant_name = v.name
            variant_delta = v.price_delta_minor

        addons_snapshot: list[dict[str, Any]] = []
        addons_total = 0
        for aid in req.addon_ids:
            addon = db.scalar(
                select(MenuItemAddon).where(
                    MenuItemAddon.id == aid,
                    MenuItemAddon.menu_item_id == mi.id,
                    MenuItemAddon.tenant_id == tenant_id,
                )
            )
            if not addon or not addon.is_available:
                raise HTTPException(status_code=400, detail="Selected add-on is unavailable.")
            addons_snapshot.append({"id": addon.id, "name": addon.name, "price_minor": addon.price_minor})
            addons_total += addon.price_minor

        unit_effective = mi.base_price_minor + variant_delta + addons_total
        line_total = unit_effective * req.quantity
        rate_bps = mi.tax_rate_bps if mi.tax_rate_bps is not None else restaurant.default_tax_rate_bps

        if restaurant.tax_inclusive and rate_bps > 0:
            # Extract tax portion from inclusive price using exact integer arithmetic
            line_tax = (line_total * rate_bps + ((10000 + rate_bps) // 2)) // (10000 + rate_bps)
        else:
            line_tax = _round_bps(line_total, rate_bps)

        subtotal_minor += line_total
        tax_minor += line_tax

        order_items_to_create.append(
            OrderItem(
                tenant_id=tenant_id,
                order_id="",  # populated after order flush
                menu_item_id=mi.id,
                item_name_snapshot=mi.name,
                unit_price_minor_snapshot=mi.base_price_minor,
                variant_name_snapshot=variant_name,
                variant_price_delta_minor=variant_delta,
                addons_snapshot=addons_snapshot,
                quantity=req.quantity,
                line_total_minor=line_total,
                tax_rate_bps_snapshot=rate_bps,
                special_instructions=req.special_instructions,
                kitchen_station=mi.kitchen_station,
                prep_status="PENDING",
            )
        )

    total_minor = (subtotal_minor if restaurant.tax_inclusive else subtotal_minor + tax_minor) + delivery_fee_minor
    order_number = _generate_order_number(db, tenant_id, branch.code)

    order = Order(
        tenant_id=tenant_id,
        branch_id=branch.id,
        dining_session_id=dining_session.id if dining_session else None,
        table_id=table.id if table else None,
        order_number=order_number,
        order_type=order_type,
        status=OrderStatus.PLACED.value,
        special_instructions=special_instructions,
        delivery_address=delivery_address,
        delivery_status="PENDING" if order_type == OrderType.DELIVERY.value else None,
        delivery_fee_minor=delivery_fee_minor,
        subtotal_minor=subtotal_minor,
        tax_minor=tax_minor,
        total_minor=total_minor,
    )
    db.add(order)
    db.flush()

    for oi in order_items_to_create:
        oi.order_id = order.id
        db.add(oi)
    db.flush()

    # Deduct recipe stock where configured
    _consume_recipes_for_order(db, order, order_items_to_create)

    # Keep any existing unpaid OPEN bill automatically synced with this new order
    if dining_session:
        _sync_open_session_bill(db, tenant_id, dining_session.id)

    if table and table.status in (
        TableStatus.OCCUPIED.value,
        TableStatus.RESERVED_CHECKED_IN.value,
        TableStatus.ORDERING.value,
        TableStatus.SERVED.value,
        TableStatus.AWAITING_SERVICE.value,
        TableStatus.BILL_REQUESTED.value,
    ):
        table.status = TableStatus.FOOD_PREPARATION.value
        table.version += 1

    db.add(
        Notification(
            tenant_id=tenant_id,
            branch_id=branch.id,
            channel="IN_APP",
            event_type="ORDER_PLACED",
            title=f"New order {order.order_number}",
            body=f"{len(order_items_to_create)} item line(s) placed" + (f" for Table {table.code}" if table else f" ({order_type})"),
            payload_json={"order_id": order.id, "order_number": order.order_number},
        )
    )

    response = {
        "id": order.id,
        "order_number": order.order_number,
        "order_type": order.order_type,
        "dining_session_id": order.dining_session_id,
        "table_code": table.code if table else None,
        "status": order.status,
        "subtotal_minor": order.subtotal_minor,
        "tax_minor": order.tax_minor,
        "delivery_fee_minor": order.delivery_fee_minor,
        "total_minor": order.total_minor,
        "placed_at": order.placed_at.isoformat() if order.placed_at else None,
        "items": [
            {
                "id": oi.id,
                "item_name": oi.item_name_snapshot,
                "variant_name": oi.variant_name_snapshot,
                "addons": oi.addons_snapshot,
                "quantity": oi.quantity,
                "unit_price_minor": oi.unit_price_minor_snapshot,
                "line_total_minor": oi.line_total_minor,
                "kitchen_station": oi.kitchen_station,
                "prep_status": oi.prep_status,
            }
            for oi in order_items_to_create
        ],
    }
    return response


@router.post("/public/sessions/orders", status_code=status.HTTP_201_CREATED)
def place_dine_in_order(
    payload: CreateDineInOrderRequest,
    idempotency_key: Optional[str] = Header(default=None, alias="Idempotency-Key"),
    sess: DiningSession = Depends(get_active_customer_session),
    db: Session = Depends(get_db),
):
    req_dict = payload.model_dump()
    cached = check_idempotency(db, key=idempotency_key, scope=f"dinein_order:{sess.id}", payload=req_dict)
    if cached is not None:
        return cached

    branch = db.get(Branch, sess.branch_id)
    restaurant = db.scalar(select(Restaurant).where(Restaurant.tenant_id == sess.tenant_id))
    table = db.scalar(lock_query(select(DiningTable).where(DiningTable.id == sess.table_id), db))
    assert branch is not None and restaurant is not None and table is not None

    if "DINE_IN" not in (restaurant.enabled_order_types or ["DINE_IN"]):
        raise HTTPException(status_code=403, detail="Dine-in ordering is currently disabled for this restaurant.")

    resp = _build_and_save_order(
        db,
        tenant_id=sess.tenant_id,
        branch=branch,
        restaurant=restaurant,
        order_type=OrderType.DINE_IN.value,
        item_reqs=payload.items,
        special_instructions=payload.special_instructions,
        dining_session=sess,
        table=table,
    )
    save_idempotency(
        db,
        key=idempotency_key,
        scope=f"dinein_order:{sess.id}",
        tenant_id=sess.tenant_id,
        payload=req_dict,
        response_status=201,
        response_body=resp,
    )
    db.commit()

    hub.emit_branch_event(
        sess.tenant_id,
        branch.id,
        ["kds", "waiter", "floor", "pos"],
        "order.placed",
        resp,
    )
    hub.emit_session_event(sess.id, "order.placed", resp)
    return resp


@router.post("/public/branches/{branch_id}/omnichannel-orders", status_code=status.HTTP_201_CREATED)
def place_omnichannel_order(
    branch_id: str,
    payload: CreateOmnichannelOrderRequest,
    idempotency_key: Optional[str] = Header(default=None, alias="Idempotency-Key"),
    db: Session = Depends(get_db),
):
    if payload.order_type == OrderType.DINE_IN:
        raise HTTPException(status_code=400, detail="Use table QR session for dine-in orders.")

    branch = db.scalar(select(Branch).where(Branch.id == branch_id, Branch.is_active.is_(True), Branch.is_accepting_orders.is_(True)))
    if not branch:
        raise HTTPException(status_code=404, detail="Branch not found or not accepting orders.")
    restaurant = db.scalar(select(Restaurant).where(Restaurant.tenant_id == branch.tenant_id, Restaurant.is_active.is_(True)))
    if not restaurant:
        raise HTTPException(status_code=404, detail="Restaurant unavailable.")

    if payload.order_type.value not in (restaurant.enabled_order_types or []):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail=f"{payload.order_type.value} ordering is not enabled for this restaurant.",
        )
    if payload.order_type == OrderType.DELIVERY and not (payload.delivery_address and payload.delivery_address.strip()):
        raise HTTPException(status_code=400, detail="Delivery address is required for delivery orders.")

    req_dict = payload.model_dump()
    cached = check_idempotency(db, key=idempotency_key, scope=f"omni_order:{branch.id}", payload=req_dict)
    if cached is not None:
        return cached

    delivery_fee = branch.delivery_fee_minor if payload.order_type == OrderType.DELIVERY else 0
    resp = _build_and_save_order(
        db,
        tenant_id=branch.tenant_id,
        branch=branch,
        restaurant=restaurant,
        order_type=payload.order_type.value,
        item_reqs=payload.items,
        special_instructions=payload.special_instructions,
        delivery_address=payload.delivery_address,
        delivery_fee_minor=delivery_fee,
    )
    save_idempotency(
        db,
        key=idempotency_key,
        scope=f"omni_order:{branch.id}",
        tenant_id=branch.tenant_id,
        payload=req_dict,
        response_status=201,
        response_body=resp,
    )
    db.commit()
    hub.emit_branch_event(branch.tenant_id, branch.id, ["kds", "pos"], "order.placed", resp)
    return resp


@router.get("/orders")
def list_orders(
    branch_id: Optional[str] = Query(default=None),
    status_filter: Optional[str] = Query(default=None, alias="status"),
    dining_session_id: Optional[str] = Query(default=None),
    ctx: AuthContext = Depends(require_permissions("orders:read")),
    db: Session = Depends(get_db),
):
    tenant_id = ctx.assert_tenant_context()
    stmt = select(Order).where(Order.tenant_id == tenant_id).order_by(Order.placed_at.desc())
    if branch_id:
        ctx.assert_branch_access(branch_id)
        stmt = stmt.where(Order.branch_id == branch_id)
    elif ctx.allowed_branch_ids is not None:
        stmt = stmt.where(Order.branch_id.in_(ctx.allowed_branch_ids))
    if status_filter:
        stmt = stmt.where(Order.status == status_filter)
    if dining_session_id:
        stmt = stmt.where(Order.dining_session_id == dining_session_id)

    orders = list(db.scalars(stmt.limit(100)))
    oids = [o.id for o in orders]
    items_map: dict[str, list[dict]] = {oid: [] for oid in oids}
    if oids:
        for oi in db.scalars(select(OrderItem).where(OrderItem.order_id.in_(oids))):
            items_map[oi.order_id].append(
                {
                    "id": oi.id,
                    "item_name": oi.item_name_snapshot,
                    "variant_name": oi.variant_name_snapshot,
                    "addons": oi.addons_snapshot,
                    "quantity": oi.quantity,
                    "unit_price_minor": oi.unit_price_minor_snapshot,
                    "line_total_minor": oi.line_total_minor,
                    "prep_status": oi.prep_status,
                    "kitchen_station": oi.kitchen_station,
                }
            )
    tables = {t.id: t.code for t in db.scalars(select(DiningTable).where(DiningTable.tenant_id == tenant_id))}
    return [
        {
            "id": o.id,
            "branch_id": o.branch_id,
            "dining_session_id": o.dining_session_id,
            "table_code": tables.get(o.table_id) if o.table_id else None,
            "order_number": o.order_number,
            "order_type": o.order_type,
            "status": o.status,
            "subtotal_minor": o.subtotal_minor,
            "tax_minor": o.tax_minor,
            "delivery_fee_minor": o.delivery_fee_minor,
            "total_minor": o.total_minor,
            "special_instructions": o.special_instructions,
            "placed_at": o.placed_at,
            "items": items_map.get(o.id, []),
        }
        for o in orders
    ]


@router.post("/orders/{order_id}/cancel")
def cancel_order(
    order_id: str,
    payload: CancelOrderRequest,
    ctx: AuthContext = Depends(require_permissions("orders:cancel")),
    db: Session = Depends(get_db),
):
    tenant_id = ctx.assert_tenant_context()
    order = db.scalar(select(Order).where(Order.id == order_id, Order.tenant_id == tenant_id))
    if not order:
        raise HTTPException(status_code=404, detail="Order not found.")
    ctx.assert_branch_access(order.branch_id)

    if order.status in (OrderStatus.COMPLETED.value, OrderStatus.CANCELLED.value):
        raise HTTPException(status_code=409, detail=f"Cannot cancel order in status {order.status}.")

    old_status = order.status
    order.status = OrderStatus.CANCELLED.value
    order.cancelled_at = datetime.now(timezone.utc)
    order.cancel_reason = payload.reason
    for oi in db.scalars(select(OrderItem).where(OrderItem.order_id == order.id)):
        oi.prep_status = "CANCELLED"

    db.flush()
    _sync_open_session_bill(db, tenant_id, order.dining_session_id)

    record_audit(
        db,
        action="ORDER_CANCELLED",
        entity_type="Order",
        entity_id=order.id,
        ctx=ctx,
        before={"status": old_status},
        after={"status": order.status, "reason": payload.reason},
    )
    db.commit()
    hub.emit_branch_event(tenant_id, order.branch_id, ["kds", "waiter", "pos"], "order.cancelled", {"order_id": order.id, "order_number": order.order_number})
    if order.dining_session_id:
        hub.emit_session_event(order.dining_session_id, "order.cancelled", {"order_id": order.id, "status": order.status})
    return {"id": order.id, "status": order.status, "cancel_reason": order.cancel_reason}
