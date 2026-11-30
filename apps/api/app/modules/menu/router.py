from __future__ import annotations

from typing import Any, Optional

from fastapi import APIRouter, Depends, File, HTTPException, Query, UploadFile, status
from pydantic import BaseModel, Field
from sqlalchemy import or_, select
from sqlalchemy.orm import Session

from app.core.audit import record_audit
from app.core.database import get_db
from app.core.rbac import AuthContext, get_current_context, require_permissions
from app.core.storage import save_uploaded_image
from app.models.enums import DietaryType
from app.models.menu_orders import MenuCategory, MenuItem, MenuItemAddon, MenuItemVariant
from app.models.restaurant import QrCode, Restaurant

router = APIRouter(tags=["Menu Management"])


class CategoryCreateRequest(BaseModel):
    name: str = Field(min_length=1, max_length=140)
    description: Optional[str] = None
    branch_id: Optional[str] = None
    sort_order: int = 0
    schedule_json: Optional[dict[str, Any]] = None


class CategoryUpdateRequest(BaseModel):
    name: Optional[str] = Field(default=None, min_length=1, max_length=140)
    description: Optional[str] = None
    sort_order: Optional[int] = None
    schedule_json: Optional[dict[str, Any]] = None
    is_active: Optional[bool] = None


class VariantInput(BaseModel):
    name: str = Field(min_length=1, max_length=120)
    price_delta_minor: int = 0
    is_default: bool = False


class AddonInput(BaseModel):
    name: str = Field(min_length=1, max_length=120)
    price_minor: int = Field(ge=0)


class MenuItemCreateRequest(BaseModel):
    category_id: str
    branch_id: Optional[str] = None
    name: str = Field(min_length=1, max_length=180)
    description: Optional[str] = None
    image_url: Optional[str] = None
    base_price_minor: int = Field(ge=0)
    dietary_type: DietaryType = DietaryType.VEG
    prep_time_minutes: int = Field(default=15, ge=1, le=240)
    kitchen_station: str = Field(default="MAIN", max_length=64)
    tax_rate_bps: Optional[int] = Field(default=None, ge=0, le=5000)
    is_available: bool = True
    variants: list[VariantInput] = Field(default_factory=list)
    addons: list[AddonInput] = Field(default_factory=list)


class MenuItemUpdateRequest(BaseModel):
    category_id: Optional[str] = None
    name: Optional[str] = Field(default=None, min_length=1, max_length=180)
    description: Optional[str] = None
    image_url: Optional[str] = None
    base_price_minor: Optional[int] = Field(default=None, ge=0)
    dietary_type: Optional[DietaryType] = None
    prep_time_minutes: Optional[int] = Field(default=None, ge=1, le=240)
    kitchen_station: Optional[str] = None
    tax_rate_bps: Optional[int] = Field(default=None, ge=0, le=5000)
    is_available: Optional[bool] = None
    is_active: Optional[bool] = None


class AvailabilityToggleRequest(BaseModel):
    is_available: bool


def _serialize_menu_items(db: Session, items: list[MenuItem]) -> list[dict[str, Any]]:
    if not items:
        return []
    item_ids = [i.id for i in items]
    variants_map: dict[str, list[dict]] = {iid: [] for iid in item_ids}
    addons_map: dict[str, list[dict]] = {iid: [] for iid in item_ids}
    for v in db.scalars(select(MenuItemVariant).where(MenuItemVariant.menu_item_id.in_(item_ids))):
        variants_map[v.menu_item_id].append(
            {
                "id": v.id,
                "name": v.name,
                "price_delta_minor": v.price_delta_minor,
                "is_default": v.is_default,
                "is_available": v.is_available,
            }
        )
    for a in db.scalars(select(MenuItemAddon).where(MenuItemAddon.menu_item_id.in_(item_ids))):
        addons_map[a.menu_item_id].append(
            {
                "id": a.id,
                "name": a.name,
                "price_minor": a.price_minor,
                "is_available": a.is_available,
            }
        )
    return [
        {
            "id": i.id,
            "category_id": i.category_id,
            "branch_id": i.branch_id,
            "name": i.name,
            "description": i.description,
            "image_url": i.image_url,
            "base_price_minor": i.base_price_minor,
            "dietary_type": i.dietary_type,
            "prep_time_minutes": i.prep_time_minutes,
            "kitchen_station": i.kitchen_station,
            "tax_rate_bps": i.tax_rate_bps,
            "is_available": i.is_available,
            "is_active": i.is_active,
            "variants": variants_map.get(i.id, []),
            "addons": addons_map.get(i.id, []),
        }
        for i in items
    ]


@router.get("/menu/categories")
def list_categories(
    branch_id: Optional[str] = Query(default=None),
    ctx: AuthContext = Depends(require_permissions("menu:read")),
    db: Session = Depends(get_db),
):
    tenant_id = ctx.assert_tenant_context()
    stmt = select(MenuCategory).where(MenuCategory.tenant_id == tenant_id, MenuCategory.is_active.is_(True))
    if branch_id:
        stmt = stmt.where(or_(MenuCategory.branch_id.is_(None), MenuCategory.branch_id == branch_id))
    cats = list(db.scalars(stmt.order_by(MenuCategory.sort_order.asc(), MenuCategory.name.asc())))
    return [
        {
            "id": c.id,
            "branch_id": c.branch_id,
            "name": c.name,
            "description": c.description,
            "sort_order": c.sort_order,
            "schedule_json": c.schedule_json,
            "is_active": c.is_active,
        }
        for c in cats
    ]


@router.post("/menu/categories", status_code=status.HTTP_201_CREATED)
def create_category(
    payload: CategoryCreateRequest,
    ctx: AuthContext = Depends(require_permissions("menu:write")),
    db: Session = Depends(get_db),
):
    tenant_id = ctx.assert_tenant_context()
    if payload.branch_id:
        ctx.assert_branch_access(payload.branch_id)
    cat = MenuCategory(
        tenant_id=tenant_id,
        branch_id=payload.branch_id,
        name=payload.name.strip(),
        description=payload.description,
        sort_order=payload.sort_order,
        schedule_json=payload.schedule_json,
    )
    db.add(cat)
    db.flush()
    record_audit(db, action="MENU_CATEGORY_CREATED", entity_type="MenuCategory", entity_id=cat.id, ctx=ctx, after={"name": cat.name})
    db.commit()
    return {"id": cat.id, "name": cat.name, "description": cat.description, "sort_order": cat.sort_order, "branch_id": cat.branch_id}


@router.patch("/menu/categories/{category_id}")
def update_category(
    category_id: str,
    payload: CategoryUpdateRequest,
    ctx: AuthContext = Depends(require_permissions("menu:write")),
    db: Session = Depends(get_db),
):
    tenant_id = ctx.assert_tenant_context()
    cat = db.scalar(select(MenuCategory).where(MenuCategory.id == category_id, MenuCategory.tenant_id == tenant_id))
    if not cat:
        raise HTTPException(status_code=404, detail="Category not found.")
    for k, v in payload.model_dump(exclude_unset=True).items():
        setattr(cat, k, v)
    db.commit()
    return {"id": cat.id, "name": cat.name, "is_active": cat.is_active}


@router.delete("/menu/categories/{category_id}")
def delete_category(
    category_id: str,
    ctx: AuthContext = Depends(require_permissions("menu:write")),
    db: Session = Depends(get_db),
):
    tenant_id = ctx.assert_tenant_context()
    cat = db.scalar(select(MenuCategory).where(MenuCategory.id == category_id, MenuCategory.tenant_id == tenant_id))
    if not cat:
        raise HTTPException(status_code=404, detail="Category not found.")
    cat.is_active = False
    record_audit(db, action="MENU_CATEGORY_DELETED", entity_type="MenuCategory", entity_id=cat.id, ctx=ctx)
    db.commit()
    return {"id": cat.id, "deleted": True}


@router.get("/menu/items")
def list_menu_items(
    branch_id: Optional[str] = Query(default=None),
    category_id: Optional[str] = Query(default=None),
    ctx: AuthContext = Depends(require_permissions("menu:read")),
    db: Session = Depends(get_db),
):
    tenant_id = ctx.assert_tenant_context()
    stmt = select(MenuItem).where(MenuItem.tenant_id == tenant_id, MenuItem.is_active.is_(True))
    if branch_id:
        stmt = stmt.where(or_(MenuItem.branch_id.is_(None), MenuItem.branch_id == branch_id))
    if category_id:
        stmt = stmt.where(MenuItem.category_id == category_id)
    items = list(db.scalars(stmt.order_by(MenuItem.name.asc())))
    return _serialize_menu_items(db, items)


@router.post("/menu/items", status_code=status.HTTP_201_CREATED)
def create_menu_item(
    payload: MenuItemCreateRequest,
    ctx: AuthContext = Depends(require_permissions("menu:write")),
    db: Session = Depends(get_db),
):
    tenant_id = ctx.assert_tenant_context()
    if payload.branch_id:
        ctx.assert_branch_access(payload.branch_id)
    cat = db.scalar(select(MenuCategory).where(MenuCategory.id == payload.category_id, MenuCategory.tenant_id == tenant_id))
    if not cat:
        raise HTTPException(status_code=404, detail="Menu category not found.")

    item = MenuItem(
        tenant_id=tenant_id,
        category_id=cat.id,
        branch_id=payload.branch_id,
        name=payload.name.strip(),
        description=payload.description,
        image_url=payload.image_url,
        base_price_minor=payload.base_price_minor,
        dietary_type=payload.dietary_type.value,
        prep_time_minutes=payload.prep_time_minutes,
        kitchen_station=payload.kitchen_station.upper(),
        tax_rate_bps=payload.tax_rate_bps,
        is_available=payload.is_available,
    )
    db.add(item)
    db.flush()

    for v in payload.variants:
        db.add(
            MenuItemVariant(
                tenant_id=tenant_id,
                menu_item_id=item.id,
                name=v.name.strip(),
                price_delta_minor=v.price_delta_minor,
                is_default=v.is_default,
            )
        )
    for a in payload.addons:
        db.add(
            MenuItemAddon(
                tenant_id=tenant_id,
                menu_item_id=item.id,
                name=a.name.strip(),
                price_minor=a.price_minor,
            )
        )

    record_audit(
        db,
        action="MENU_ITEM_CREATED",
        entity_type="MenuItem",
        entity_id=item.id,
        ctx=ctx,
        after={"name": item.name, "base_price_minor": item.base_price_minor},
    )
    db.commit()
    return _serialize_menu_items(db, [item])[0]


@router.patch("/menu/items/{item_id}")
def update_menu_item(
    item_id: str,
    payload: MenuItemUpdateRequest,
    ctx: AuthContext = Depends(require_permissions("menu:write")),
    db: Session = Depends(get_db),
):
    tenant_id = ctx.assert_tenant_context()
    item = db.scalar(select(MenuItem).where(MenuItem.id == item_id, MenuItem.tenant_id == tenant_id))
    if not item:
        raise HTTPException(status_code=404, detail="Menu item not found.")
    updates = payload.model_dump(exclude_unset=True)
    if "dietary_type" in updates and isinstance(updates["dietary_type"], DietaryType):
        updates["dietary_type"] = updates["dietary_type"].value
    for k, v in updates.items():
        setattr(item, k, v)
    record_audit(db, action="MENU_ITEM_UPDATED", entity_type="MenuItem", entity_id=item.id, ctx=ctx, after=updates)
    db.commit()
    return _serialize_menu_items(db, [item])[0]


@router.delete("/menu/items/{item_id}")
def delete_menu_item(
    item_id: str,
    ctx: AuthContext = Depends(require_permissions("menu:write")),
    db: Session = Depends(get_db),
):
    tenant_id = ctx.assert_tenant_context()
    item = db.scalar(select(MenuItem).where(MenuItem.id == item_id, MenuItem.tenant_id == tenant_id))
    if not item:
        raise HTTPException(status_code=404, detail="Menu item not found.")
    item.is_active = False
    item.is_available = False
    record_audit(db, action="MENU_ITEM_DELETED", entity_type="MenuItem", entity_id=item.id, ctx=ctx, after={"name": item.name})
    db.commit()
    return {"id": item.id, "deleted": True}


@router.patch("/menu/items/{item_id}/availability")
def toggle_item_availability(
    item_id: str,
    payload: AvailabilityToggleRequest,
    ctx: AuthContext = Depends(get_current_context),
    db: Session = Depends(get_db),
):
    if not (ctx.has_permission("menu:write") or ctx.has_permission("kitchen:update")):
        raise HTTPException(status_code=403, detail="Only managers, admins, or kitchen staff can update item availability.")
    tenant_id = ctx.assert_tenant_context()
    item = db.scalar(select(MenuItem).where(MenuItem.id == item_id, MenuItem.tenant_id == tenant_id))
    if not item:
        raise HTTPException(status_code=404, detail="Menu item not found.")
    item.is_available = payload.is_available
    record_audit(
        db,
        action="MENU_ITEM_AVAILABILITY_CHANGED",
        entity_type="MenuItem",
        entity_id=item.id,
        ctx=ctx,
        after={"is_available": payload.is_available},
    )
    db.commit()
    return {"id": item.id, "is_available": item.is_available}


@router.post("/menu/items/{item_id}/photo")
async def upload_item_photo(
    item_id: str,
    file: UploadFile = File(...),
    ctx: AuthContext = Depends(require_permissions("menu:write")),
    db: Session = Depends(get_db),
):
    tenant_id = ctx.assert_tenant_context()
    item = db.scalar(select(MenuItem).where(MenuItem.id == item_id, MenuItem.tenant_id == tenant_id))
    if not item:
        raise HTTPException(status_code=404, detail="Menu item not found.")
    url = await save_uploaded_image(tenant_id, "menu", file)
    item.image_url = url
    db.commit()
    return {"image_url": url}


@router.get("/public/qr/{token}/menu")
def get_public_menu_by_qr(
    token: str,
    q: Optional[str] = Query(default=None),
    dietary_type: Optional[str] = Query(default=None),
    db: Session = Depends(get_db),
):
    qr = db.scalar(select(QrCode).where(QrCode.token == token, QrCode.is_active.is_(True)))
    if not qr:
        raise HTTPException(status_code=404, detail="Invalid QR code.")
    restaurant = db.scalar(select(Restaurant).where(Restaurant.tenant_id == qr.tenant_id, Restaurant.is_active.is_(True)))
    if not restaurant:
        raise HTTPException(status_code=404, detail="Restaurant unavailable.")

    cats = list(
        db.scalars(
            select(MenuCategory)
            .where(
                MenuCategory.tenant_id == qr.tenant_id,
                MenuCategory.is_active.is_(True),
                or_(MenuCategory.branch_id.is_(None), MenuCategory.branch_id == qr.branch_id),
            )
            .order_by(MenuCategory.sort_order.asc(), MenuCategory.name.asc())
        )
    )
    item_stmt = select(MenuItem).where(
        MenuItem.tenant_id == qr.tenant_id,
        MenuItem.is_active.is_(True),
        or_(MenuItem.branch_id.is_(None), MenuItem.branch_id == qr.branch_id),
    )
    if dietary_type:
        item_stmt = item_stmt.where(MenuItem.dietary_type == dietary_type.upper())
    items = list(db.scalars(item_stmt.order_by(MenuItem.name.asc())))
    if q:
        needle = q.strip().lower()
        items = [i for i in items if needle in i.name.lower() or (i.description and needle in i.description.lower())]

    serialized = _serialize_menu_items(db, items)
    by_cat: dict[str, list[dict]] = {c.id: [] for c in cats}
    for it in serialized:
        if it["category_id"] in by_cat:
            by_cat[it["category_id"]].append(it)

    return {
        "currency": restaurant.currency,
        "tax_inclusive": restaurant.tax_inclusive,
        "default_tax_rate_bps": restaurant.default_tax_rate_bps,
        "veg_filter_enabled": restaurant.veg_filter_enabled,
        "categories": [
            {
                "id": c.id,
                "name": c.name,
                "description": c.description,
                "items": by_cat.get(c.id, []),
            }
            for c in cats
            if by_cat.get(c.id) or not q
        ],
    }
