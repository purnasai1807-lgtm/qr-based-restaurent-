from __future__ import annotations

import json
import secrets
from datetime import datetime, timezone
from typing import Any, Optional

from fastapi import APIRouter, Depends, Header, HTTPException, Request, status
from pydantic import BaseModel, Field
from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.core.audit import record_audit
from app.core.config import get_settings
from app.core.database import get_db, lock_query
from app.core.rbac import AuthContext, require_permissions, resolve_auth_context_from_token
from app.core.security import verify_razorpay_payment_signature, verify_razorpay_webhook_signature
from app.core.websocket import hub
from app.models.billing import Bill, BillSplit, CashRegisterShift, Payment, Refund
from app.models.dining import DiningSession
from app.models.enums import (
    BillStatus,
    CashShiftStatus,
    PaymentMethod,
    PaymentProvider,
    PaymentStatus,
    RefundStatus,
)
from app.models.platform import WebhookEvent

router = APIRouter(prefix="/payments", tags=["Payments & Razorpay Integration"])


class CreateRazorpayOrderRequest(BaseModel):
    bill_id: str
    bill_split_id: Optional[str] = None
    amount_minor: Optional[int] = Field(default=None, gt=0)
    method: PaymentMethod = PaymentMethod.UPI


class VerifyRazorpayPaymentRequest(BaseModel):
    payment_id: str  # internal Payment record id
    razorpay_order_id: str
    razorpay_payment_id: str
    razorpay_signature: str


class MarkPaymentFailedRequest(BaseModel):
    reason: str = Field(min_length=2, max_length=300)


class RecordOfflinePaymentRequest(BaseModel):
    bill_id: str
    bill_split_id: Optional[str] = None
    amount_minor: int = Field(gt=0)
    method: PaymentMethod = PaymentMethod.CASH
    reference: Optional[str] = Field(default=None, max_length=120)


class CreateRefundRequest(BaseModel):
    amount_minor: int = Field(gt=0)
    reason: str = Field(min_length=3, max_length=300)


def _resolve_bill_caller(
    db: Session,
    bill_id: str,
    authorization: Optional[str],
    x_session_token: Optional[str],
) -> tuple[Bill, Optional[AuthContext]]:
    """Allow either authorized restaurant staff (JWT) OR the customer owning that bill's dining session."""
    if authorization and authorization.lower().startswith("bearer "):
        ctx = resolve_auth_context_from_token(authorization.split(" ", 1)[1].strip(), db)
        tenant_id = ctx.assert_tenant_context()
        bill = db.scalar(lock_query(select(Bill).where(Bill.id == bill_id, Bill.tenant_id == tenant_id), db))
        if not bill:
            raise HTTPException(status_code=404, detail="Bill not found.")
        ctx.assert_branch_access(bill.branch_id)
        return bill, ctx

    if x_session_token:
        sess = db.scalar(select(DiningSession).where(DiningSession.session_token == x_session_token))
        if not sess:
            raise HTTPException(status_code=401, detail="Invalid dining session token.")
        bill = db.scalar(
            lock_query(
                select(Bill).where(Bill.id == bill_id, Bill.dining_session_id == sess.id, Bill.tenant_id == sess.tenant_id),
                db,
            )
        )
        if not bill:
            raise HTTPException(status_code=404, detail="Bill not found for this dining session.")
        return bill, None

    raise HTTPException(status_code=401, detail="Authentication or X-Session-Token required.")


def _apply_captured_payment_to_bill(db: Session, bill: Bill, payment: Payment) -> None:
    """
    Atomically update bill paid totals when a payment is verified & captured.
    IMPORTANT: Payment success NEVER automatically transitions table to AVAILABLE!
    """
    bill.paid_minor += payment.amount_minor
    if bill.paid_minor >= bill.total_minor:
        bill.status = BillStatus.PAID.value
        bill.closed_at = datetime.now(timezone.utc)
    else:
        bill.status = BillStatus.PARTIALLY_PAID.value
    bill.version += 1

    if payment.bill_split_id:
        split = db.get(BillSplit, payment.bill_split_id)
        if split:
            split.status = "PAID"


@router.post("/razorpay/create-order", status_code=status.HTTP_201_CREATED)
def create_razorpay_order(
    payload: CreateRazorpayOrderRequest,
    authorization: Optional[str] = Header(default=None),
    x_session_token: Optional[str] = Header(default=None),
    idempotency_key: Optional[str] = Header(default=None, alias="Idempotency-Key"),
    db: Session = Depends(get_db),
):
    settings = get_settings()
    if settings.RAZORPAY_MODE != "test":
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Live Razorpay mode requires explicit commercial production activation.",
        )

    bill, ctx = _resolve_bill_caller(db, payload.bill_id, authorization, x_session_token)
    if bill.status in (BillStatus.PAID.value, BillStatus.VOIDED.value, BillStatus.REFUNDED.value):
        raise HTTPException(status_code=409, detail=f"Bill is already {bill.status}.")

    idem = idempotency_key or f"rzp_{bill.id}_{secrets.token_hex(8)}"
    existing = db.scalar(select(Payment).where(Payment.idempotency_key == idem))
    if existing:
        return {
            "payment_id": existing.id,
            "razorpay_order_id": existing.provider_order_id,
            "razorpay_key_id": settings.RAZORPAY_KEY_ID,
            "mode": settings.RAZORPAY_MODE,
            "amount_minor": existing.amount_minor,
            "currency": existing.currency,
            "status": existing.status,
        }

    remaining = max(0, bill.total_minor - bill.paid_minor)
    amount = payload.amount_minor
    if payload.bill_split_id:
        split = db.scalar(select(BillSplit).where(BillSplit.id == payload.bill_split_id, BillSplit.bill_id == bill.id))
        if not split or split.status == "PAID":
            raise HTTPException(status_code=409, detail="Bill split is invalid or already paid.")
        amount = split.amount_minor
    elif amount is None:
        amount = remaining

    if amount <= 0 or amount > remaining:
        raise HTTPException(status_code=400, detail=f"Invalid payment amount {amount} (remaining balance: {remaining}).")

    # Deterministic test-mode order ID compatible with Razorpay Checkout & backend HMAC verification
    rzp_order_id = f"order_test_{secrets.token_hex(8)}"

    payment = Payment(
        tenant_id=bill.tenant_id,
        branch_id=bill.branch_id,
        bill_id=bill.id,
        bill_split_id=payload.bill_split_id,
        provider=PaymentProvider.RAZORPAY.value,
        method=payload.method.value,
        amount_minor=amount,
        currency=bill.currency,
        status=PaymentStatus.CREATED.value,
        provider_order_id=rzp_order_id,
        idempotency_key=idem,
        recorded_by_user_id=ctx.user.id if ctx else None,
        raw_metadata={"mode": "test", "invoice_number": bill.invoice_number},
    )
    db.add(payment)
    db.commit()
    return {
        "payment_id": payment.id,
        "razorpay_order_id": rzp_order_id,
        "razorpay_key_id": settings.RAZORPAY_KEY_ID,
        "mode": settings.RAZORPAY_MODE,
        "amount_minor": payment.amount_minor,
        "currency": payment.currency,
        "status": payment.status,
    }


@router.post("/razorpay/verify")
def verify_razorpay_payment(
    payload: VerifyRazorpayPaymentRequest,
    authorization: Optional[str] = Header(default=None),
    x_session_token: Optional[str] = Header(default=None),
    db: Session = Depends(get_db),
):
    settings = get_settings()
    payment = db.scalar(lock_query(select(Payment).where(Payment.id == payload.payment_id), db))
    if not payment:
        raise HTTPException(status_code=404, detail="Payment record not found.")

    bill, ctx = _resolve_bill_caller(db, payment.bill_id, authorization, x_session_token)

    if payment.status == PaymentStatus.CAPTURED.value:
        return {
            "payment_id": payment.id,
            "status": payment.status,
            "bill_status": bill.status,
            "paid_minor": bill.paid_minor,
            "balance_minor": max(0, bill.total_minor - bill.paid_minor),
        }

    if payment.provider_order_id != payload.razorpay_order_id:
        raise HTTPException(status_code=400, detail="Razorpay order ID mismatch.")

    # MANDATORY SERVER-SIDE CRYPTOGRAPHIC VERIFICATION — NEVER trust frontend callback alone
    if not verify_razorpay_payment_signature(
        payload.razorpay_order_id,
        payload.razorpay_payment_id,
        payload.razorpay_signature,
        settings.RAZORPAY_KEY_SECRET,
    ):
        payment.status = PaymentStatus.FAILED.value
        payment.failure_reason = "Invalid Razorpay signature"
        db.commit()
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Payment signature verification failed.")

    # Duplicate provider payment ID check
    dup = db.scalar(select(Payment).where(Payment.provider_payment_id == payload.razorpay_payment_id, Payment.id != payment.id))
    if dup:
        raise HTTPException(status_code=409, detail="Duplicate Razorpay payment ID rejected.")

    payment.provider_payment_id = payload.razorpay_payment_id
    payment.provider_signature = payload.razorpay_signature
    payment.status = PaymentStatus.CAPTURED.value
    payment.verified_at = datetime.now(timezone.utc)

    _apply_captured_payment_to_bill(db, bill, payment)
    record_audit(
        db,
        action="PAYMENT_RAZORPAY_VERIFIED",
        entity_type="Payment",
        entity_id=payment.id,
        tenant_id=bill.tenant_id,
        ctx=ctx,
        after={"amount_minor": payment.amount_minor, "bill_status": bill.status, "provider_payment_id": payment.provider_payment_id},
    )
    db.commit()

    event_data = {"bill_id": bill.id, "bill_status": bill.status, "paid_minor": bill.paid_minor, "payment_id": payment.id}
    hub.emit_branch_event(bill.tenant_id, bill.branch_id, ["pos", "waiter", "floor"], "payment.captured", event_data)
    if bill.dining_session_id:
        hub.emit_session_event(bill.dining_session_id, "payment.captured", event_data)

    return {
        "payment_id": payment.id,
        "status": payment.status,
        "bill_status": bill.status,
        "paid_minor": bill.paid_minor,
        "balance_minor": max(0, bill.total_minor - bill.paid_minor),
    }


@router.post("/razorpay/webhook")
async def razorpay_webhook(
    request: Request,
    x_razorpay_signature: Optional[str] = Header(default=None, alias="X-Razorpay-Signature"),
    x_razorpay_event_id: Optional[str] = Header(default=None, alias="X-Razorpay-Event-Id"),
    db: Session = Depends(get_db),
):
    settings = get_settings()
    raw_body = await request.body()

    if not x_razorpay_signature or not verify_razorpay_webhook_signature(
        raw_body, x_razorpay_signature, settings.RAZORPAY_WEBHOOK_SECRET
    ):
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Invalid Razorpay webhook signature.")

    try:
        body = json.loads(raw_body.decode("utf-8"))
    except Exception:
        raise HTTPException(status_code=400, detail="Malformed webhook JSON.")

    event_type = body.get("event", "unknown")
    pay_entity = body.get("payload", {}).get("payment", {}).get("entity", {})
    event_id = x_razorpay_event_id or body.get("event_id") or f"{event_type}:{pay_entity.get('id', secrets.token_hex(6))}"

    # Idempotent deduplication of duplicate webhook deliveries
    existing_evt = db.scalar(select(WebhookEvent).where(WebhookEvent.event_id == event_id))
    if existing_evt:
        return {"status": "duplicate_ignored", "event_id": event_id}

    evt = WebhookEvent(
        provider="RAZORPAY",
        event_id=event_id,
        event_type=event_type,
        payload_json=body,
        signature_verified=True,
        status="PROCESSED",
    )
    db.add(evt)
    try:
        db.flush()
    except IntegrityError:
        db.rollback()
        return {"status": "duplicate_ignored", "event_id": event_id}

    rzp_order_id = pay_entity.get("order_id")
    rzp_payment_id = pay_entity.get("id")
    if rzp_order_id:
        payment = db.scalar(lock_query(select(Payment).where(Payment.provider_order_id == rzp_order_id), db))
        if payment:
            bill = db.scalar(lock_query(select(Bill).where(Bill.id == payment.bill_id), db))
            if event_type == "payment.captured" and payment.status != PaymentStatus.CAPTURED.value:
                payment.status = PaymentStatus.CAPTURED.value
                payment.provider_payment_id = rzp_payment_id
                payment.verified_at = datetime.now(timezone.utc)
                if bill:
                    _apply_captured_payment_to_bill(db, bill, payment)
            elif event_type == "payment.failed" and payment.status != PaymentStatus.CAPTURED.value:
                payment.status = PaymentStatus.FAILED.value
                payment.failure_reason = pay_entity.get("error_description") or "Payment failed via webhook"

    db.commit()
    return {"status": "processed", "event_id": event_id, "event_type": event_type}


@router.post("/{payment_id}/mark-failed")
def mark_payment_failed(
    payment_id: str,
    payload: MarkPaymentFailedRequest,
    authorization: Optional[str] = Header(default=None),
    x_session_token: Optional[str] = Header(default=None),
    db: Session = Depends(get_db),
):
    payment = db.scalar(lock_query(select(Payment).where(Payment.id == payment_id), db))
    if not payment:
        raise HTTPException(status_code=404, detail="Payment not found.")
    _resolve_bill_caller(db, payment.bill_id, authorization, x_session_token)
    if payment.status == PaymentStatus.CAPTURED.value:
        raise HTTPException(status_code=409, detail="Cannot fail an already captured payment.")
    payment.status = PaymentStatus.FAILED.value
    payment.failure_reason = payload.reason
    db.commit()
    return {"payment_id": payment.id, "status": payment.status, "failure_reason": payment.failure_reason}


@router.post("/offline", status_code=status.HTTP_201_CREATED)
def record_offline_payment(
    payload: RecordOfflinePaymentRequest,
    idempotency_key: Optional[str] = Header(default=None, alias="Idempotency-Key"),
    ctx: AuthContext = Depends(require_permissions("payments:record")),
    db: Session = Depends(get_db),
):
    tenant_id = ctx.assert_tenant_context()
    bill = db.scalar(lock_query(select(Bill).where(Bill.id == payload.bill_id, Bill.tenant_id == tenant_id), db))
    if not bill:
        raise HTTPException(status_code=404, detail="Bill not found.")
    ctx.assert_branch_access(bill.branch_id)
    if bill.status in (BillStatus.PAID.value, BillStatus.VOIDED.value, BillStatus.REFUNDED.value):
        raise HTTPException(status_code=409, detail=f"Bill is already {bill.status}.")

    idem = idempotency_key or f"offline_{bill.id}_{secrets.token_hex(8)}"
    existing = db.scalar(select(Payment).where(Payment.idempotency_key == idem))
    if existing:
        return {
            "payment_id": existing.id,
            "status": existing.status,
            "bill_status": bill.status,
            "paid_minor": bill.paid_minor,
            "balance_minor": max(0, bill.total_minor - bill.paid_minor),
        }

    remaining = max(0, bill.total_minor - bill.paid_minor)
    if payload.amount_minor > remaining:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Amount ({payload.amount_minor}) exceeds remaining bill balance ({remaining}).",
        )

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
        bill_split_id=payload.bill_split_id,
        provider=provider,
        method=payload.method.value,
        amount_minor=payload.amount_minor,
        currency=bill.currency,
        status=PaymentStatus.CAPTURED.value,
        idempotency_key=idem,
        recorded_by_user_id=ctx.user.id,
        verified_at=datetime.now(timezone.utc),
        raw_metadata={"reference": payload.reference} if payload.reference else {},
    )
    db.add(payment)
    db.flush()
    _apply_captured_payment_to_bill(db, bill, payment)

    # Update active cashier cash drawer expected balance if CASH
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
            open_shift.expected_cash_minor += payload.amount_minor

    record_audit(
        db,
        action="PAYMENT_OFFLINE_RECORDED",
        entity_type="Payment",
        entity_id=payment.id,
        ctx=ctx,
        after={"method": payment.method, "amount_minor": payment.amount_minor, "bill_status": bill.status},
    )
    db.commit()

    event_data = {"bill_id": bill.id, "bill_status": bill.status, "paid_minor": bill.paid_minor, "payment_id": payment.id}
    hub.emit_branch_event(tenant_id, bill.branch_id, ["pos", "waiter", "floor"], "payment.captured", event_data)
    if bill.dining_session_id:
        hub.emit_session_event(bill.dining_session_id, "payment.captured", event_data)

    return {
        "payment_id": payment.id,
        "status": payment.status,
        "bill_status": bill.status,
        "paid_minor": bill.paid_minor,
        "balance_minor": max(0, bill.total_minor - bill.paid_minor),
    }


@router.post("/{payment_id}/refund", status_code=status.HTTP_201_CREATED)
def process_refund(
    payment_id: str,
    payload: CreateRefundRequest,
    ctx: AuthContext = Depends(require_permissions("payments:refund")),
    db: Session = Depends(get_db),
):
    tenant_id = ctx.assert_tenant_context()
    payment = db.scalar(lock_query(select(Payment).where(Payment.id == payment_id, Payment.tenant_id == tenant_id), db))
    if not payment:
        raise HTTPException(status_code=404, detail="Payment not found.")
    ctx.assert_branch_access(payment.branch_id)
    if payment.status not in (PaymentStatus.CAPTURED.value, PaymentStatus.PARTIALLY_REFUNDED.value):
        raise HTTPException(status_code=409, detail=f"Cannot refund payment in status {payment.status}.")

    already_refunded = (
        db.scalar(
            select(func.coalesce(func.sum(Refund.amount_minor), 0)).where(
                Refund.payment_id == payment.id,
                Refund.status == RefundStatus.PROCESSED.value,
            )
        )
        or 0
    )
    refundable = payment.amount_minor - int(already_refunded)
    if payload.amount_minor > refundable:
        raise HTTPException(status_code=400, detail=f"Refund amount exceeds refundable amount ({refundable}).")

    refund = Refund(
        tenant_id=tenant_id,
        payment_id=payment.id,
        bill_id=payment.bill_id,
        amount_minor=payload.amount_minor,
        reason=payload.reason,
        status=RefundStatus.PROCESSED.value,
        provider_refund_id=f"rfnd_test_{secrets.token_hex(6)}" if payment.provider == PaymentProvider.RAZORPAY.value else None,
        authorized_by_user_id=ctx.user.id,
    )
    db.add(refund)
    db.flush()

    total_refunded_now = int(already_refunded) + payload.amount_minor
    payment.status = (
        PaymentStatus.REFUNDED.value
        if total_refunded_now >= payment.amount_minor
        else PaymentStatus.PARTIALLY_REFUNDED.value
    )

    bill = db.scalar(lock_query(select(Bill).where(Bill.id == payment.bill_id), db))
    if bill:
        bill.paid_minor = max(0, bill.paid_minor - payload.amount_minor)
        if bill.paid_minor == 0:
            bill.status = BillStatus.REFUNDED.value
        bill.version += 1

    record_audit(
        db,
        action="PAYMENT_REFUNDED",
        entity_type="Refund",
        entity_id=refund.id,
        ctx=ctx,
        after={"payment_id": payment.id, "amount_minor": payload.amount_minor, "reason": payload.reason},
    )
    db.commit()
    return {
        "refund_id": refund.id,
        "payment_id": payment.id,
        "amount_minor": refund.amount_minor,
        "status": refund.status,
        "payment_status": payment.status,
    }
