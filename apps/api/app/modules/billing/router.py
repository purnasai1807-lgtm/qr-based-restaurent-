from __future__ import annotations

from datetime import datetime, timezone
import secrets
from typing import Any, Optional

from fastapi import APIRouter, Depends, Header, HTTPException, Query, status
from pydantic import BaseModel, Field
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.core.audit import record_audit
from app.core.database import get_db, lock_query
from app.core.rbac import AuthContext, require_permissions
from app.core.websocket import hub
from app.models.billing import Bill, BillSplit, CashRegisterShift, Payment
from app.models.business import Promotion
from app.models.dining import DiningSession
from app.models.enums import BillStatus, CashShiftStatus, OrderStatus, TableStatus
from app.models.menu_orders import Order, OrderItem
from app.models.restaurant import Branch, DiningTable, Restaurant
from app.modules.billing.calculator import calculate_bill_totals, round_bps, split_amount_equally
from app.modules.billing.hardware import build_thermal_receipt_payload
from app.modules.sessions.router import get_active_customer_session

router = APIRouter(tags=["POS & Billing"])


class ApplyDiscountRequest(BaseModel):
    discount_minor: Optional[int] = Field(default=None, ge=0)
    promotion_code: Optional[str] = None
    reason: str = Field(min_length=2, max_length=240)


class SplitBillRequest(BaseModel):
    equal_parts: Optional[int] = Field(default=None, ge=2, le=20)
    custom_amounts_minor: Optional[list[int]] = None


class VoidBillRequest(BaseModel):
    reason: str = Field(min_length=3, max_length=300)


class OpenCashShiftRequest(BaseModel):
    branch_id: str
    opening_cash_minor: int = Field(default=0, ge=0)
    notes: Optional[str] = None


class CloseCashShiftRequest(BaseModel):
    actual_cash_minor: int = Field(ge=0)
    notes: Optional[str] = None


def _next_invoice_number(db: Session, tenant_id: str, branch_code: str) -> str:
    year = datetime.now(timezone.utc).strftime("%Y")
    count = db.scalar(select(func.count(Bill.id)).where(Bill.tenant_id == tenant_id)) or 0
    prefix = f"INV-{branch_code[:4].upper()}-{year}-{count + 1:05d}"
    for _ in range(10):
        candidate = f"{prefix}-{secrets.token_hex(2).upper()}"
        exists = db.scalar(select(Bill.id).where(Bill.tenant_id == tenant_id, Bill.invoice_number == candidate))
        if not exists:
            return candidate
    return f"{prefix}-{secrets.token_hex(4).upper()}"


def _serialize_bill(db: Session, bill: Bill) -> dict[str, Any]:
    splits = list(db.scalars(select(BillSplit).where(BillSplit.bill_id == bill.id)))
    payments = list(db.scalars(select(Payment).where(Payment.bill_id == bill.id).order_by(Payment.created_at.asc())))
    return {
        "id": bill.id,
        "branch_id": bill.branch_id,
        "dining_session_id": bill.dining_session_id,
        "order_id": bill.order_id,
        "invoice_number": bill.invoice_number,
        "currency": bill.currency,
        "subtotal_minor": bill.subtotal_minor,
        "discount_minor": bill.discount_minor,
        "discount_reason": bill.discount_reason,
        "promotion_code": bill.promotion_code,
        "service_charge_minor": bill.service_charge_minor,
        "tax_minor": bill.tax_minor,
        "delivery_fee_minor": bill.delivery_fee_minor,
        "total_minor": bill.total_minor,
        "paid_minor": bill.paid_minor,
        "balance_minor": max(0, bill.total_minor - bill.paid_minor),
        "tax_breakdown": bill.tax_breakdown_json,
        "gstin_snapshot": bill.gstin_snapshot,
        "status": bill.status,
        "version": bill.version,
        "created_at": bill.created_at,
        "closed_at": bill.closed_at,
        "splits": [
            {"id": s.id, "label": s.label, "amount_minor": s.amount_minor, "status": s.status}
            for s in splits
        ],
        "payments": [
            {
                "id": p.id,
                "provider": p.provider,
                "method": p.method,
                "amount_minor": p.amount_minor,
                "status": p.status,
                "provider_order_id": p.provider_order_id,
                "provider_payment_id": p.provider_payment_id,
                "verified_at": p.verified_at,
                "failure_reason": p.failure_reason,
            }
            for p in payments
        ],
    }


def _generate_or_refresh_session_bill(db: Session, sess: DiningSession) -> Bill:
    restaurant = db.scalar(select(Restaurant).where(Restaurant.tenant_id == sess.tenant_id))
    branch = db.get(Branch, sess.branch_id)
    assert restaurant is not None and branch is not None

    orders = list(
        db.scalars(
            select(Order).where(
                Order.dining_session_id == sess.id,
                Order.status.notin_([OrderStatus.CANCELLED.value, OrderStatus.REJECTED.value]),
            )
        )
    )
    if not orders:
        raise HTTPException(status_code=400, detail="No active orders exist in this dining session to bill.")

    subtotal_minor = sum(o.subtotal_minor for o in orders)
    delivery_fee_minor = sum(o.delivery_fee_minor for o in orders)

    existing = db.scalar(lock_query(select(Bill).where(Bill.dining_session_id == sess.id), db))
    if existing and existing.status in (BillStatus.PAID.value, BillStatus.VOIDED.value, BillStatus.REFUNDED.value):
        return existing

    discount_minor = existing.discount_minor if existing else 0
    calc = calculate_bill_totals(
        subtotal_minor=subtotal_minor,
        discount_minor=discount_minor,
        service_charge_bps=restaurant.service_charge_bps,
        tax_rate_bps=restaurant.default_tax_rate_bps,
        tax_inclusive=restaurant.tax_inclusive,
        delivery_fee_minor=delivery_fee_minor,
        gstin=restaurant.gstin,
    )

    if existing:
        existing.subtotal_minor = calc.subtotal_minor
        existing.discount_minor = calc.discount_minor
        existing.service_charge_minor = calc.service_charge_minor
        existing.tax_minor = calc.tax_minor
        existing.delivery_fee_minor = calc.delivery_fee_minor
        existing.total_minor = calc.total_minor
        existing.tax_breakdown_json = calc.tax_breakdown
        existing.version += 1
        bill = existing
    else:
        bill = Bill(
            tenant_id=sess.tenant_id,
            branch_id=sess.branch_id,
            dining_session_id=sess.id,
            invoice_number=_next_invoice_number(db, sess.tenant_id, branch.code),
            currency=restaurant.currency,
            subtotal_minor=calc.subtotal_minor,
            discount_minor=calc.discount_minor,
            service_charge_minor=calc.service_charge_minor,
            tax_minor=calc.tax_minor,
            delivery_fee_minor=calc.delivery_fee_minor,
            total_minor=calc.total_minor,
            paid_minor=0,
            tax_breakdown_json=calc.tax_breakdown,
            gstin_snapshot=restaurant.gstin,
            status=BillStatus.OPEN.value,
        )
        db.add(bill)
        db.flush()

    sess.status = "PAYMENT_PENDING"
    table = db.scalar(lock_query(select(DiningTable).where(DiningTable.id == sess.table_id), db))
    if table and table.status not in (TableStatus.CLEANING.value, TableStatus.OUT_OF_SERVICE.value):
        table.status = TableStatus.PAYMENT_PENDING.value
        table.version += 1

    return bill


@router.post("/billing/sessions/{session_id}/generate", status_code=status.HTTP_201_CREATED)
def staff_generate_session_bill(
    session_id: str,
    ctx: AuthContext = Depends(require_permissions("billing:write")),
    db: Session = Depends(get_db),
):
    tenant_id = ctx.assert_tenant_context()
    sess = db.scalar(select(DiningSession).where(DiningSession.id == session_id, DiningSession.tenant_id == tenant_id))
    if not sess:
        raise HTTPException(status_code=404, detail="Dining session not found.")
    ctx.assert_branch_access(sess.branch_id)
    bill = _generate_or_refresh_session_bill(db, sess)
    record_audit(db, action="BILL_GENERATED", entity_type="Bill", entity_id=bill.id, ctx=ctx, after={"total_minor": bill.total_minor})
    db.commit()
    resp = _serialize_bill(db, bill)
    hub.emit_branch_event(tenant_id, sess.branch_id, ["pos", "waiter", "floor"], "bill.generated", resp)
    hub.emit_session_event(sess.id, "bill.generated", resp)
    return resp


@router.post("/public/sessions/request-bill", status_code=status.HTTP_201_CREATED)
def customer_request_bill(
    sess: DiningSession = Depends(get_active_customer_session),
    db: Session = Depends(get_db),
):
    bill = _generate_or_refresh_session_bill(db, sess)
    db.commit()
    resp = _serialize_bill(db, bill)
    hub.emit_branch_event(sess.tenant_id, sess.branch_id, ["pos", "waiter", "floor"], "bill.generated", resp)
    hub.emit_session_event(sess.id, "bill.generated", resp)
    return resp


@router.post("/billing/orders/{order_id}/generate", status_code=status.HTTP_201_CREATED)
def generate_standalone_order_bill(
    order_id: str,
    ctx: AuthContext = Depends(require_permissions("billing:write")),
    db: Session = Depends(get_db),
):
    tenant_id = ctx.assert_tenant_context()
    order = db.scalar(select(Order).where(Order.id == order_id, Order.tenant_id == tenant_id))
    if not order:
        raise HTTPException(status_code=404, detail="Order not found.")
    ctx.assert_branch_access(order.branch_id)
    if order.dining_session_id:
        sess = db.get(DiningSession, order.dining_session_id)
        assert sess is not None
        bill = _generate_or_refresh_session_bill(db, sess)
        db.commit()
        return _serialize_bill(db, bill)

    existing = db.scalar(select(Bill).where(Bill.order_id == order.id))
    if existing:
        return _serialize_bill(db, existing)

    restaurant = db.scalar(select(Restaurant).where(Restaurant.tenant_id == tenant_id))
    branch = db.get(Branch, order.branch_id)
    assert restaurant is not None and branch is not None
    calc = calculate_bill_totals(
        subtotal_minor=order.subtotal_minor,
        discount_minor=0,
        service_charge_bps=0,
        tax_rate_bps=restaurant.default_tax_rate_bps,
        tax_inclusive=restaurant.tax_inclusive,
        delivery_fee_minor=order.delivery_fee_minor,
        gstin=restaurant.gstin,
    )
    bill = Bill(
        tenant_id=tenant_id,
        branch_id=order.branch_id,
        order_id=order.id,
        invoice_number=_next_invoice_number(db, tenant_id, branch.code),
        currency=restaurant.currency,
        subtotal_minor=calc.subtotal_minor,
        discount_minor=0,
        service_charge_minor=0,
        tax_minor=calc.tax_minor,
        delivery_fee_minor=calc.delivery_fee_minor,
        total_minor=calc.total_minor,
        paid_minor=0,
        tax_breakdown_json=calc.tax_breakdown,
        gstin_snapshot=restaurant.gstin,
        status=BillStatus.OPEN.value,
    )
    db.add(bill)
    db.commit()
    return _serialize_bill(db, bill)


@router.get("/billing/bills")
def list_bills(
    branch_id: Optional[str] = Query(default=None),
    status_filter: Optional[str] = Query(default=None, alias="status"),
    ctx: AuthContext = Depends(require_permissions("billing:read")),
    db: Session = Depends(get_db),
):
    tenant_id = ctx.assert_tenant_context()
    stmt = select(Bill).where(Bill.tenant_id == tenant_id).order_by(Bill.created_at.desc())
    if branch_id:
        ctx.assert_branch_access(branch_id)
        stmt = stmt.where(Bill.branch_id == branch_id)
    elif ctx.allowed_branch_ids is not None:
        stmt = stmt.where(Bill.branch_id.in_(ctx.allowed_branch_ids))
    if status_filter:
        stmt = stmt.where(Bill.status == status_filter)
    bills = list(db.scalars(stmt.limit(100)))
    return [_serialize_bill(db, b) for b in bills]


@router.get("/billing/bills/{bill_id}")
def get_bill(
    bill_id: str,
    ctx: AuthContext = Depends(require_permissions("billing:read")),
    db: Session = Depends(get_db),
):
    tenant_id = ctx.assert_tenant_context()
    bill = db.scalar(select(Bill).where(Bill.id == bill_id, Bill.tenant_id == tenant_id))
    if not bill:
        raise HTTPException(status_code=404, detail="Bill not found.")
    ctx.assert_branch_access(bill.branch_id)
    return _serialize_bill(db, bill)


@router.post("/billing/bills/{bill_id}/discount")
def apply_bill_discount(
    bill_id: str,
    payload: ApplyDiscountRequest,
    ctx: AuthContext = Depends(require_permissions("billing:discount")),
    db: Session = Depends(get_db),
):
    tenant_id = ctx.assert_tenant_context()
    bill = db.scalar(lock_query(select(Bill).where(Bill.id == bill_id, Bill.tenant_id == tenant_id), db))
    if not bill:
        raise HTTPException(status_code=404, detail="Bill not found.")
    ctx.assert_branch_access(bill.branch_id)
    if bill.status not in (BillStatus.OPEN.value, BillStatus.PARTIALLY_PAID.value):
        raise HTTPException(status_code=409, detail=f"Cannot modify discount on a {bill.status} bill.")

    discount_minor = payload.discount_minor or 0
    if payload.promotion_code:
        promo = db.scalar(
            select(Promotion).where(
                Promotion.tenant_id == tenant_id,
                Promotion.code == payload.promotion_code.strip().upper(),
                Promotion.is_active.is_(True),
            )
        )
        if not promo:
            raise HTTPException(status_code=404, detail="Promotion code not found or inactive.")
        if bill.subtotal_minor < promo.min_order_minor:
            raise HTTPException(status_code=400, detail="Order subtotal does not meet promotion minimum.")
        if promo.discount_type == "PERCENT_BPS":
            discount_minor = round_bps(bill.subtotal_minor, promo.discount_value)
        else:
            discount_minor = promo.discount_value
        if promo.max_discount_minor is not None:
            discount_minor = min(discount_minor, promo.max_discount_minor)
        bill.promotion_code = promo.code

    restaurant = db.scalar(select(Restaurant).where(Restaurant.tenant_id == tenant_id))
    assert restaurant is not None
    before_total = bill.total_minor
    calc = calculate_bill_totals(
        subtotal_minor=bill.subtotal_minor,
        discount_minor=discount_minor,
        service_charge_bps=restaurant.service_charge_bps,
        tax_rate_bps=restaurant.default_tax_rate_bps,
        tax_inclusive=restaurant.tax_inclusive,
        delivery_fee_minor=bill.delivery_fee_minor,
        gstin=restaurant.gstin,
    )
    bill.discount_minor = calc.discount_minor
    bill.discount_reason = payload.reason
    bill.service_charge_minor = calc.service_charge_minor
    bill.tax_minor = calc.tax_minor
    bill.total_minor = calc.total_minor
    bill.tax_breakdown_json = calc.tax_breakdown
    bill.version += 1

    record_audit(
        db,
        action="BILL_DISCOUNT_APPLIED",
        entity_type="Bill",
        entity_id=bill.id,
        ctx=ctx,
        before={"total_minor": before_total},
        after={"discount_minor": bill.discount_minor, "total_minor": bill.total_minor, "reason": payload.reason},
    )
    db.commit()
    return _serialize_bill(db, bill)


@router.post("/billing/bills/{bill_id}/split")
def split_bill(
    bill_id: str,
    payload: SplitBillRequest,
    ctx: AuthContext = Depends(require_permissions("billing:write")),
    db: Session = Depends(get_db),
):
    tenant_id = ctx.assert_tenant_context()
    bill = db.scalar(lock_query(select(Bill).where(Bill.id == bill_id, Bill.tenant_id == tenant_id), db))
    if not bill:
        raise HTTPException(status_code=404, detail="Bill not found.")
    ctx.assert_branch_access(bill.branch_id)
    if bill.status != BillStatus.OPEN.value or bill.paid_minor > 0:
        raise HTTPException(status_code=409, detail="Can only split an unpaid OPEN bill.")

    if payload.equal_parts:
        shares = split_amount_equally(bill.total_minor, payload.equal_parts)
    elif payload.custom_amounts_minor:
        if any(a <= 0 for a in payload.custom_amounts_minor):
            raise HTTPException(status_code=400, detail="All split amounts must be positive.")
        if sum(payload.custom_amounts_minor) != bill.total_minor:
            raise HTTPException(
                status_code=400,
                detail=f"Split amounts ({sum(payload.custom_amounts_minor)}) must sum to bill total ({bill.total_minor}).",
            )
        shares = payload.custom_amounts_minor
    else:
        raise HTTPException(status_code=400, detail="Provide equal_parts or custom_amounts_minor.")

    # Replace existing splits
    for old in db.scalars(select(BillSplit).where(BillSplit.bill_id == bill.id)):
        db.delete(old)
    db.flush()

    for idx, amt in enumerate(shares, start=1):
        db.add(BillSplit(tenant_id=tenant_id, bill_id=bill.id, label=f"Split {idx}", amount_minor=amt, status="PENDING"))

    record_audit(db, action="BILL_SPLIT", entity_type="Bill", entity_id=bill.id, ctx=ctx, after={"shares_minor": shares})
    db.commit()
    return _serialize_bill(db, bill)


@router.post("/billing/bills/{bill_id}/void")
def void_bill(
    bill_id: str,
    payload: VoidBillRequest,
    ctx: AuthContext = Depends(require_permissions("billing:void")),
    db: Session = Depends(get_db),
):
    tenant_id = ctx.assert_tenant_context()
    bill = db.scalar(lock_query(select(Bill).where(Bill.id == bill_id, Bill.tenant_id == tenant_id), db))
    if not bill:
        raise HTTPException(status_code=404, detail="Bill not found.")
    ctx.assert_branch_access(bill.branch_id)
    if bill.status == BillStatus.VOIDED.value:
        return _serialize_bill(db, bill)
    if bill.paid_minor > 0:
        raise HTTPException(status_code=409, detail="Cannot void a bill with captured payments; process a refund instead.")

    bill.status = BillStatus.VOIDED.value
    bill.closed_at = datetime.now(timezone.utc)
    bill.version += 1
    record_audit(db, action="BILL_VOIDED", entity_type="Bill", entity_id=bill.id, ctx=ctx, after={"reason": payload.reason})
    db.commit()
    return _serialize_bill(db, bill)


@router.get("/billing/bills/{bill_id}/receipt")
def get_bill_receipt(
    bill_id: str,
    ctx: AuthContext = Depends(require_permissions("billing:read")),
    db: Session = Depends(get_db),
):
    tenant_id = ctx.assert_tenant_context()
    bill = db.scalar(select(Bill).where(Bill.id == bill_id, Bill.tenant_id == tenant_id))
    if not bill:
        raise HTTPException(status_code=404, detail="Bill not found.")
    ctx.assert_branch_access(bill.branch_id)
    return _build_receipt_response(db, bill)


@router.get("/public/sessions/receipt")
def get_customer_receipt(
    x_session_token: Optional[str] = Header(default=None),
    db: Session = Depends(get_db),
):
    if not x_session_token:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="X-Session-Token header required.")
    sess = db.scalar(select(DiningSession).where(DiningSession.session_token == x_session_token))
    if not sess:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid dining session token.")
    bill = db.scalar(select(Bill).where(Bill.dining_session_id == sess.id))
    if not bill or bill.status != BillStatus.PAID.value:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Receipt is only displayed after payment has been completed.",
        )
    return _build_receipt_response(db, bill)


def _build_receipt_response(db: Session, bill: Bill) -> dict[str, Any]:
    restaurant = db.scalar(select(Restaurant).where(Restaurant.tenant_id == bill.tenant_id))
    branch = db.get(Branch, bill.branch_id)
    assert restaurant is not None and branch is not None

    order_stmt = (
        select(Order).where(Order.dining_session_id == bill.dining_session_id, Order.status.notin_(["CANCELLED", "REJECTED"]))
        if bill.dining_session_id
        else select(Order).where(Order.id == bill.order_id)
    )
    orders = list(db.scalars(order_stmt))
    oids = [o.id for o in orders]
    items = (
        list(db.scalars(select(OrderItem).where(OrderItem.order_id.in_(oids))))
        if oids
        else []
    )
    table_code = None
    if bill.dining_session_id:
        sess = db.get(DiningSession, bill.dining_session_id)
        if sess:
            tbl = db.get(DiningTable, sess.table_id)
            table_code = tbl.code if tbl else None

    item_dicts = [
        {
            "item_name": i.item_name_snapshot + (f" ({i.variant_name_snapshot})" if i.variant_name_snapshot else ""),
            "quantity": i.quantity,
            "unit_price_minor": i.unit_price_minor_snapshot,
            "line_total_minor": i.line_total_minor,
        }
        for i in items
    ]
    hardware = build_thermal_receipt_payload(
        restaurant_name=restaurant.name,
        branch_name=branch.name,
        address=branch.address or restaurant.address,
        gstin=bill.gstin_snapshot,
        invoice_number=bill.invoice_number,
        table_code=table_code,
        currency=bill.currency,
        items=item_dicts,
        subtotal_minor=bill.subtotal_minor,
        discount_minor=bill.discount_minor,
        service_charge_minor=bill.service_charge_minor,
        tax_minor=bill.tax_minor,
        tax_breakdown=bill.tax_breakdown_json or {},
        total_minor=bill.total_minor,
        paid_minor=bill.paid_minor,
        footer=restaurant.receipt_footer,
    )
    return {
        "bill": _serialize_bill(db, bill),
        "restaurant": {
            "name": restaurant.name,
            "legal_name": restaurant.legal_name,
            "gstin": bill.gstin_snapshot,
            "branch_name": branch.name,
            "address": branch.address or restaurant.address,
            "receipt_footer": restaurant.receipt_footer,
        },
        "table_code": table_code,
        "items": item_dicts,
        "hardware_printer_payload": hardware,
    }


# --- CASH DRAWER SHIFTS & RECONCILIATION ---

@router.get("/billing/cash-shifts")
def list_cash_shifts(
    branch_id: str = Query(...),
    ctx: AuthContext = Depends(require_permissions("cash_shifts:manage")),
    db: Session = Depends(get_db),
):
    tenant_id = ctx.assert_tenant_context()
    ctx.assert_branch_access(branch_id)
    shifts = list(
        db.scalars(
            select(CashRegisterShift)
            .where(CashRegisterShift.tenant_id == tenant_id, CashRegisterShift.branch_id == branch_id)
            .order_by(CashRegisterShift.opened_at.desc())
            .limit(30)
        )
    )
    return [
        {
            "id": s.id,
            "branch_id": s.branch_id,
            "cashier_user_id": s.cashier_user_id,
            "opening_cash_minor": s.opening_cash_minor,
            "expected_cash_minor": s.expected_cash_minor,
            "actual_cash_minor": s.actual_cash_minor,
            "discrepancy_minor": s.discrepancy_minor,
            "status": s.status,
            "opened_at": s.opened_at,
            "closed_at": s.closed_at,
            "notes": s.notes,
        }
        for s in shifts
    ]


@router.post("/billing/cash-shifts/open", status_code=status.HTTP_201_CREATED)
def open_cash_shift(
    payload: OpenCashShiftRequest,
    ctx: AuthContext = Depends(require_permissions("cash_shifts:manage")),
    db: Session = Depends(get_db),
):
    tenant_id = ctx.assert_tenant_context()
    ctx.assert_branch_access(payload.branch_id)
    existing = db.scalar(
        select(CashRegisterShift).where(
            CashRegisterShift.tenant_id == tenant_id,
            CashRegisterShift.branch_id == payload.branch_id,
            CashRegisterShift.cashier_user_id == ctx.user.id,
            CashRegisterShift.status == CashShiftStatus.OPEN.value,
        )
    )
    if existing:
        raise HTTPException(status_code=409, detail="You already have an open cash register shift at this branch.")
    shift = CashRegisterShift(
        tenant_id=tenant_id,
        branch_id=payload.branch_id,
        cashier_user_id=ctx.user.id,
        opening_cash_minor=payload.opening_cash_minor,
        expected_cash_minor=payload.opening_cash_minor,
        status=CashShiftStatus.OPEN.value,
        notes=payload.notes,
    )
    db.add(shift)
    db.flush()
    record_audit(db, action="CASH_SHIFT_OPENED", entity_type="CashRegisterShift", entity_id=shift.id, ctx=ctx, after={"opening_cash_minor": shift.opening_cash_minor})
    db.commit()
    return {"id": shift.id, "status": shift.status, "opening_cash_minor": shift.opening_cash_minor, "expected_cash_minor": shift.expected_cash_minor}


@router.post("/billing/cash-shifts/{shift_id}/close")
def close_cash_shift(
    shift_id: str,
    payload: CloseCashShiftRequest,
    ctx: AuthContext = Depends(require_permissions("cash_shifts:manage")),
    db: Session = Depends(get_db),
):
    tenant_id = ctx.assert_tenant_context()
    shift = db.scalar(
        lock_query(select(CashRegisterShift).where(CashRegisterShift.id == shift_id, CashRegisterShift.tenant_id == tenant_id), db)
    )
    if not shift:
        raise HTTPException(status_code=404, detail="Cash shift not found.")
    ctx.assert_branch_access(shift.branch_id)
    if shift.status == CashShiftStatus.CLOSED.value:
        raise HTTPException(status_code=409, detail="Cash shift is already closed.")

    shift.actual_cash_minor = payload.actual_cash_minor
    shift.discrepancy_minor = payload.actual_cash_minor - shift.expected_cash_minor
    shift.status = CashShiftStatus.CLOSED.value
    shift.closed_at = datetime.now(timezone.utc)
    if payload.notes:
        shift.notes = payload.notes

    record_audit(
        db,
        action="CASH_SHIFT_CLOSED",
        entity_type="CashRegisterShift",
        entity_id=shift.id,
        ctx=ctx,
        after={
            "expected_cash_minor": shift.expected_cash_minor,
            "actual_cash_minor": shift.actual_cash_minor,
            "discrepancy_minor": shift.discrepancy_minor,
        },
    )
    db.commit()
    return {
        "id": shift.id,
        "status": shift.status,
        "expected_cash_minor": shift.expected_cash_minor,
        "actual_cash_minor": shift.actual_cash_minor,
        "discrepancy_minor": shift.discrepancy_minor,
    }
