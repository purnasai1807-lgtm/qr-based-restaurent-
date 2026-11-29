from __future__ import annotations

import csv
import io
from datetime import datetime, timedelta, timezone
from typing import Optional

from fastapi import APIRouter, Depends, Query, Response
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.core.rbac import AuthContext, require_permissions
from app.models.billing import Bill, Payment
from app.models.business import Feedback, Ingredient
from app.models.dining import DiningSession
from app.models.enums import BillStatus, OrderStatus, PaymentStatus
from app.models.menu_orders import Order, OrderItem
from app.models.restaurant import Branch, DiningTable, Restaurant

router = APIRouter(prefix="/analytics", tags=["Analytics & Reporting"])


def _as_utc(dt: datetime) -> datetime:
    return dt if dt.tzinfo else dt.replace(tzinfo=timezone.utc)


def _format_inr_plain(minor: int, currency: str = "INR") -> str:
    sym = "₹" if currency == "INR" else f"{currency} "
    return f"{sym}{minor // 100:,}.{minor % 100:02d}"


def _resolve_date_window(period: str, start_date: Optional[datetime], end_date: Optional[datetime]) -> tuple[datetime, datetime]:
    now = datetime.now(timezone.utc)
    if start_date and end_date:
        return _as_utc(start_date), _as_utc(end_date)
    if period == "daily":
        return now.replace(hour=0, minute=0, second=0, microsecond=0), now
    if period == "weekly":
        return now - timedelta(days=7), now
    if period == "monthly":
        return now - timedelta(days=30), now
    return now - timedelta(days=3650), now


@router.get("/overview")
def analytics_overview(
    branch_id: Optional[str] = Query(default=None),
    period: str = Query(default="all", pattern="^(daily|weekly|monthly|all)$"),
    start_date: Optional[datetime] = Query(default=None),
    end_date: Optional[datetime] = Query(default=None),
    ctx: AuthContext = Depends(require_permissions("analytics:read")),
    db: Session = Depends(get_db),
):
    """
    100% real database-calculated analytics with plain-language explanations and honest empty states.
    NEVER fabricates sales, orders, customers, or metrics.
    """
    tenant_id = ctx.assert_tenant_context()
    if branch_id:
        ctx.assert_branch_access(branch_id)

    restaurant = db.scalar(select(Restaurant).where(Restaurant.tenant_id == tenant_id))
    currency = restaurant.currency if restaurant else "INR"
    win_start, win_end = _resolve_date_window(period, start_date, end_date)

    # Filter helper
    branch_filter = [branch_id] if branch_id else (list(ctx.allowed_branch_ids) if ctx.allowed_branch_ids is not None else None)

    bill_stmt = select(Bill).where(
        Bill.tenant_id == tenant_id,
        Bill.status.in_([BillStatus.PAID.value, BillStatus.PARTIALLY_PAID.value]),
        Bill.created_at >= win_start,
        Bill.created_at <= win_end,
    )
    order_stmt = select(Order).where(
        Order.tenant_id == tenant_id,
        Order.placed_at >= win_start,
        Order.placed_at <= win_end,
    )
    pay_stmt = select(Payment).where(
        Payment.tenant_id == tenant_id,
        Payment.created_at >= win_start,
        Payment.created_at <= win_end,
    )
    table_stmt = select(DiningTable).where(DiningTable.tenant_id == tenant_id, DiningTable.is_active.is_(True))
    ing_stmt = select(Ingredient).where(
        Ingredient.tenant_id == tenant_id,
        Ingredient.is_active.is_(True),
        Ingredient.current_stock <= Ingredient.low_stock_threshold,
    )
    fb_stmt = select(Feedback).where(
        Feedback.tenant_id == tenant_id,
        Feedback.created_at >= win_start,
        Feedback.created_at <= win_end,
    )

    if branch_filter is not None:
        bill_stmt = bill_stmt.where(Bill.branch_id.in_(branch_filter))
        order_stmt = order_stmt.where(Order.branch_id.in_(branch_filter))
        pay_stmt = pay_stmt.where(Payment.branch_id.in_(branch_filter))
        table_stmt = table_stmt.where(DiningTable.branch_id.in_(branch_filter))
        ing_stmt = ing_stmt.where(Ingredient.branch_id.in_(branch_filter))
        fb_stmt = fb_stmt.where(Feedback.branch_id.in_(branch_filter))

    bills = list(db.scalars(bill_stmt))
    orders = list(db.scalars(order_stmt))
    payments = list(db.scalars(pay_stmt))
    tables = list(db.scalars(table_stmt))
    low_stock_items = list(db.scalars(ing_stmt))
    feedback_rows = list(db.scalars(fb_stmt))

    total_sales_minor = sum(b.paid_minor for b in bills)
    valid_orders = [o for o in orders if o.status not in (OrderStatus.CANCELLED.value, OrderStatus.REJECTED.value)]
    cancelled_orders = [o for o in orders if o.status in (OrderStatus.CANCELLED.value, OrderStatus.REJECTED.value)]
    total_orders = len(valid_orders)
    aov_minor = (sum(o.total_minor for o in valid_orders) // total_orders) if total_orders > 0 else 0

    active_tables = sum(1 for t in tables if t.status not in ("AVAILABLE", "OUT_OF_SERVICE"))
    total_tables = len(tables)
    utilization_pct = round((active_tables / total_tables) * 100, 1) if total_tables > 0 else 0.0

    prep_minutes = []
    for o in valid_orders:
        if o.ready_at and o.placed_at:
            diff = (_as_utc(o.ready_at) - _as_utc(o.placed_at)).total_seconds() / 60.0
            if diff >= 0:
                prep_minutes.append(diff)
    avg_prep_minutes = round(sum(prep_minutes) / len(prep_minutes), 1) if prep_minutes else None

    cancellation_rate_pct = round((len(cancelled_orders) / len(orders)) * 100, 1) if orders else 0.0

    settled_payments = [p for p in payments if p.status == PaymentStatus.CAPTURED.value]
    attempted_payments = [p for p in payments if p.status in (PaymentStatus.CAPTURED.value, PaymentStatus.FAILED.value)]
    payment_success_rate_pct = (
        round((len(settled_payments) / len(attempted_payments)) * 100, 1) if attempted_payments else None
    )

    avg_rating = round(sum(f.rating for f in feedback_rows) / len(feedback_rows), 2) if feedback_rows else None

    # Top-selling items strictly from actual non-cancelled orders
    valid_order_ids = [o.id for o in valid_orders]
    top_items = []
    if valid_order_ids:
        rows = db.execute(
            select(
                OrderItem.item_name_snapshot,
                func.sum(OrderItem.quantity).label("qty"),
                func.sum(OrderItem.line_total_minor).label("rev"),
            )
            .where(OrderItem.order_id.in_(valid_order_ids))
            .group_by(OrderItem.item_name_snapshot)
            .order_by(func.sum(OrderItem.quantity).desc())
            .limit(10)
        ).all()
        top_items = [{"item_name": r[0], "quantity_sold": int(r[1]), "revenue_minor": int(r[2])} for r in rows]

    # Revenue by branch
    branches = list(db.scalars(select(Branch).where(Branch.tenant_id == tenant_id)))
    branch_rev_map: dict[str, int] = {b.id: 0 for b in branches}
    branch_ord_map: dict[str, int] = {b.id: 0 for b in branches}
    for b in bills:
        if b.branch_id in branch_rev_map:
            branch_rev_map[b.branch_id] += b.paid_minor
    for o in valid_orders:
        if o.branch_id in branch_ord_map:
            branch_ord_map[o.branch_id] += 1

    return {
        "currency": currency,
        "period": period,
        "has_data": len(orders) > 0 or len(bills) > 0,
        "kpis": {
            "total_sales_minor": total_sales_minor,
            "total_sales_summary": (
                f"You collected {_format_inr_plain(total_sales_minor, currency)} in settled payments."
                if total_sales_minor > 0
                else "No settled sales recorded yet for this period."
            ),
            "total_orders": total_orders,
            "average_order_value_minor": aov_minor,
            "average_order_value_summary": (
                f"Customers spend an average of {_format_inr_plain(aov_minor, currency)} per order."
                if total_orders > 0
                else "No completed orders yet to calculate average spend."
            ),
            "active_tables": active_tables,
            "total_tables": total_tables,
            "table_utilization_percent": utilization_pct,
            "average_prep_time_minutes": avg_prep_minutes,
            "average_prep_time_summary": (
                f"Kitchen prepares an order in {avg_prep_minutes} minutes on average."
                if avg_prep_minutes is not None
                else "No orders marked ready yet."
            ),
            "low_stock_count": len(low_stock_items),
            "cancellation_rate_percent": cancellation_rate_pct,
            "payment_success_rate_percent": payment_success_rate_pct,
            "average_customer_rating": avg_rating,
            "feedback_count": len(feedback_rows),
        },
        "revenue_by_branch": [
            {
                "branch_id": br.id,
                "branch_name": br.name,
                "revenue_minor": branch_rev_map.get(br.id, 0),
                "orders_count": branch_ord_map.get(br.id, 0),
            }
            for br in branches
            if branch_filter is None or br.id in branch_filter
        ],
        "top_selling_items": top_items,
        "low_stock_items": [
            {
                "id": i.id,
                "name": i.name,
                "current_stock": str(i.current_stock),
                "low_stock_threshold": str(i.low_stock_threshold),
                "unit": i.unit,
            }
            for i in low_stock_items
        ],
    }


@router.get("/export.csv")
def export_sales_csv(
    branch_id: Optional[str] = Query(default=None),
    ctx: AuthContext = Depends(require_permissions("analytics:read")),
    db: Session = Depends(get_db),
):
    tenant_id = ctx.assert_tenant_context()
    stmt = select(Bill).where(Bill.tenant_id == tenant_id).order_by(Bill.created_at.desc())
    if branch_id:
        ctx.assert_branch_access(branch_id)
        stmt = stmt.where(Bill.branch_id == branch_id)
    bills = list(db.scalars(stmt))

    buf = io.StringIO()
    writer = csv.writer(buf)
    writer.writerow(["Invoice Number", "Status", "Currency", "Subtotal", "Discount", "Service Charge", "Tax", "Total", "Paid", "Created At"])
    for b in bills:
        writer.writerow([
            b.invoice_number,
            b.status,
            b.currency,
            f"{b.subtotal_minor / 100:.2f}",
            f"{b.discount_minor / 100:.2f}",
            f"{b.service_charge_minor / 100:.2f}",
            f"{b.tax_minor / 100:.2f}",
            f"{b.total_minor / 100:.2f}",
            f"{b.paid_minor / 100:.2f}",
            b.created_at.isoformat() if b.created_at else "",
        ])
    return Response(
        content=buf.getvalue(),
        media_type="text/csv",
        headers={"Content-Disposition": 'attachment; filename="dineos_sales_report.csv"'},
    )
