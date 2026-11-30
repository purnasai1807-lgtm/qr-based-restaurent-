from __future__ import annotations

import re
from datetime import datetime, timedelta, timezone
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException, Request, status
from pydantic import BaseModel, EmailStr, Field
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.audit import record_audit
from app.core.config import get_settings
from app.core.database import get_db
from app.core.email import send_password_reset_email
from app.core.rbac import AuthContext, get_current_context, get_permissions_for_roles
from app.core.redis_store import store
from app.core.security import (
    create_access_token,
    create_refresh_token,
    decode_token,
    generate_opaque_token,
    hash_password,
    hash_token,
    verify_password,
)
from app.core.subscriptions import assign_trial_subscription
from app.models.enums import UserRole
from app.models.platform import PasswordResetToken, StaffInvitation, Tenant, User, UserRoleAssignment
from app.models.restaurant import Restaurant

router = APIRouter(prefix="/auth", tags=["Authentication"])


def _slugify(value: str) -> str:
    base = re.sub(r"[^a-z0-9]+", "-", value.lower()).strip("-") or "restaurant"
    return base[:80]


class RegisterOwnerRequest(BaseModel):
    full_name: str = Field(min_length=2, max_length=180)
    email: EmailStr
    phone: Optional[str] = Field(default=None, max_length=32)
    password: str = Field(min_length=8, max_length=128)
    restaurant_name: str = Field(min_length=2, max_length=180)
    currency: str = Field(default="INR", max_length=8)
    timezone: str = Field(default="Asia/Kolkata", max_length=64)


class LoginRequest(BaseModel):
    email: EmailStr
    password: str = Field(min_length=1, max_length=128)


class RefreshRequest(BaseModel):
    refresh_token: str


class AcceptInviteRequest(BaseModel):
    token: str
    password: str = Field(min_length=8, max_length=128)
    phone: Optional[str] = None


class ChangePasswordRequest(BaseModel):
    current_password: str = Field(min_length=1, max_length=128)
    new_password: str = Field(min_length=8, max_length=128)


class ForgotPasswordRequest(BaseModel):
    email: EmailStr


class ResetPasswordRequest(BaseModel):
    token: str = Field(min_length=16, max_length=256)
    new_password: str = Field(min_length=8, max_length=128)


def _build_auth_response(db: Session, user: User) -> dict:
    assignments = list(
        db.scalars(
            select(UserRoleAssignment).where(
                UserRoleAssignment.user_id == user.id,
                UserRoleAssignment.is_active.is_(True),
            )
        )
    )
    roles = [a.role for a in assignments]
    perms = sorted(get_permissions_for_roles(roles))
    access_token = create_access_token(user.id, user.tenant_id, user.token_version, roles)
    refresh_token = create_refresh_token(user.id, user.tenant_id, user.token_version)
    restaurant = (
        db.scalar(select(Restaurant).where(Restaurant.tenant_id == user.tenant_id))
        if user.tenant_id
        else None
    )
    return {
        "access_token": access_token,
        "refresh_token": refresh_token,
        "token_type": "bearer",
        "user": {
            "id": user.id,
            "email": user.email,
            "full_name": user.full_name,
            "phone": user.phone,
            "tenant_id": user.tenant_id,
            "roles": [
                {
                    "role": a.role,
                    "tenant_id": a.tenant_id,
                    "branch_id": a.branch_id,
                    "floor_id": a.floor_id,
                }
                for a in assignments
            ],
            "permissions": perms,
            "restaurant": {
                "id": restaurant.id,
                "name": restaurant.name,
                "logo_url": restaurant.logo_url,
                "currency": restaurant.currency,
                "onboarding_completed": restaurant.onboarding_completed,
                "onboarding_step": restaurant.onboarding_step,
            }
            if restaurant
            else None,
        },
    }


@router.post("/register-owner", status_code=status.HTTP_201_CREATED)
def register_owner(payload: RegisterOwnerRequest, request: Request, db: Session = Depends(get_db)):
    settings = get_settings()
    ip = request.client.host if request.client else "unknown"
    if not store.allow_request(f"auth:register:{ip}", settings.RATE_LIMIT_AUTH_PER_MINUTE):
        raise HTTPException(status_code=status.HTTP_429_TOO_MANY_REQUESTS, detail="Too many registration attempts.")

    email_norm = payload.email.lower().strip()
    if db.scalar(select(User).where(User.email == email_norm)):
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="An account with this email already exists.")

    base_slug = _slugify(payload.restaurant_name)
    slug = base_slug
    counter = 1
    while db.scalar(select(Tenant).where(Tenant.slug == slug)):
        counter += 1
        slug = f"{base_slug}-{counter}"

    tenant = Tenant(name=payload.restaurant_name.strip(), slug=slug, status="TRIAL")
    db.add(tenant)
    db.flush()

    assign_trial_subscription(db, tenant.id)

    restaurant = Restaurant(
        tenant_id=tenant.id,
        name=payload.restaurant_name.strip(),
        contact_email=email_norm,
        contact_phone=payload.phone,
        currency=payload.currency.upper(),
        timezone=payload.timezone,
        onboarding_step=1,
        onboarding_completed=False,
    )
    db.add(restaurant)

    user = User(
        tenant_id=tenant.id,
        email=email_norm,
        phone=payload.phone,
        full_name=payload.full_name.strip(),
        password_hash=hash_password(payload.password),
        is_active=True,
        last_login_at=datetime.now(timezone.utc),
    )
    db.add(user)
    db.flush()

    assignment = UserRoleAssignment(
        user_id=user.id,
        tenant_id=tenant.id,
        role=UserRole.RESTAURANT_OWNER.value,
    )
    db.add(assignment)

    record_audit(
        db,
        action="TENANT_REGISTERED",
        entity_type="Tenant",
        entity_id=tenant.id,
        tenant_id=tenant.id,
        after={"restaurant_name": restaurant.name, "owner_email": email_norm},
    )
    db.commit()
    return _build_auth_response(db, user)


@router.post("/login")
def login(payload: LoginRequest, request: Request, db: Session = Depends(get_db)):
    settings = get_settings()
    ip = request.client.host if request.client else "unknown"
    if not store.allow_request(f"auth:login:{ip}", settings.RATE_LIMIT_AUTH_PER_MINUTE):
        raise HTTPException(status_code=status.HTTP_429_TOO_MANY_REQUESTS, detail="Too many login attempts. Try again shortly.")

    email_norm = payload.email.lower().strip()
    user = db.scalar(select(User).where(User.email == email_norm))
    if not user or not verify_password(payload.password, user.password_hash):
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid email or password.")
    if not user.is_active:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Your account has been deactivated.")

    if user.tenant_id:
        tenant = db.get(Tenant, user.tenant_id)
        if tenant and tenant.status == "SUSPENDED":
            raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Restaurant account is suspended.")

    user.last_login_at = datetime.now(timezone.utc)
    record_audit(
        db,
        action="USER_LOGIN",
        entity_type="User",
        entity_id=user.id,
        tenant_id=user.tenant_id,
        after={"email": user.email},
    )
    db.commit()
    return _build_auth_response(db, user)


@router.post("/refresh")
def refresh_tokens(payload: RefreshRequest, db: Session = Depends(get_db)):
    try:
        decoded = decode_token(payload.refresh_token)
    except Exception:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid or expired refresh token.")
    if decoded.get("type") != "refresh":
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid refresh token.")

    user = db.get(User, decoded.get("sub"))
    if not user or not user.is_active or user.token_version != decoded.get("tv"):
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Session expired or revoked.")
    return _build_auth_response(db, user)


@router.get("/me")
def get_me(ctx: AuthContext = Depends(get_current_context), db: Session = Depends(get_db)):
    restaurant = (
        db.scalar(select(Restaurant).where(Restaurant.tenant_id == ctx.tenant_id))
        if ctx.tenant_id
        else None
    )
    return {
        "id": ctx.user.id,
        "email": ctx.user.email,
        "full_name": ctx.user.full_name,
        "phone": ctx.user.phone,
        "tenant_id": ctx.tenant_id,
        "roles": [
            {
                "role": a.role,
                "tenant_id": a.tenant_id,
                "branch_id": a.branch_id,
                "floor_id": a.floor_id,
            }
            for a in ctx.assignments
        ],
        "permissions": sorted(ctx.permissions),
        "restaurant": {
            "id": restaurant.id,
            "name": restaurant.name,
            "logo_url": restaurant.logo_url,
            "currency": restaurant.currency,
            "onboarding_completed": restaurant.onboarding_completed,
            "onboarding_step": restaurant.onboarding_step,
        }
        if restaurant
        else None,
    }


@router.post("/logout")
def logout(ctx: AuthContext = Depends(get_current_context), db: Session = Depends(get_db)):
    ctx.user.token_version += 1
    record_audit(db, action="USER_LOGOUT", entity_type="User", entity_id=ctx.user.id, ctx=ctx)
    db.commit()
    return {"status": "logged_out"}


@router.get("/invite/{token}")
def preview_invite(token: str, db: Session = Depends(get_db)):
    hashed = hash_token(token)
    invite = db.scalar(select(StaffInvitation).where(StaffInvitation.token_hash == hashed))
    if not invite or invite.accepted_at is not None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Invitation is invalid or already accepted.")
    now = datetime.now(timezone.utc)
    exp = invite.expires_at if invite.expires_at.tzinfo else invite.expires_at.replace(tzinfo=timezone.utc)
    if now > exp:
        raise HTTPException(status_code=status.HTTP_410_GONE, detail="This invitation has expired.")
    restaurant = db.scalar(select(Restaurant).where(Restaurant.tenant_id == invite.tenant_id))
    return {
        "full_name": invite.full_name,
        "email": invite.email,
        "role": invite.role,
        "restaurant_name": restaurant.name if restaurant else "DineOS Restaurant",
        "expires_at": invite.expires_at,
    }


@router.post("/accept-invite", status_code=status.HTTP_201_CREATED)
def accept_invite(payload: AcceptInviteRequest, db: Session = Depends(get_db)):
    hashed = hash_token(payload.token)
    invite = db.scalar(select(StaffInvitation).where(StaffInvitation.token_hash == hashed))
    if not invite or invite.accepted_at is not None:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Invitation is invalid or already used.")
    now = datetime.now(timezone.utc)
    exp = invite.expires_at if invite.expires_at.tzinfo else invite.expires_at.replace(tzinfo=timezone.utc)
    if now > exp:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Invitation has expired.")

    if db.scalar(select(User).where(User.email == invite.email.lower())):
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="An account with this email already exists.")

    user = User(
        tenant_id=invite.tenant_id,
        email=invite.email.lower(),
        phone=payload.phone,
        full_name=invite.full_name,
        password_hash=hash_password(payload.password),
        is_active=True,
        last_login_at=now,
    )
    db.add(user)
    db.flush()

    db.add(
        UserRoleAssignment(
            user_id=user.id,
            tenant_id=invite.tenant_id,
            role=invite.role,
            branch_id=invite.branch_id,
            floor_id=invite.floor_id,
        )
    )
    invite.accepted_at = now
    record_audit(
        db,
        action="STAFF_INVITE_ACCEPTED",
        entity_type="User",
        entity_id=user.id,
        tenant_id=invite.tenant_id,
        after={"email": user.email, "role": invite.role},
    )
    db.commit()
    return _build_auth_response(db, user)


@router.post("/change-password")
def change_password(
    payload: ChangePasswordRequest,
    ctx: AuthContext = Depends(get_current_context),
    db: Session = Depends(get_db),
):
    if not verify_password(payload.current_password, ctx.user.password_hash):
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Current password is incorrect.")
    if payload.current_password == payload.new_password:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="New password must be different from your current password.",
        )

    ctx.user.password_hash = hash_password(payload.new_password)
    ctx.user.token_version += 1  # Revokes all older active sessions
    record_audit(
        db,
        action="USER_PASSWORD_CHANGED",
        entity_type="User",
        entity_id=ctx.user.id,
        ctx=ctx,
    )
    db.commit()
    return _build_auth_response(db, ctx.user)


@router.post("/forgot-password")
def forgot_password(
    payload: ForgotPasswordRequest,
    request: Request,
    db: Session = Depends(get_db),
):
    settings = get_settings()
    ip = request.client.host if request.client else "unknown"
    if not store.allow_request(f"auth:forgot:{ip}", settings.RATE_LIMIT_AUTH_PER_MINUTE):
        raise HTTPException(status_code=status.HTTP_429_TOO_MANY_REQUESTS, detail="Too many requests. Please wait a moment.")

    email_norm = payload.email.lower().strip()
    user = db.scalar(select(User).where(User.email == email_norm, User.is_active.is_(True)))
    email_dispatched = False
    if user:
        raw_token = generate_opaque_token(32)
        reset_row = PasswordResetToken(
            user_id=user.id,
            token_hash=hash_token(raw_token),
            expires_at=datetime.now(timezone.utc) + timedelta(minutes=30),
        )
        db.add(reset_row)
        db.flush()
        record_audit(
            db,
            action="PASSWORD_RESET_REQUESTED",
            entity_type="User",
            entity_id=user.id,
            tenant_id=user.tenant_id,
        )
        db.commit()

        reset_url = f"{settings.PUBLIC_APP_URL.rstrip('/')}/reset-password/{raw_token}"
        email_dispatched = send_password_reset_email(
            to_email=user.email,
            full_name=user.full_name,
            reset_url=reset_url,
        )

    # Uniform response prevents email address enumeration
    return {
        "status": "ok",
        "email_delivery_configured": bool(email_dispatched or __import__("os").environ.get("RESEND_API_KEY", "").strip()),
        "message": "If an active account exists for that email, password reset instructions have been sent.",
    }


@router.post("/reset-password")
def reset_password(
    payload: ResetPasswordRequest,
    request: Request,
    db: Session = Depends(get_db),
):
    settings = get_settings()
    ip = request.client.host if request.client else "unknown"
    if not store.allow_request(f"auth:reset:{ip}", settings.RATE_LIMIT_AUTH_PER_MINUTE):
        raise HTTPException(status_code=status.HTTP_429_TOO_MANY_REQUESTS, detail="Too many requests. Please wait a moment.")

    token_row = db.scalar(select(PasswordResetToken).where(PasswordResetToken.token_hash == hash_token(payload.token)))
    if not token_row or token_row.used_at is not None:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Reset link is invalid or has already been used.")

    now = datetime.now(timezone.utc)
    exp = token_row.expires_at if token_row.expires_at.tzinfo else token_row.expires_at.replace(tzinfo=timezone.utc)
    if now > exp:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="This reset link has expired. Please request a new one.")

    user = db.get(User, token_row.user_id)
    if not user or not user.is_active:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Account is not active.")

    user.password_hash = hash_password(payload.new_password)
    user.token_version += 1
    token_row.used_at = now
    record_audit(
        db,
        action="PASSWORD_RESET_COMPLETED",
        entity_type="User",
        entity_id=user.id,
        tenant_id=user.tenant_id,
    )
    db.commit()
    return {"status": "ok", "message": "Password updated successfully. You can now sign in with your new password."}
