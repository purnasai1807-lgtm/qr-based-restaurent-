from __future__ import annotations

from dataclasses import dataclass, field
from typing import Iterable, Optional

from fastapi import Depends, Header, HTTPException, Request, status
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.config import IS_VERCEL, get_settings
from app.core.database import get_db
from app.core.security import decode_token
from app.models.enums import UserRole
from app.models.platform import Tenant, User, UserRoleAssignment

# Granular permission catalog enforced exclusively on the backend
ROLE_PERMISSIONS: dict[str, set[str]] = {
    UserRole.SAAS_SUPER_ADMIN.value: {
        "saas:dashboard",
        "saas:tenants:read",
        "saas:tenants:write",
        "saas:plans:manage",
        "saas:subscriptions:manage",
        "saas:support:manage",
        "saas:audit:read",
        "saas:revenue:read",
    },
    # Support Admin has STRICTLY limited permissions (no restaurant financial or customer PII exports)
    UserRole.SAAS_SUPPORT_ADMIN.value: {
        "saas:tenants:read_basic",
        "saas:support:manage",
    },
    UserRole.RESTAURANT_OWNER.value: {
        "restaurant:read",
        "restaurant:write",
        "branches:read",
        "branches:write",
        "floors:read",
        "floors:write",
        "tables:read",
        "tables:write",
        "tables:transition",
        "qr:read",
        "qr:manage",
        "reservations:read",
        "reservations:write",
        "waitlist:manage",
        "sessions:read",
        "sessions:close",
        "menu:read",
        "menu:write",
        "orders:read",
        "orders:write",
        "orders:cancel",
        "kitchen:read",
        "kitchen:update",
        "waiter:read",
        "waiter:update",
        "billing:read",
        "billing:write",
        "billing:discount",
        "billing:void",
        "payments:record",
        "payments:refund",
        "cash_shifts:manage",
        "inventory:read",
        "inventory:write",
        "employees:read",
        "employees:write",
        "customers:read",
        "customers:write",
        "customers:privacy",
        "promotions:manage",
        "feedback:read",
        "analytics:read",
        "notifications:read",
        "support:create",
        "audit:read",
        "subscription:read",
    },
    UserRole.RESTAURANT_ADMIN.value: {
        "restaurant:read",
        "restaurant:write",
        "branches:read",
        "branches:write",
        "floors:read",
        "floors:write",
        "tables:read",
        "tables:write",
        "tables:transition",
        "qr:read",
        "qr:manage",
        "reservations:read",
        "reservations:write",
        "waitlist:manage",
        "sessions:read",
        "sessions:close",
        "menu:read",
        "menu:write",
        "orders:read",
        "orders:write",
        "orders:cancel",
        "kitchen:read",
        "kitchen:update",
        "waiter:read",
        "waiter:update",
        "billing:read",
        "billing:write",
        "billing:discount",
        "billing:void",
        "payments:record",
        "payments:refund",
        "cash_shifts:manage",
        "inventory:read",
        "inventory:write",
        "employees:read",
        "employees:write",
        "customers:read",
        "customers:write",
        "promotions:manage",
        "feedback:read",
        "analytics:read",
        "notifications:read",
        "support:create",
        "audit:read",
        "subscription:read",
    },
    UserRole.BRANCH_MANAGER.value: {
        "restaurant:read",
        "branches:read",
        "floors:read",
        "floors:write",
        "tables:read",
        "tables:write",
        "tables:transition",
        "qr:read",
        "qr:manage",
        "reservations:read",
        "reservations:write",
        "waitlist:manage",
        "sessions:read",
        "sessions:close",
        "menu:read",
        "menu:write",
        "orders:read",
        "orders:write",
        "orders:cancel",
        "kitchen:read",
        "kitchen:update",
        "waiter:read",
        "waiter:update",
        "billing:read",
        "billing:write",
        "billing:discount",
        "billing:void",
        "payments:record",
        "payments:refund",
        "cash_shifts:manage",
        "inventory:read",
        "inventory:write",
        "employees:read",
        "employees:write",
        "customers:read",
        "customers:write",
        "promotions:manage",
        "feedback:read",
        "analytics:read",
        "notifications:read",
        "support:create",
    },
    UserRole.FLOOR_MANAGER.value: {
        "restaurant:read",
        "branches:read",
        "floors:read",
        "tables:read",
        "tables:write",
        "tables:transition",
        "qr:read",
        "reservations:read",
        "reservations:write",
        "waitlist:manage",
        "sessions:read",
        "sessions:close",
        "menu:read",
        "menu:write",
        "orders:read",
        "waiter:read",
        "waiter:update",
        "billing:read",
        "billing:write",
        "payments:record",
        "notifications:read",
    },
    UserRole.CASHIER.value: {
        "restaurant:read",
        "branches:read",
        "floors:read",
        "tables:read",
        "sessions:read",
        "sessions:close",
        "orders:read",
        "billing:read",
        "billing:write",
        "payments:record",
        "cash_shifts:manage",
        "notifications:read",
    },
    UserRole.KITCHEN_MANAGER.value: {
        "restaurant:read",
        "branches:read",
        "menu:read",
        "menu:write",
        "orders:read",
        "kitchen:read",
        "kitchen:update",
        "inventory:read",
        "notifications:read",
    },
    UserRole.KITCHEN_STAFF.value: {
        "restaurant:read",
        "branches:read",
        "menu:read",
        "orders:read",
        "kitchen:read",
        "kitchen:update",
        "notifications:read",
    },
    UserRole.WAITER.value: {
        "restaurant:read",
        "branches:read",
        "floors:read",
        "tables:read",
        "tables:transition",
        "reservations:read",
        "sessions:read",
        "sessions:close",
        "menu:read",
        "orders:read",
        "orders:write",
        "waiter:read",
        "waiter:update",
        "billing:read",
        "billing:write",
        "payments:record",
        "notifications:read",
    },
    UserRole.INVENTORY_MANAGER.value: {
        "restaurant:read",
        "branches:read",
        "menu:read",
        "inventory:read",
        "inventory:write",
        "notifications:read",
    },
    UserRole.CUSTOMER.value: {
        "customer:self",
    },
}

TENANT_WIDE_ROLES = {
    UserRole.RESTAURANT_OWNER.value,
    UserRole.RESTAURANT_ADMIN.value,
}

PLATFORM_ROLES = {
    UserRole.SAAS_SUPER_ADMIN.value,
    UserRole.SAAS_SUPPORT_ADMIN.value,
}


@dataclass
class AuthContext:
    user: User
    tenant_id: Optional[str]
    roles: list[str]
    assignments: list[UserRoleAssignment]
    permissions: set[str]
    ip_address: Optional[str] = None
    user_agent: Optional[str] = None
    allowed_branch_ids: Optional[set[str]] = field(default=None)  # None means all branches in tenant

    @property
    def primary_role(self) -> str:
        return self.roles[0] if self.roles else "UNKNOWN"

    @property
    def is_platform_admin(self) -> bool:
        return bool(PLATFORM_ROLES.intersection(self.roles))

    def has_permission(self, permission: str) -> bool:
        return permission in self.permissions

    def assert_tenant_context(self) -> str:
        if not self.tenant_id:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="This operation requires a restaurant tenant context.",
            )
        return self.tenant_id

    def assert_branch_access(self, branch_id: str) -> None:
        if self.allowed_branch_ids is not None and branch_id not in self.allowed_branch_ids:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="You do not have permission to access this branch.",
            )


def get_permissions_for_roles(roles: Iterable[str]) -> set[str]:
    perms: set[str] = set()
    for role in roles:
        perms.update(ROLE_PERMISSIONS.get(role, set()))
    return perms


def resolve_auth_context_from_token(token: str, db: Session, ip: Optional[str] = None, ua: Optional[str] = None) -> AuthContext:
    try:
        payload = decode_token(token)
    except Exception:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid or expired access token.")

    if payload.get("type") != "access":
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid token type.")

    user_id = payload.get("sub")
    token_version = payload.get("tv")
    user = db.get(User, user_id)
    if not user:
        if IS_VERCEL and not get_settings().is_postgres:
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail=(
                    "Your session was reset because this Vercel deployment does not have a persistent PostgreSQL "
                    "database attached yet. Connect Neon Postgres (DATABASE_URL) in Vercel Project → Storage and redeploy."
                ),
            )
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Your session is no longer valid. Please sign in again.",
        )
    if not user.is_active:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Your account has been deactivated by an administrator.",
        )
    if user.token_version != token_version:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Session has been revoked. Please sign in again.")

    assignments = list(
        db.scalars(
            select(UserRoleAssignment).where(
                UserRoleAssignment.user_id == user.id,
                UserRoleAssignment.is_active.is_(True),
            )
        )
    )
    roles = [a.role for a in assignments]
    if not roles:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="No active role assignments for this account.")

    tenant_id = user.tenant_id
    if tenant_id and not PLATFORM_ROLES.intersection(roles):
        tenant = db.get(Tenant, tenant_id)
        if not tenant or tenant.status == "SUSPENDED":
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Your restaurant account is suspended. Please contact platform support.",
            )

    # Determine branch scoping strictly from DB role assignments
    if TENANT_WIDE_ROLES.intersection(roles) or PLATFORM_ROLES.intersection(roles):
        allowed_branch_ids = None
    else:
        scoped = {a.branch_id for a in assignments if a.branch_id}
        allowed_branch_ids = scoped if scoped else None

    return AuthContext(
        user=user,
        tenant_id=tenant_id,
        roles=roles,
        assignments=assignments,
        permissions=get_permissions_for_roles(roles),
        ip_address=ip,
        user_agent=ua,
        allowed_branch_ids=allowed_branch_ids,
    )


def get_current_context(
    request: Request,
    authorization: Optional[str] = Header(default=None),
    db: Session = Depends(get_db),
) -> AuthContext:
    if not authorization or not authorization.lower().startswith("bearer "):
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Authentication credentials required.")
    token = authorization.split(" ", 1)[1].strip()
    ip = request.client.host if request.client else None
    ua = request.headers.get("user-agent")
    return resolve_auth_context_from_token(token, db, ip=ip, ua=ua)


def require_permissions(*required: str):
    def _dep(ctx: AuthContext = Depends(get_current_context)) -> AuthContext:
        missing = [p for p in required if not ctx.has_permission(p)]
        if missing:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail=f"Insufficient permissions. Missing: {', '.join(missing)}",
            )
        return ctx

    return _dep


def require_roles(*allowed_roles: UserRole):
    allowed = {r.value for r in allowed_roles}

    def _dep(ctx: AuthContext = Depends(get_current_context)) -> AuthContext:
        if not allowed.intersection(ctx.roles):
            raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Your role is not authorized for this action.")
        return ctx

    return _dep
