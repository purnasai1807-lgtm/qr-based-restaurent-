from __future__ import annotations

from datetime import datetime, timedelta, timezone
from typing import Optional

from fastapi import HTTPException, status
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.models.platform import SubscriptionPlan, TenantSubscription, User
from app.models.restaurant import Branch, DiningTable

DEFAULT_PLANS = [
    {
        "code": "TRIAL_STARTER",
        "name": "Starter Trial",
        "monthly_price_minor": 0,
        "max_branches": 3,
        "max_tables": 100,
        "max_employees": 30,
        "features_json": {
            "reservations": True,
            "inventory": True,
            "analytics": True,
            "loyalty": True,
            "omnichannel": True,
        },
    },
    {
        "code": "GROWTH",
        "name": "Growth",
        "monthly_price_minor": 299900,  # ₹2,999.00/month
        "max_branches": 10,
        "max_tables": 500,
        "max_employees": 150,
        "features_json": {
            "reservations": True,
            "inventory": True,
            "analytics": True,
            "loyalty": True,
            "omnichannel": True,
        },
    },
    {
        "code": "ENTERPRISE",
        "name": "Enterprise",
        "monthly_price_minor": 999900,  # ₹9,999.00/month
        "max_branches": 100,
        "max_tables": 5000,
        "max_employees": 2000,
        "features_json": {
            "reservations": True,
            "inventory": True,
            "analytics": True,
            "loyalty": True,
            "omnichannel": True,
            "priority_support": True,
        },
    },
]


def ensure_default_plans(db: Session) -> SubscriptionPlan:
    starter: Optional[SubscriptionPlan] = None
    for spec in DEFAULT_PLANS:
        plan = db.scalar(select(SubscriptionPlan).where(SubscriptionPlan.code == spec["code"]))
        if not plan:
            plan = SubscriptionPlan(**spec)
            db.add(plan)
            db.flush()
        if spec["code"] == "TRIAL_STARTER":
            starter = plan
    assert starter is not None
    return starter


def assign_trial_subscription(db: Session, tenant_id: str) -> TenantSubscription:
    starter = ensure_default_plans(db)
    now = datetime.now(timezone.utc)
    sub = TenantSubscription(
        tenant_id=tenant_id,
        plan_id=starter.id,
        status="TRIAL",
        trial_ends_at=now + timedelta(days=30),
        current_period_start=now,
        current_period_end=now + timedelta(days=30),
        auto_renew=False,
    )
    db.add(sub)
    db.flush()
    return sub


def get_tenant_plan(db: Session, tenant_id: str) -> tuple[TenantSubscription, SubscriptionPlan]:
    sub = db.scalar(
        select(TenantSubscription)
        .where(TenantSubscription.tenant_id == tenant_id)
        .order_by(TenantSubscription.created_at.desc())
    )
    if not sub:
        sub = assign_trial_subscription(db, tenant_id)
    plan = db.get(SubscriptionPlan, sub.plan_id)
    if not plan:
        raise HTTPException(status_code=status.HTTP_500_INTERNAL_SERVER_ERROR, detail="Subscription plan missing.")
    if sub.status in ("CANCELLED", "PAST_DUE"):
        raise HTTPException(
            status_code=status.HTTP_402_PAYMENT_REQUIRED,
            detail=f"Subscription is {sub.status}. Please update your plan to continue.",
        )
    return sub, plan


def enforce_branch_limit(db: Session, tenant_id: str) -> None:
    _, plan = get_tenant_plan(db, tenant_id)
    current = db.scalar(
        select(func.count(Branch.id)).where(Branch.tenant_id == tenant_id, Branch.is_active.is_(True))
    ) or 0
    if current >= plan.max_branches:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail=f"Your plan ({plan.name}) allows up to {plan.max_branches} active branches. Upgrade to add more.",
        )


def enforce_table_limit(db: Session, tenant_id: str, adding: int = 1) -> None:
    _, plan = get_tenant_plan(db, tenant_id)
    current = db.scalar(
        select(func.count(DiningTable.id)).where(DiningTable.tenant_id == tenant_id, DiningTable.is_active.is_(True))
    ) or 0
    if current + adding > plan.max_tables:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail=f"Your plan ({plan.name}) allows up to {plan.max_tables} active tables (currently {current}).",
        )


def enforce_employee_limit(db: Session, tenant_id: str) -> None:
    _, plan = get_tenant_plan(db, tenant_id)
    current = db.scalar(
        select(func.count(User.id)).where(User.tenant_id == tenant_id, User.is_active.is_(True))
    ) or 0
    if current >= plan.max_employees:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail=f"Your plan ({plan.name}) allows up to {plan.max_employees} active employees.",
        )
