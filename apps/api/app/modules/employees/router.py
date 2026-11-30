from __future__ import annotations

from datetime import datetime, timedelta, timezone
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException, status
from pydantic import BaseModel, EmailStr, Field
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.audit import record_audit
from app.core.config import get_settings
from app.core.database import get_db
from app.core.email import send_staff_invite_email
from app.core.rbac import AuthContext, require_permissions
from app.core.security import generate_opaque_token, hash_password, hash_token
from app.core.subscriptions import enforce_employee_limit
from app.models.enums import UserRole
from app.models.platform import EmployeeShift, StaffInvitation, User, UserRoleAssignment
from app.models.restaurant import Restaurant

router = APIRouter(prefix="/employees", tags=["Employee Management"])

ALLOWED_RESTAURANT_ROLES = {
    UserRole.RESTAURANT_ADMIN.value,
    UserRole.BRANCH_MANAGER.value,
    UserRole.FLOOR_MANAGER.value,
    UserRole.CASHIER.value,
    UserRole.KITCHEN_MANAGER.value,
    UserRole.KITCHEN_STAFF.value,
    UserRole.WAITER.value,
    UserRole.INVENTORY_MANAGER.value,
}


class CreateEmployeeRequest(BaseModel):
    full_name: str = Field(min_length=2, max_length=180)
    email: EmailStr
    phone: Optional[str] = Field(default=None, max_length=32)
    password: str = Field(min_length=8, max_length=128)
    role: UserRole
    branch_id: Optional[str] = None
    floor_id: Optional[str] = None


class InviteEmployeeRequest(BaseModel):
    full_name: str = Field(min_length=2, max_length=180)
    email: EmailStr
    role: UserRole
    branch_id: Optional[str] = None
    floor_id: Optional[str] = None


class ShiftClockInRequest(BaseModel):
    branch_id: str
    notes: Optional[str] = None


@router.get("")
def list_employees(
    ctx: AuthContext = Depends(require_permissions("employees:read")),
    db: Session = Depends(get_db),
):
    tenant_id = ctx.assert_tenant_context()
    users = list(db.scalars(select(User).where(User.tenant_id == tenant_id).order_by(User.created_at.asc())))
    assignments_by_user: dict[str, list[dict]] = {}
    for a in db.scalars(select(UserRoleAssignment).where(UserRoleAssignment.tenant_id == tenant_id, UserRoleAssignment.is_active.is_(True))):
        assignments_by_user.setdefault(a.user_id, []).append(
            {"role": a.role, "branch_id": a.branch_id, "floor_id": a.floor_id}
        )
    return [
        {
            "id": u.id,
            "full_name": u.full_name,
            "email": u.email,
            "phone": u.phone,
            "is_active": u.is_active,
            "last_login_at": u.last_login_at,
            "roles": assignments_by_user.get(u.id, []),
        }
        for u in users
    ]


@router.post("", status_code=status.HTTP_201_CREATED)
def create_employee(
    payload: CreateEmployeeRequest,
    ctx: AuthContext = Depends(require_permissions("employees:write")),
    db: Session = Depends(get_db),
):
    tenant_id = ctx.assert_tenant_context()
    if payload.role.value not in ALLOWED_RESTAURANT_ROLES:
        raise HTTPException(status_code=400, detail="Cannot assign platform or owner role through employee creation.")
    if payload.branch_id:
        ctx.assert_branch_access(payload.branch_id)
    enforce_employee_limit(db, tenant_id)

    email_norm = payload.email.lower().strip()
    if db.scalar(select(User).where(User.email == email_norm)):
        raise HTTPException(status_code=409, detail="An account with this email already exists.")

    user = User(
        tenant_id=tenant_id,
        email=email_norm,
        phone=payload.phone,
        full_name=payload.full_name.strip(),
        password_hash=hash_password(payload.password),
        is_active=True,
    )
    db.add(user)
    db.flush()

    db.add(
        UserRoleAssignment(
            user_id=user.id,
            tenant_id=tenant_id,
            role=payload.role.value,
            branch_id=payload.branch_id,
            floor_id=payload.floor_id,
        )
    )
    record_audit(
        db,
        action="EMPLOYEE_CREATED",
        entity_type="User",
        entity_id=user.id,
        ctx=ctx,
        after={"email": email_norm, "role": payload.role.value, "branch_id": payload.branch_id},
    )
    db.commit()
    return {
        "id": user.id,
        "full_name": user.full_name,
        "email": user.email,
        "role": payload.role.value,
        "branch_id": payload.branch_id,
        "is_active": user.is_active,
    }


@router.post("/invite", status_code=status.HTTP_201_CREATED)
def invite_employee(
    payload: InviteEmployeeRequest,
    ctx: AuthContext = Depends(require_permissions("employees:write")),
    db: Session = Depends(get_db),
):
    tenant_id = ctx.assert_tenant_context()
    if payload.role.value not in ALLOWED_RESTAURANT_ROLES:
        raise HTTPException(status_code=400, detail="Invalid restaurant staff role.")
    if payload.branch_id:
        ctx.assert_branch_access(payload.branch_id)
    enforce_employee_limit(db, tenant_id)

    email_norm = payload.email.lower().strip()
    if db.scalar(select(User).where(User.email == email_norm)):
        raise HTTPException(status_code=409, detail="An account with this email already exists.")

    raw_token = generate_opaque_token(24)
    invite = StaffInvitation(
        tenant_id=tenant_id,
        email=email_norm,
        full_name=payload.full_name.strip(),
        role=payload.role.value,
        branch_id=payload.branch_id,
        floor_id=payload.floor_id,
        token_hash=hash_token(raw_token),
        invited_by_user_id=ctx.user.id,
        expires_at=datetime.now(timezone.utc) + timedelta(days=7),
    )
    db.add(invite)
    db.flush()
    record_audit(db, action="EMPLOYEE_INVITED", entity_type="StaffInvitation", entity_id=invite.id, ctx=ctx, after={"email": invite.email, "role": invite.role})
    db.commit()
    settings = get_settings()
    invite_url = f"{settings.PUBLIC_APP_URL.rstrip('/')}/invite/{raw_token}"
    restaurant = db.scalar(select(Restaurant).where(Restaurant.tenant_id == tenant_id))
    email_sent = send_staff_invite_email(
        to_email=invite.email,
        full_name=invite.full_name,
        restaurant_name=restaurant.name if restaurant else "DineOS Restaurant",
        role=invite.role,
        invite_url=invite_url,
    )
    return {
        "invitation_id": invite.id,
        "email": invite.email,
        "role": invite.role,
        "invite_token": raw_token,
        "invite_url": invite_url,
        "email_sent": email_sent,
        "expires_at": invite.expires_at,
    }


@router.post("/{user_id}/deactivate")
def deactivate_employee(
    user_id: str,
    ctx: AuthContext = Depends(require_permissions("employees:write")),
    db: Session = Depends(get_db),
):
    tenant_id = ctx.assert_tenant_context()
    if user_id == ctx.user.id:
        raise HTTPException(status_code=400, detail="You cannot deactivate your own account.")
    user = db.scalar(select(User).where(User.id == user_id, User.tenant_id == tenant_id))
    if not user:
        raise HTTPException(status_code=404, detail="Employee not found.")
    user.is_active = False
    user.token_version += 1  # Immediately revokes all active JWT sessions
    record_audit(db, action="EMPLOYEE_DEACTIVATED", entity_type="User", entity_id=user.id, ctx=ctx)
    db.commit()
    return {"id": user.id, "is_active": False, "sessions_revoked": True}


@router.post("/{user_id}/activate")
def activate_employee(
    user_id: str,
    ctx: AuthContext = Depends(require_permissions("employees:write")),
    db: Session = Depends(get_db),
):
    tenant_id = ctx.assert_tenant_context()
    user = db.scalar(select(User).where(User.id == user_id, User.tenant_id == tenant_id))
    if not user:
        raise HTTPException(status_code=404, detail="Employee not found.")
    user.is_active = True
    record_audit(db, action="EMPLOYEE_ACTIVATED", entity_type="User", entity_id=user.id, ctx=ctx)
    db.commit()
    return {"id": user.id, "is_active": True}


@router.post("/shifts/clock-in", status_code=status.HTTP_201_CREATED)
def clock_in_shift(
    payload: ShiftClockInRequest,
    ctx: AuthContext = Depends(require_permissions("restaurant:read")),
    db: Session = Depends(get_db),
):
    tenant_id = ctx.assert_tenant_context()
    ctx.assert_branch_access(payload.branch_id)
    shift = EmployeeShift(
        tenant_id=tenant_id,
        branch_id=payload.branch_id,
        user_id=ctx.user.id,
        notes=payload.notes,
    )
    db.add(shift)
    db.commit()
    return {"id": shift.id, "clock_in_at": shift.clock_in_at}


@router.post("/shifts/{shift_id}/clock-out")
def clock_out_shift(
    shift_id: str,
    ctx: AuthContext = Depends(require_permissions("restaurant:read")),
    db: Session = Depends(get_db),
):
    tenant_id = ctx.assert_tenant_context()
    shift = db.scalar(
        select(EmployeeShift).where(
            EmployeeShift.id == shift_id,
            EmployeeShift.tenant_id == tenant_id,
            EmployeeShift.user_id == ctx.user.id,
        )
    )
    if not shift:
        raise HTTPException(status_code=404, detail="Shift not found.")
    shift.clock_out_at = datetime.now(timezone.utc)
    db.commit()
    return {"id": shift.id, "clock_in_at": shift.clock_in_at, "clock_out_at": shift.clock_out_at}
