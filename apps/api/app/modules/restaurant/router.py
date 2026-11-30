from __future__ import annotations

from typing import Any, Optional

from fastapi import APIRouter, Depends, File, HTTPException, UploadFile, status
from pydantic import BaseModel, Field
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.core.audit import record_audit
from app.core.config import get_settings
from app.core.database import get_db
from app.core.rbac import AuthContext, require_permissions
from app.core.storage import save_uploaded_image
from app.models.menu_orders import MenuCategory, MenuItem
from app.models.platform import User
from app.models.restaurant import Branch, DiningTable, Floor, QrCode, Restaurant

router = APIRouter(prefix="/restaurant", tags=["Restaurant & Onboarding"])


class RestaurantUpdateRequest(BaseModel):
    name: Optional[str] = Field(default=None, min_length=2, max_length=180)
    legal_name: Optional[str] = Field(default=None, max_length=220)
    logo_url: Optional[str] = Field(default=None, max_length=500)
    brand_primary_color: Optional[str] = Field(default=None, max_length=16)
    brand_accent_color: Optional[str] = Field(default=None, max_length=16)
    contact_email: Optional[str] = Field(default=None, max_length=255)
    contact_phone: Optional[str] = Field(default=None, max_length=32)
    address: Optional[str] = None
    timezone: Optional[str] = Field(default=None, max_length=64)
    currency: Optional[str] = Field(default=None, max_length=8)
    language: Optional[str] = Field(default=None, max_length=16)
    gstin: Optional[str] = Field(default=None, max_length=32)
    tax_inclusive: Optional[bool] = None
    default_tax_rate_bps: Optional[int] = Field(default=None, ge=0, le=5000)
    service_charge_bps: Optional[int] = Field(default=None, ge=0, le=3000)
    enabled_order_types: Optional[list[str]] = None
    enabled_payment_methods: Optional[list[str]] = None
    reservation_policy: Optional[dict[str, Any]] = None
    receipt_footer: Optional[str] = Field(default=None, max_length=300)
    loyalty_enabled: Optional[bool] = None
    feedback_enabled: Optional[bool] = None
    veg_filter_enabled: Optional[bool] = None
    onboarding_step: Optional[int] = Field(default=None, ge=1, le=8)


def _serialize_restaurant(r: Restaurant) -> dict[str, Any]:
    return {
        "id": r.id,
        "tenant_id": r.tenant_id,
        "name": r.name,
        "legal_name": r.legal_name,
        "logo_url": r.logo_url,
        "brand_primary_color": r.brand_primary_color,
        "brand_accent_color": r.brand_accent_color,
        "contact_email": r.contact_email,
        "contact_phone": r.contact_phone,
        "address": r.address,
        "timezone": r.timezone,
        "currency": r.currency,
        "language": r.language,
        "gstin": r.gstin,
        "tax_inclusive": r.tax_inclusive,
        "default_tax_rate_bps": r.default_tax_rate_bps,
        "service_charge_bps": r.service_charge_bps,
        "enabled_order_types": r.enabled_order_types,
        "enabled_payment_methods": r.enabled_payment_methods,
        "reservation_policy": r.reservation_policy,
        "receipt_footer": r.receipt_footer,
        "loyalty_enabled": r.loyalty_enabled,
        "feedback_enabled": r.feedback_enabled,
        "veg_filter_enabled": r.veg_filter_enabled,
        "onboarding_step": r.onboarding_step,
        "onboarding_completed": r.onboarding_completed,
        "is_active": r.is_active,
    }


@router.get("")
def get_restaurant(
    ctx: AuthContext = Depends(require_permissions("restaurant:read")),
    db: Session = Depends(get_db),
):
    tenant_id = ctx.assert_tenant_context()
    r = db.scalar(select(Restaurant).where(Restaurant.tenant_id == tenant_id))
    if not r:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Restaurant profile not found.")
    return _serialize_restaurant(r)


@router.patch("")
def update_restaurant(
    payload: RestaurantUpdateRequest,
    ctx: AuthContext = Depends(require_permissions("restaurant:write")),
    db: Session = Depends(get_db),
):
    tenant_id = ctx.assert_tenant_context()
    r = db.scalar(select(Restaurant).where(Restaurant.tenant_id == tenant_id))
    if not r:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Restaurant profile not found.")

    before = {"name": r.name, "gstin": r.gstin, "default_tax_rate_bps": r.default_tax_rate_bps}
    updates = payload.model_dump(exclude_unset=True)
    if "enabled_order_types" in updates:
        valid = {"DINE_IN", "TAKEAWAY", "PICKUP", "DELIVERY"}
        invalid = set(updates["enabled_order_types"]) - valid
        if invalid:
            raise HTTPException(status_code=400, detail=f"Invalid order types: {', '.join(invalid)}")
    for key, val in updates.items():
        setattr(r, key, val)

    record_audit(
        db,
        action="RESTAURANT_UPDATED",
        entity_type="Restaurant",
        entity_id=r.id,
        ctx=ctx,
        before=before,
        after=updates,
    )
    db.commit()
    db.refresh(r)
    return _serialize_restaurant(r)


@router.post("/logo")
async def upload_logo(
    file: UploadFile = File(...),
    ctx: AuthContext = Depends(require_permissions("restaurant:write")),
    db: Session = Depends(get_db),
):
    tenant_id = ctx.assert_tenant_context()
    r = db.scalar(select(Restaurant).where(Restaurant.tenant_id == tenant_id))
    if not r:
        raise HTTPException(status_code=404, detail="Restaurant profile not found.")
    url = await save_uploaded_image(tenant_id, "logos", file)
    r.logo_url = url
    record_audit(db, action="RESTAURANT_LOGO_UPLOADED", entity_type="Restaurant", entity_id=r.id, ctx=ctx, after={"logo_url": url})
    db.commit()
    return {"logo_url": url}


@router.get("/onboarding")
def get_onboarding_progress(
    ctx: AuthContext = Depends(require_permissions("restaurant:read")),
    db: Session = Depends(get_db),
):
    tenant_id = ctx.assert_tenant_context()
    r = db.scalar(select(Restaurant).where(Restaurant.tenant_id == tenant_id))
    if not r:
        raise HTTPException(status_code=404, detail="Restaurant not found.")

    branches = list(
        db.scalars(
            select(Branch)
            .where(Branch.tenant_id == tenant_id, Branch.is_active.is_(True))
            .order_by(Branch.created_at.asc())
        )
    )
    categories = list(
        db.scalars(
            select(MenuCategory)
            .where(MenuCategory.tenant_id == tenant_id, MenuCategory.is_active.is_(True))
            .order_by(MenuCategory.sort_order.asc(), MenuCategory.name.asc())
        )
    )
    first_branch_id = branches[0].id if branches else None
    floors = (
        list(
            db.scalars(
                select(Floor)
                .where(Floor.tenant_id == tenant_id, Floor.branch_id == first_branch_id, Floor.is_active.is_(True))
                .order_by(Floor.sort_order.asc(), Floor.floor_number.asc())
            )
        )
        if first_branch_id
        else []
    )
    qr_rows = (
        list(
            db.scalars(
                select(QrCode)
                .where(QrCode.tenant_id == tenant_id, QrCode.branch_id == first_branch_id, QrCode.is_active.is_(True))
                .order_by(QrCode.created_at.asc())
            )
        )
        if first_branch_id
        else []
    )
    tables_map = (
        {
            t.id: t
            for t in db.scalars(
                select(DiningTable).where(DiningTable.tenant_id == tenant_id, DiningTable.branch_id == first_branch_id)
            )
        }
        if first_branch_id
        else {}
    )
    floors_map = {f.id: f for f in floors}
    settings = get_settings()

    branch_count = len(branches)
    floor_count = db.scalar(select(func.count(Floor.id)).where(Floor.tenant_id == tenant_id, Floor.is_active.is_(True))) or 0
    table_count = db.scalar(select(func.count(DiningTable.id)).where(DiningTable.tenant_id == tenant_id, DiningTable.is_active.is_(True))) or 0
    qr_count = db.scalar(select(func.count(QrCode.id)).where(QrCode.tenant_id == tenant_id, QrCode.is_active.is_(True))) or 0
    cat_count = len(categories)
    item_count = db.scalar(select(func.count(MenuItem.id)).where(MenuItem.tenant_id == tenant_id, MenuItem.is_active.is_(True))) or 0
    staff_count = db.scalar(select(func.count(User.id)).where(User.tenant_id == tenant_id, User.is_active.is_(True))) or 0

    steps = [
        {"key": "profile", "title": "Restaurant Profile & Details", "completed": bool(r.name and (r.address or r.contact_phone))},
        {"key": "branch", "title": "Create First Branch", "completed": branch_count > 0},
        {"key": "floors_tables", "title": "Set Up Floors & Tables", "completed": floor_count > 0 and table_count > 0},
        {"key": "menu", "title": "Add Menu Categories & Dishes", "completed": cat_count > 0 and item_count > 0},
        {"key": "taxes_payments", "title": "Configure Taxes & Payment Methods", "completed": len(r.enabled_payment_methods or []) > 0},
        {"key": "qr_codes", "title": "Generate Table QR Codes", "completed": qr_count > 0},
        {"key": "staff", "title": "Invite Team Members (Optional)", "completed": staff_count > 1, "optional": True},
    ]
    required_steps = [s for s in steps if not s.get("optional")]
    done_required = sum(1 for s in required_steps if s["completed"])
    progress_percent = int(round((done_required / len(required_steps)) * 100)) if required_steps else 100

    return {
        "onboarding_completed": r.onboarding_completed,
        "onboarding_step": r.onboarding_step,
        "progress_percent": progress_percent,
        "ready_to_open": done_required == len(required_steps),
        "public_app_url": settings.PUBLIC_APP_URL.rstrip("/"),
        "restaurant": _serialize_restaurant(r),
        "branches": [
            {"id": b.id, "name": b.name, "code": b.code, "address": b.address, "phone": b.phone}
            for b in branches
        ],
        "floors": [
            {"id": f.id, "name": f.name, "floor_number": f.floor_number}
            for f in floors
        ],
        "categories": [
            {"id": c.id, "name": c.name, "sort_order": c.sort_order}
            for c in categories
        ],
        "qr_codes": [
            {
                "id": q.id,
                "table_id": q.table_id,
                "table_code": tables_map[q.table_id].code if q.table_id in tables_map else "",
                "table_name": tables_map[q.table_id].name if q.table_id in tables_map else "",
                "floor_name": floors_map[q.floor_id].name if q.floor_id in floors_map else "",
                "token": q.token,
            }
            for q in qr_rows
            if q.table_id in tables_map and tables_map[q.table_id].is_active
        ],
        "counts": {
            "branches": branch_count,
            "floors": floor_count,
            "tables": table_count,
            "qr_codes": qr_count,
            "categories": cat_count,
            "menu_items": item_count,
            "staff": staff_count,
        },
        "steps": steps,
    }


@router.post("/onboarding/complete")
def complete_onboarding(
    ctx: AuthContext = Depends(require_permissions("restaurant:write")),
    db: Session = Depends(get_db),
):
    tenant_id = ctx.assert_tenant_context()
    r = db.scalar(select(Restaurant).where(Restaurant.tenant_id == tenant_id))
    if not r:
        raise HTTPException(status_code=404, detail="Restaurant not found.")

    branch_count = db.scalar(select(func.count(Branch.id)).where(Branch.tenant_id == tenant_id, Branch.is_active.is_(True))) or 0
    table_count = db.scalar(select(func.count(DiningTable.id)).where(DiningTable.tenant_id == tenant_id, DiningTable.is_active.is_(True))) or 0
    if branch_count == 0 or table_count == 0:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Create at least one branch and one table before opening your restaurant for operations.",
        )

    r.onboarding_completed = True
    r.is_active = True
    record_audit(db, action="ONBOARDING_COMPLETED", entity_type="Restaurant", entity_id=r.id, ctx=ctx)
    db.commit()
    return {"onboarding_completed": True, "message": "Your restaurant is now open for operations."}
