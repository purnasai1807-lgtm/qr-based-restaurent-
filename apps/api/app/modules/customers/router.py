from __future__ import annotations

from datetime import datetime
from typing import Any, Optional

from fastapi import APIRouter, Depends, Header, HTTPException, status
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.audit import record_audit
from app.core.database import get_db
from app.core.rbac import AuthContext, require_permissions
from app.models.business import Customer, Feedback, LoyaltyTransaction, Promotion
from app.models.dining import DiningSession, Reservation
from app.models.enums import ComplaintStatus
from app.models.menu_orders import Order
from app.models.restaurant import Restaurant

router = APIRouter(tags=["Customers, Loyalty, Feedback & Promotions"])


class CustomerCreateRequest(BaseModel):
    full_name: str = Field(min_length=2, max_length=180)
    phone: Optional[str] = Field(default=None, max_length=32)
    email: Optional[str] = None
    consent_profile: bool = True
    consent_marketing: bool = False
    preferences_json: dict[str, Any] = Field(default_factory=dict)


class PublicFeedbackRequest(BaseModel):
    rating: int = Field(ge=1, le=5)
    comment: Optional[str] = Field(default=None, max_length=1000)
    is_private: bool = False
    is_complaint: bool = False


class LoyaltyAdjustRequest(BaseModel):
    points_delta: int
    reason: str = Field(min_length=2, max_length=200)


class PromotionCreateRequest(BaseModel):
    code: str = Field(min_length=2, max_length=64)
    name: str = Field(min_length=2, max_length=160)
    discount_type: str = Field(default="PERCENT_BPS", pattern="^(PERCENT_BPS|FIXED_MINOR)$")
    discount_value: int = Field(gt=0)
    min_order_minor: int = Field(default=0, ge=0)
    max_discount_minor: Optional[int] = Field(default=None, ge=0)
    starts_at: Optional[datetime] = None
    ends_at: Optional[datetime] = None


class PromotionUpdateRequest(BaseModel):
    is_active: bool


class FeedbackStatusUpdateRequest(BaseModel):
    complaint_status: ComplaintStatus


@router.get("/customers")
def list_customers(
    ctx: AuthContext = Depends(require_permissions("customers:read")),
    db: Session = Depends(get_db),
):
    tenant_id = ctx.assert_tenant_context()
    rows = list(
        db.scalars(
            select(Customer)
            .where(Customer.tenant_id == tenant_id, Customer.is_deleted.is_(False))
            .order_by(Customer.created_at.desc())
            .limit(100)
        )
    )
    return [
        {
            "id": c.id,
            "full_name": c.full_name,
            "phone": c.phone,
            "email": c.email,
            "consent_marketing": c.consent_marketing,
            "loyalty_points": c.loyalty_points,
            "preferences": c.preferences_json,
            "created_at": c.created_at,
        }
        for c in rows
    ]


@router.post("/customers", status_code=status.HTTP_201_CREATED)
def create_customer(
    payload: CustomerCreateRequest,
    ctx: AuthContext = Depends(require_permissions("customers:write")),
    db: Session = Depends(get_db),
):
    tenant_id = ctx.assert_tenant_context()
    if not payload.consent_profile:
        raise HTTPException(status_code=400, detail="Customer consent is required to store a customer profile.")
    cust = Customer(tenant_id=tenant_id, **payload.model_dump())
    db.add(cust)
    db.commit()
    return {"id": cust.id, "full_name": cust.full_name, "loyalty_points": cust.loyalty_points}


@router.get("/customers/{customer_id}/export")
def export_customer_data(
    customer_id: str,
    ctx: AuthContext = Depends(require_permissions("customers:privacy")),
    db: Session = Depends(get_db),
):
    tenant_id = ctx.assert_tenant_context()
    cust = db.scalar(select(Customer).where(Customer.id == customer_id, Customer.tenant_id == tenant_id))
    if not cust:
        raise HTTPException(status_code=404, detail="Customer not found.")
    orders = list(db.scalars(select(Order).where(Order.tenant_id == tenant_id, Order.customer_id == cust.id)))
    reservations = list(db.scalars(select(Reservation).where(Reservation.tenant_id == tenant_id, Reservation.customer_id == cust.id)))
    feedback = list(db.scalars(select(Feedback).where(Feedback.tenant_id == tenant_id, Feedback.customer_id == cust.id)))
    loyalty = list(db.scalars(select(LoyaltyTransaction).where(LoyaltyTransaction.tenant_id == tenant_id, LoyaltyTransaction.customer_id == cust.id)))

    record_audit(db, action="CUSTOMER_DATA_EXPORTED", entity_type="Customer", entity_id=cust.id, ctx=ctx)
    db.commit()
    return {
        "profile": {
            "id": cust.id,
            "full_name": cust.full_name,
            "phone": cust.phone,
            "email": cust.email,
            "consent_marketing": cust.consent_marketing,
            "loyalty_points": cust.loyalty_points,
        },
        "orders": [{"id": o.id, "order_number": o.order_number, "total_minor": o.total_minor, "placed_at": o.placed_at} for o in orders],
        "reservations": [{"id": r.id, "code": r.reservation_code, "start_time": r.start_time, "status": r.status} for r in reservations],
        "feedback": [{"id": f.id, "rating": f.rating, "comment": f.comment} for f in feedback],
        "loyalty_transactions": [{"id": l.id, "points_delta": l.points_delta, "reason": l.reason} for l in loyalty],
    }


@router.delete("/customers/{customer_id}/anonymize")
def anonymize_customer(
    customer_id: str,
    ctx: AuthContext = Depends(require_permissions("customers:privacy")),
    db: Session = Depends(get_db),
):
    tenant_id = ctx.assert_tenant_context()
    cust = db.scalar(select(Customer).where(Customer.id == customer_id, Customer.tenant_id == tenant_id))
    if not cust:
        raise HTTPException(status_code=404, detail="Customer not found.")
    cust.full_name = "Anonymized Guest"
    cust.phone = None
    cust.email = None
    cust.preferences_json = {}
    cust.consent_marketing = False
    cust.is_deleted = True
    record_audit(db, action="CUSTOMER_ANONYMIZED", entity_type="Customer", entity_id=cust.id, ctx=ctx)
    db.commit()
    return {"id": cust.id, "anonymized": True}


@router.post("/customers/{customer_id}/loyalty")
def adjust_loyalty_points(
    customer_id: str,
    payload: LoyaltyAdjustRequest,
    ctx: AuthContext = Depends(require_permissions("customers:write")),
    db: Session = Depends(get_db),
):
    tenant_id = ctx.assert_tenant_context()
    restaurant = db.scalar(select(Restaurant).where(Restaurant.tenant_id == tenant_id))
    if not restaurant or not restaurant.loyalty_enabled:
        raise HTTPException(status_code=403, detail="Loyalty module is not enabled for this restaurant.")
    cust = db.scalar(select(Customer).where(Customer.id == customer_id, Customer.tenant_id == tenant_id, Customer.is_deleted.is_(False)))
    if not cust:
        raise HTTPException(status_code=404, detail="Customer not found.")
    if cust.loyalty_points + payload.points_delta < 0:
        raise HTTPException(status_code=400, detail="Insufficient loyalty points.")
    cust.loyalty_points += payload.points_delta
    db.add(LoyaltyTransaction(tenant_id=tenant_id, customer_id=cust.id, points_delta=payload.points_delta, reason=payload.reason))
    db.commit()
    return {"customer_id": cust.id, "loyalty_points": cust.loyalty_points}


@router.post("/public/sessions/feedback", status_code=status.HTTP_201_CREATED)
def submit_public_feedback(
    payload: PublicFeedbackRequest,
    x_session_token: Optional[str] = Header(default=None),
    db: Session = Depends(get_db),
):
    """Allow diners to submit feedback both during dining and after payment/table close via their session token."""
    if not x_session_token:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="X-Session-Token header required.")
    sess = db.scalar(select(DiningSession).where(DiningSession.session_token == x_session_token))
    if not sess:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid dining session token.")
    restaurant = db.scalar(select(Restaurant).where(Restaurant.tenant_id == sess.tenant_id))
    if restaurant and not restaurant.feedback_enabled:
        raise HTTPException(status_code=403, detail="Feedback is currently disabled by this restaurant.")
    existing_fb = db.scalar(select(Feedback).where(Feedback.dining_session_id == sess.id))
    if existing_fb:
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="Feedback has already been submitted for this visit.")
    fb = Feedback(
        tenant_id=sess.tenant_id,
        branch_id=sess.branch_id,
        dining_session_id=sess.id,
        customer_id=sess.customer_id,
        rating=payload.rating,
        comment=payload.comment,
        is_private=payload.is_private,
        complaint_status=ComplaintStatus.OPEN.value if payload.is_complaint else ComplaintStatus.NONE.value,
    )
    db.add(fb)
    db.commit()
    return {"id": fb.id, "rating": fb.rating, "message": "Thank you for sharing your feedback!"}


@router.get("/feedback")
def list_feedback(
    ctx: AuthContext = Depends(require_permissions("feedback:read")),
    db: Session = Depends(get_db),
):
    tenant_id = ctx.assert_tenant_context()
    rows = list(db.scalars(select(Feedback).where(Feedback.tenant_id == tenant_id).order_by(Feedback.created_at.desc()).limit(100)))
    return [
        {
            "id": f.id,
            "branch_id": f.branch_id,
            "rating": f.rating,
            "comment": f.comment,
            "is_private": f.is_private,
            "complaint_status": f.complaint_status,
            "created_at": f.created_at,
        }
        for f in rows
    ]


@router.get("/promotions")
def list_promotions(
    ctx: AuthContext = Depends(require_permissions("promotions:manage")),
    db: Session = Depends(get_db),
):
    tenant_id = ctx.assert_tenant_context()
    rows = list(db.scalars(select(Promotion).where(Promotion.tenant_id == tenant_id).order_by(Promotion.created_at.desc())))
    return [
        {
            "id": p.id,
            "code": p.code,
            "name": p.name,
            "discount_type": p.discount_type,
            "discount_value": p.discount_value,
            "min_order_minor": p.min_order_minor,
            "max_discount_minor": p.max_discount_minor,
            "is_active": p.is_active,
        }
        for p in rows
    ]


@router.post("/promotions", status_code=status.HTTP_201_CREATED)
def create_promotion(
    payload: PromotionCreateRequest,
    ctx: AuthContext = Depends(require_permissions("promotions:manage")),
    db: Session = Depends(get_db),
):
    tenant_id = ctx.assert_tenant_context()
    code_norm = payload.code.strip().upper()
    if db.scalar(select(Promotion).where(Promotion.tenant_id == tenant_id, Promotion.code == code_norm)):
        raise HTTPException(status_code=409, detail=f"Promotion code '{code_norm}' already exists.")
    promo = Promotion(
        tenant_id=tenant_id,
        code=code_norm,
        name=payload.name.strip(),
        discount_type=payload.discount_type,
        discount_value=payload.discount_value,
        min_order_minor=payload.min_order_minor,
        max_discount_minor=payload.max_discount_minor,
        starts_at=payload.starts_at,
        ends_at=payload.ends_at,
    )
    db.add(promo)
    db.commit()
    return {"id": promo.id, "code": promo.code, "name": promo.name, "is_active": promo.is_active}


@router.patch("/promotions/{promo_id}")
def update_promotion_status(
    promo_id: str,
    payload: PromotionUpdateRequest,
    ctx: AuthContext = Depends(require_permissions("promotions:manage")),
    db: Session = Depends(get_db),
):
    tenant_id = ctx.assert_tenant_context()
    promo = db.scalar(select(Promotion).where(Promotion.id == promo_id, Promotion.tenant_id == tenant_id))
    if not promo:
        raise HTTPException(status_code=404, detail="Promotion not found.")
    promo.is_active = payload.is_active
    record_audit(db, action="PROMOTION_UPDATED", entity_type="Promotion", entity_id=promo.id, ctx=ctx, after={"is_active": promo.is_active})
    db.commit()
    return {"id": promo.id, "code": promo.code, "is_active": promo.is_active}


@router.patch("/feedback/{feedback_id}")
def update_feedback_complaint_status(
    feedback_id: str,
    payload: FeedbackStatusUpdateRequest,
    ctx: AuthContext = Depends(require_permissions("feedback:read")),
    db: Session = Depends(get_db),
):
    tenant_id = ctx.assert_tenant_context()
    fb = db.scalar(select(Feedback).where(Feedback.id == feedback_id, Feedback.tenant_id == tenant_id))
    if not fb:
        raise HTTPException(status_code=404, detail="Feedback entry not found.")
    fb.complaint_status = payload.complaint_status.value
    record_audit(db, action="FEEDBACK_COMPLAINT_UPDATED", entity_type="Feedback", entity_id=fb.id, ctx=ctx, after={"complaint_status": fb.complaint_status})
    db.commit()
    return {"id": fb.id, "complaint_status": fb.complaint_status}
