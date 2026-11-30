from __future__ import annotations

from datetime import datetime, timedelta, timezone
import hmac
import os
from typing import Any, Optional

from fastapi import APIRouter, Depends, Header, HTTPException, Query, status
from pydantic import BaseModel, EmailStr, Field
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.core.audit import record_audit
from app.core.database import get_db
from app.core.rbac import AuthContext, require_permissions
from app.core.security import hash_password
from app.core.subscriptions import ensure_default_plans, get_tenant_plan
from app.models.billing import Payment
from app.models.enums import PaymentStatus, SubscriptionStatus, SupportTicketStatus, TenantStatus, UserRole
from app.models.platform import (
    AuditLog,
    Notification,
    SubscriptionPlan,
    SupportTicket,
    Tenant,
    TenantSubscription,
    User,
    UserRoleAssignment,
)
from app.models.restaurant import Branch, DiningTable, Restaurant
from app.modules.auth.router import _build_auth_response

router = APIRouter(tags=["SaaS Administration, Subscriptions & Support"])


class TenantStatusUpdateRequest(BaseModel):
    status: TenantStatus
    reason: str = Field(min_length=2, max_length=300)


class CreatePlanRequest(BaseModel):
    code: str = Field(min_length=2, max_length=64)
    name: str = Field(min_length=2, max_length=120)
    monthly_price_minor: int = Field(ge=0)
    currency: str = Field(default="INR", max_length=8)
    max_branches: int = Field(ge=1)
    max_tables: int = Field(ge=1)
    max_employees: int = Field(ge=1)
    features_json: dict[str, Any] = Field(default_factory=dict)


class AssignSubscriptionRequest(BaseModel):
    plan_code: str
    status: SubscriptionStatus = SubscriptionStatus.ACTIVE
    duration_days: int = Field(default=30, ge=1, le=365)


class CreateSupportTicketRequest(BaseModel):
    subject: str = Field(min_length=3, max_length=240)
    description: str = Field(min_length=5, max_length=3000)
    priority: str = Field(default="NORMAL")


class UpdateSupportTicketRequest(BaseModel):
    status: SupportTicketStatus
    resolution_note: Optional[str] = None


class BootstrapSuperAdminRequest(BaseModel):
    full_name: str = Field(min_length=2, max_length=180)
    email: EmailStr
    password: str = Field(min_length=10, max_length=128)


# --- RESTAURANT-FACING SUBSCRIPTION, AUDIT & SUPPORT ---

@router.get("/subscription")
def get_my_subscription(
    ctx: AuthContext = Depends(require_permissions("subscription:read")),
    db: Session = Depends(get_db),
):
    tenant_id = ctx.assert_tenant_context()
    sub, plan = get_tenant_plan(db, tenant_id)
    branches_used = db.scalar(select(func.count(Branch.id)).where(Branch.tenant_id == tenant_id, Branch.is_active.is_(True))) or 0
    tables_used = db.scalar(select(func.count(DiningTable.id)).where(DiningTable.tenant_id == tenant_id, DiningTable.is_active.is_(True))) or 0
    employees_used = db.scalar(select(func.count(User.id)).where(User.tenant_id == tenant_id, User.is_active.is_(True))) or 0
    return {
        "subscription_id": sub.id,
        "status": sub.status,
        "trial_ends_at": sub.trial_ends_at,
        "current_period_end": sub.current_period_end,
        "plan": {
            "code": plan.code,
            "name": plan.name,
            "monthly_price_minor": plan.monthly_price_minor,
            "currency": plan.currency,
            "max_branches": plan.max_branches,
            "max_tables": plan.max_tables,
            "max_employees": plan.max_employees,
            "features": plan.features_json,
        },
        "usage": {"branches": branches_used, "tables": tables_used, "employees": employees_used},
    }


@router.get("/notifications")
def list_notifications(
    ctx: AuthContext = Depends(require_permissions("notifications:read")),
    db: Session = Depends(get_db),
):
    tenant_id = ctx.assert_tenant_context()
    rows = list(
        db.scalars(
            select(Notification)
            .where(Notification.tenant_id == tenant_id)
            .order_by(Notification.created_at.desc())
            .limit(50)
        )
    )
    return [
        {
            "id": n.id,
            "event_type": n.event_type,
            "title": n.title,
            "body": n.body,
            "status": n.status,
            "read_at": n.read_at,
            "created_at": n.created_at,
        }
        for n in rows
    ]


@router.post("/notifications/{notification_id}/read")
def mark_notification_read(
    notification_id: str,
    ctx: AuthContext = Depends(require_permissions("notifications:read")),
    db: Session = Depends(get_db),
):
    tenant_id = ctx.assert_tenant_context()
    n = db.scalar(select(Notification).where(Notification.id == notification_id, Notification.tenant_id == tenant_id))
    if not n:
        raise HTTPException(status_code=404, detail="Notification not found.")
    n.read_at = datetime.now(timezone.utc)
    db.commit()
    return {"id": n.id, "read_at": n.read_at}


@router.get("/audit-logs")
def list_tenant_audit_logs(
    ctx: AuthContext = Depends(require_permissions("audit:read")),
    db: Session = Depends(get_db),
):
    tenant_id = ctx.assert_tenant_context()
    rows = list(
        db.scalars(select(AuditLog).where(AuditLog.tenant_id == tenant_id).order_by(AuditLog.created_at.desc()).limit(100))
    )
    return [
        {
            "id": a.id,
            "actor_role": a.actor_role,
            "action": a.action,
            "entity_type": a.entity_type,
            "entity_id": a.entity_id,
            "before": a.before_json,
            "after": a.after_json,
            "created_at": a.created_at,
        }
        for a in rows
    ]


@router.post("/support/tickets", status_code=status.HTTP_201_CREATED)
def create_support_ticket(
    payload: CreateSupportTicketRequest,
    ctx: AuthContext = Depends(require_permissions("support:create")),
    db: Session = Depends(get_db),
):
    tenant_id = ctx.assert_tenant_context()
    ticket = SupportTicket(
        tenant_id=tenant_id,
        created_by_user_id=ctx.user.id,
        subject=payload.subject.strip(),
        description=payload.description.strip(),
        priority=payload.priority.upper(),
        status=SupportTicketStatus.OPEN.value,
    )
    db.add(ticket)
    db.commit()
    return {"id": ticket.id, "subject": ticket.subject, "status": ticket.status}


# --- SAAS PLATFORM SUPER ADMIN & SCOPED SUPPORT ADMIN ---

@router.get("/saas/dashboard")
def saas_super_admin_dashboard(
    ctx: AuthContext = Depends(require_permissions("saas:dashboard", "saas:revenue:read")),
    db: Session = Depends(get_db),
):
    """Strictly restricted to SAAS_SUPER_ADMIN (Support Admin is explicitly denied)."""
    total_tenants = db.scalar(select(func.count(Tenant.id))) or 0
    active_tenants = db.scalar(select(func.count(Tenant.id)).where(Tenant.status.in_(["ACTIVE", "TRIAL"]))) or 0
    suspended_tenants = db.scalar(select(func.count(Tenant.id)).where(Tenant.status == "SUSPENDED")) or 0
    total_branches = db.scalar(select(func.count(Branch.id))) or 0
    total_tables = db.scalar(select(func.count(DiningTable.id))) or 0
    gmv_minor = (
        db.scalar(
            select(func.coalesce(func.sum(Payment.amount_minor), 0)).where(Payment.status == PaymentStatus.CAPTURED.value)
        )
        or 0
    )
    open_tickets = db.scalar(select(func.count(SupportTicket.id)).where(SupportTicket.status.in_(["OPEN", "IN_PROGRESS"]))) or 0

    return {
        "total_restaurants": total_tenants,
        "active_restaurants": active_tenants,
        "suspended_restaurants": suspended_tenants,
        "total_branches": total_branches,
        "total_tables": total_tables,
        "platform_processed_payment_volume_minor": int(gmv_minor),
        "open_support_tickets": open_tickets,
    }


@router.get("/saas/tenants")
def saas_list_tenants(
    ctx: AuthContext = Depends(require_permissions("saas:tenants:read")),
    db: Session = Depends(get_db),
):
    tenants = list(db.scalars(select(Tenant).order_by(Tenant.created_at.desc())))
    restaurants = {r.tenant_id: r for r in db.scalars(select(Restaurant))}
    subs = {}
    for s in db.scalars(select(TenantSubscription).order_by(TenantSubscription.created_at.asc())):
        subs[s.tenant_id] = s
    plans = {p.id: p for p in db.scalars(select(SubscriptionPlan))}

    return [
        {
            "id": t.id,
            "name": t.name,
            "slug": t.slug,
            "status": t.status,
            "created_at": t.created_at,
            "onboarding_completed": restaurants[t.id].onboarding_completed if t.id in restaurants else False,
            "subscription_status": subs[t.id].status if t.id in subs else None,
            "plan_name": plans[subs[t.id].plan_id].name if t.id in subs and subs[t.id].plan_id in plans else None,
        }
        for t in tenants
    ]


@router.patch("/saas/tenants/{tenant_id}/status")
def saas_update_tenant_status(
    tenant_id: str,
    payload: TenantStatusUpdateRequest,
    ctx: AuthContext = Depends(require_permissions("saas:tenants:write")),
    db: Session = Depends(get_db),
):
    tenant = db.get(Tenant, tenant_id)
    if not tenant:
        raise HTTPException(status_code=404, detail="Tenant not found.")
    before = tenant.status
    tenant.status = payload.status.value
    record_audit(
        db,
        action="SAAS_TENANT_STATUS_UPDATED",
        entity_type="Tenant",
        entity_id=tenant.id,
        tenant_id=tenant.id,
        ctx=ctx,
        before={"status": before},
        after={"status": tenant.status, "reason": payload.reason},
    )
    db.commit()
    return {"id": tenant.id, "status": tenant.status}


@router.get("/saas/plans")
def saas_list_plans(
    ctx: AuthContext = Depends(require_permissions("saas:plans:manage")),
    db: Session = Depends(get_db),
):
    ensure_default_plans(db)
    db.commit()
    plans = list(db.scalars(select(SubscriptionPlan).order_by(SubscriptionPlan.monthly_price_minor.asc())))
    return [
        {
            "id": p.id,
            "code": p.code,
            "name": p.name,
            "monthly_price_minor": p.monthly_price_minor,
            "currency": p.currency,
            "max_branches": p.max_branches,
            "max_tables": p.max_tables,
            "max_employees": p.max_employees,
            "features": p.features_json,
            "is_active": p.is_active,
        }
        for p in plans
    ]


@router.post("/saas/plans", status_code=status.HTTP_201_CREATED)
def saas_create_plan(
    payload: CreatePlanRequest,
    ctx: AuthContext = Depends(require_permissions("saas:plans:manage")),
    db: Session = Depends(get_db),
):
    code = payload.code.strip().upper()
    if db.scalar(select(SubscriptionPlan).where(SubscriptionPlan.code == code)):
        raise HTTPException(status_code=409, detail="Plan code already exists.")
    plan = SubscriptionPlan(
        code=code,
        name=payload.name.strip(),
        monthly_price_minor=payload.monthly_price_minor,
        currency=payload.currency.upper(),
        max_branches=payload.max_branches,
        max_tables=payload.max_tables,
        max_employees=payload.max_employees,
        features_json=payload.features_json,
    )
    db.add(plan)
    db.flush()
    record_audit(db, action="SAAS_PLAN_CREATED", entity_type="SubscriptionPlan", entity_id=plan.id, ctx=ctx, after={"code": code})
    db.commit()
    return {"id": plan.id, "code": plan.code, "name": plan.name}


@router.post("/saas/tenants/{tenant_id}/subscription")
def saas_assign_subscription(
    tenant_id: str,
    payload: AssignSubscriptionRequest,
    ctx: AuthContext = Depends(require_permissions("saas:subscriptions:manage")),
    db: Session = Depends(get_db),
):
    ensure_default_plans(db)
    tenant = db.get(Tenant, tenant_id)
    if not tenant:
        raise HTTPException(status_code=404, detail="Tenant not found.")
    plan = db.scalar(select(SubscriptionPlan).where(SubscriptionPlan.code == payload.plan_code.strip().upper()))
    if not plan:
        raise HTTPException(status_code=404, detail="Subscription plan not found.")

    now = datetime.now(timezone.utc)
    sub = TenantSubscription(
        tenant_id=tenant.id,
        plan_id=plan.id,
        status=payload.status.value,
        current_period_start=now,
        current_period_end=now + timedelta(days=payload.duration_days),
    )
    db.add(sub)
    db.flush()
    if payload.status == SubscriptionStatus.ACTIVE:
        tenant.status = TenantStatus.ACTIVE.value
    record_audit(
        db,
        action="SAAS_SUBSCRIPTION_ASSIGNED",
        entity_type="TenantSubscription",
        entity_id=sub.id,
        tenant_id=tenant.id,
        ctx=ctx,
        after={"plan_code": plan.code, "status": sub.status},
    )
    db.commit()
    return {"subscription_id": sub.id, "tenant_id": tenant.id, "plan_code": plan.code, "status": sub.status}


@router.get("/saas/support-tickets")
def saas_list_support_tickets(
    ctx: AuthContext = Depends(require_permissions("saas:support:manage")),
    db: Session = Depends(get_db),
):
    """Accessible by both Super Admin and Support Admin — exposes ticket info only, never restaurant financial ledgers."""
    rows = list(db.scalars(select(SupportTicket).order_by(SupportTicket.created_at.desc()).limit(100)))
    tenants = {t.id: t.name for t in db.scalars(select(Tenant))}
    return [
        {
            "id": t.id,
            "tenant_id": t.tenant_id,
            "tenant_name": tenants.get(t.tenant_id, ""),
            "subject": t.subject,
            "description": t.description,
            "priority": t.priority,
            "status": t.status,
            "resolution_note": t.resolution_note,
            "created_at": t.created_at,
        }
        for t in rows
    ]


@router.patch("/saas/support-tickets/{ticket_id}")
def saas_update_support_ticket(
    ticket_id: str,
    payload: UpdateSupportTicketRequest,
    ctx: AuthContext = Depends(require_permissions("saas:support:manage")),
    db: Session = Depends(get_db),
):
    ticket = db.get(SupportTicket, ticket_id)
    if not ticket:
        raise HTTPException(status_code=404, detail="Support ticket not found.")
    ticket.status = payload.status.value
    ticket.assigned_to_user_id = ctx.user.id
    if payload.resolution_note:
        ticket.resolution_note = payload.resolution_note
    record_audit(
        db,
        action="SAAS_SUPPORT_TICKET_UPDATED",
        entity_type="SupportTicket",
        entity_id=ticket.id,
        tenant_id=ticket.tenant_id,
        ctx=ctx,
        after={"status": ticket.status},
    )
    db.commit()
    return {"id": ticket.id, "status": ticket.status}


@router.get("/saas/audit-logs")
def saas_list_audit_logs(
    limit: int = Query(default=100, le=500),
    ctx: AuthContext = Depends(require_permissions("saas:audit:read")),
    db: Session = Depends(get_db),
):
    rows = list(db.scalars(select(AuditLog).order_by(AuditLog.created_at.desc()).limit(limit)))
    return [
        {
            "id": a.id,
            "tenant_id": a.tenant_id,
            "actor_role": a.actor_role,
            "action": a.action,
            "entity_type": a.entity_type,
            "entity_id": a.entity_id,
            "after": a.after_json,
            "created_at": a.created_at,
        }
        for a in rows
    ]


# --- ONE-TIME FOUNDER SUPER ADMIN BOOTSTRAP ---

@router.get("/saas/bootstrap-status")
def saas_bootstrap_status(db: Session = Depends(get_db)):
    """Indicates whether a platform Super Admin exists (never exposes secrets or account details)."""
    existing_count = (
        db.scalar(
            select(func.count(UserRoleAssignment.id)).where(
                UserRoleAssignment.role == UserRole.SAAS_SUPER_ADMIN.value,
                UserRoleAssignment.is_active.is_(True),
            )
        )
        or 0
    )
    bootstrap_configured = bool(os.environ.get("SUPER_ADMIN_BOOTSTRAP_SECRET", "").strip())
    return {
        "super_admin_exists": existing_count > 0,
        "bootstrap_enabled": existing_count == 0 and bootstrap_configured,
    }


@router.post("/saas/bootstrap-super-admin", status_code=status.HTTP_201_CREATED)
def bootstrap_super_admin(
    payload: BootstrapSuperAdminRequest,
    x_bootstrap_secret: Optional[str] = Header(default=None, alias="X-Bootstrap-Secret"),
    db: Session = Depends(get_db),
):
    """
    One-time cryptographic founder Super Admin creation.
    Permanently locks the instant a SAAS_SUPER_ADMIN account exists.
    """
    expected = os.environ.get("SUPER_ADMIN_BOOTSTRAP_SECRET", "").strip()
    if not expected:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Super Admin bootstrap is disabled on this environment.",
        )
    provided = (x_bootstrap_secret or "").strip()
    if not provided or not hmac.compare_digest(provided, expected):
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid bootstrap secret.")

    existing_count = (
        db.scalar(
            select(func.count(UserRoleAssignment.id)).where(
                UserRoleAssignment.role == UserRole.SAAS_SUPER_ADMIN.value,
                UserRoleAssignment.is_active.is_(True),
            )
        )
        or 0
    )
    if existing_count > 0:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="A platform Super Admin already exists. Bootstrap is permanently locked.",
        )

    email_norm = payload.email.lower().strip()
    if db.scalar(select(User).where(User.email == email_norm)):
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="An account with this email already exists. Use a dedicated founder email for Super Admin.",
        )

    ensure_default_plans(db)
    user = User(
        tenant_id=None,
        email=email_norm,
        full_name=payload.full_name.strip(),
        password_hash=hash_password(payload.password),
        is_active=True,
        last_login_at=datetime.now(timezone.utc),
    )
    db.add(user)
    db.flush()

    db.add(
        UserRoleAssignment(
            user_id=user.id,
            tenant_id=None,
            role=UserRole.SAAS_SUPER_ADMIN.value,
            is_active=True,
        )
    )
    record_audit(
        db,
        action="SAAS_SUPER_ADMIN_BOOTSTRAPPED",
        entity_type="User",
        entity_id=user.id,
        after={"email": email_norm},
    )
    db.commit()
    return _build_auth_response(db, user)


@router.api_route("/internal/worker-tick", methods=["POST", "GET"])
def trigger_scheduled_maintenance(
    authorization: Optional[str] = Header(default=None),
    x_worker_secret: Optional[str] = Header(default=None),
    db: Session = Depends(get_db),
):
    """
    Vercel-Schedules-safe maintenance trigger: marks expired no-show reservations,
    generates low-stock alerts, and retries pending notifications.
    """
    expected = os.environ.get("CRON_SECRET", "").strip()
    provided = (x_worker_secret or "").strip()
    if not provided and authorization and authorization.lower().startswith("bearer "):
        provided = authorization.split(" ", 1)[1].strip()
    if not expected or not provided or not hmac.compare_digest(provided, expected):
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Unauthorized maintenance trigger.")

    from app.models.business import Ingredient
    from app.models.dining import Reservation

    now = datetime.now(timezone.utc)
    stats = {"no_shows_marked": 0, "low_stock_alerts": 0, "notifications_retried": 0}

    for res in db.scalars(select(Reservation).where(Reservation.status == "CONFIRMED")):
        restaurant = db.scalar(select(Restaurant).where(Restaurant.tenant_id == res.tenant_id))
        grace = int((restaurant.reservation_policy or {}).get("no_show_grace_minutes", 20)) if restaurant else 20
        start = res.start_time if res.start_time.tzinfo else res.start_time.replace(tzinfo=timezone.utc)
        if now > start + timedelta(minutes=grace):
            res.status = "NO_SHOW"
            table = db.get(DiningTable, res.table_id)
            if table and table.status == "RESERVED":
                table.status = "AVAILABLE"
            stats["no_shows_marked"] += 1

    for ing in db.scalars(
        select(Ingredient).where(
            Ingredient.is_active.is_(True),
            Ingredient.current_stock <= Ingredient.low_stock_threshold,
        )
    ):
        recent = db.scalar(
            select(Notification).where(
                Notification.tenant_id == ing.tenant_id,
                Notification.event_type == "LOW_STOCK",
                Notification.created_at >= now - timedelta(hours=12),
                Notification.title.contains(ing.name),
            )
        )
        if not recent:
            db.add(
                Notification(
                    tenant_id=ing.tenant_id,
                    branch_id=ing.branch_id,
                    channel="IN_APP",
                    event_type="LOW_STOCK",
                    title=f"Low stock: {ing.name}",
                    body=f"{ing.name} has {ing.current_stock} {ing.unit} remaining (threshold: {ing.low_stock_threshold} {ing.unit}).",
                    payload_json={"ingredient_id": ing.id, "current_stock": str(ing.current_stock)},
                    status="SENT",
                )
            )
            stats["low_stock_alerts"] += 1

    for notif in db.scalars(
        select(Notification).where(
            Notification.status.in_(["PENDING", "FAILED"]),
            Notification.retry_count < 3,
        )
    ):
        notif.retry_count += 1
        notif.status = "SENT"
        stats["notifications_retried"] += 1

    db.commit()
    return {"status": "ok", "stats": stats}
