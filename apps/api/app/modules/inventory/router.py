from __future__ import annotations

from datetime import date, datetime, timezone
from decimal import Decimal
import secrets
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException, Query, status
from pydantic import BaseModel, Field
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.core.audit import record_audit
from app.core.database import get_db, lock_query
from app.core.rbac import AuthContext, require_permissions
from app.models.business import Ingredient, PurchaseOrder, PurchaseOrderItem, Recipe, StockMovement, Supplier
from app.models.enums import PurchaseOrderStatus, StockMovementType
from app.models.menu_orders import MenuItem

router = APIRouter(prefix="/inventory", tags=["Inventory & Procurement"])


class IngredientCreateRequest(BaseModel):
    branch_id: str
    name: str = Field(min_length=1, max_length=160)
    sku: Optional[str] = Field(default=None, max_length=64)
    unit: str = Field(default="kg", max_length=24)
    initial_stock: Decimal = Field(default=Decimal("0.000"), ge=Decimal("0"))
    low_stock_threshold: Decimal = Field(default=Decimal("5.000"), ge=Decimal("0"))
    unit_cost_minor: int = Field(default=0, ge=0)
    expiry_date: Optional[date] = None


class StockAdjustRequest(BaseModel):
    movement_type: StockMovementType
    quantity_delta: Decimal  # positive for addition, negative for wastage/consumption
    reason: str = Field(min_length=2, max_length=240)
    unit_cost_minor: Optional[int] = Field(default=None, ge=0)


class RecipeUpsertRequest(BaseModel):
    menu_item_id: str
    ingredient_id: str
    quantity_required: Decimal = Field(gt=Decimal("0"))


class SupplierCreateRequest(BaseModel):
    name: str = Field(min_length=2, max_length=180)
    contact_name: Optional[str] = None
    phone: Optional[str] = None
    email: Optional[str] = None
    address: Optional[str] = None
    gstin: Optional[str] = None


class POItemInput(BaseModel):
    ingredient_id: str
    quantity_ordered: Decimal = Field(gt=Decimal("0"))
    unit_cost_minor: int = Field(ge=0)


class PurchaseOrderCreateRequest(BaseModel):
    branch_id: str
    supplier_id: str
    items: list[POItemInput] = Field(min_length=1)


@router.get("/ingredients")
def list_ingredients(
    branch_id: Optional[str] = Query(default=None),
    low_stock_only: bool = Query(default=False),
    ctx: AuthContext = Depends(require_permissions("inventory:read")),
    db: Session = Depends(get_db),
):
    tenant_id = ctx.assert_tenant_context()
    stmt = select(Ingredient).where(Ingredient.tenant_id == tenant_id, Ingredient.is_active.is_(True))
    if branch_id:
        ctx.assert_branch_access(branch_id)
        stmt = stmt.where(Ingredient.branch_id == branch_id)
    elif ctx.allowed_branch_ids is not None:
        stmt = stmt.where(Ingredient.branch_id.in_(ctx.allowed_branch_ids))
    if low_stock_only:
        stmt = stmt.where(Ingredient.current_stock <= Ingredient.low_stock_threshold)

    items = list(db.scalars(stmt.order_by(Ingredient.name.asc())))
    recipe_count = db.scalar(select(func.count(Recipe.id)).where(Recipe.tenant_id == tenant_id)) or 0
    total_valuation_minor = sum(int(Decimal(i.current_stock) * i.unit_cost_minor) for i in items if i.current_stock > 0)

    return {
        "recipes_configured_count": recipe_count,
        "recipe_accuracy_note": (
            f"{recipe_count} recipe ingredient link(s) configured for automatic order deduction."
            if recipe_count > 0
            else "No menu recipes configured yet; stock reflects manual purchases and adjustments only."
        ),
        "total_stock_valuation_minor": total_valuation_minor,
        "ingredients": [
            {
                "id": i.id,
                "branch_id": i.branch_id,
                "name": i.name,
                "sku": i.sku,
                "unit": i.unit,
                "current_stock": str(i.current_stock),
                "low_stock_threshold": str(i.low_stock_threshold),
                "is_low_stock": i.current_stock <= i.low_stock_threshold,
                "unit_cost_minor": i.unit_cost_minor,
                "valuation_minor": int(Decimal(i.current_stock) * i.unit_cost_minor) if i.current_stock > 0 else 0,
                "expiry_date": i.expiry_date,
            }
            for i in items
        ],
    }


@router.post("/ingredients", status_code=status.HTTP_201_CREATED)
def create_ingredient(
    payload: IngredientCreateRequest,
    ctx: AuthContext = Depends(require_permissions("inventory:write")),
    db: Session = Depends(get_db),
):
    tenant_id = ctx.assert_tenant_context()
    ctx.assert_branch_access(payload.branch_id)
    ing = Ingredient(
        tenant_id=tenant_id,
        branch_id=payload.branch_id,
        name=payload.name.strip(),
        sku=payload.sku,
        unit=payload.unit,
        current_stock=payload.initial_stock,
        low_stock_threshold=payload.low_stock_threshold,
        unit_cost_minor=payload.unit_cost_minor,
        expiry_date=payload.expiry_date,
    )
    db.add(ing)
    db.flush()
    if payload.initial_stock > 0:
        db.add(
            StockMovement(
                tenant_id=tenant_id,
                branch_id=payload.branch_id,
                ingredient_id=ing.id,
                movement_type=StockMovementType.ADJUSTMENT.value,
                quantity_delta=payload.initial_stock,
                unit_cost_minor=payload.unit_cost_minor,
                reason="Initial opening stock",
                performed_by_user_id=ctx.user.id,
            )
        )
    record_audit(db, action="INGREDIENT_CREATED", entity_type="Ingredient", entity_id=ing.id, ctx=ctx, after={"name": ing.name})
    db.commit()
    return {
        "id": ing.id,
        "name": ing.name,
        "unit": ing.unit,
        "current_stock": str(ing.current_stock),
        "low_stock_threshold": str(ing.low_stock_threshold),
        "unit_cost_minor": ing.unit_cost_minor,
    }


@router.post("/ingredients/{ingredient_id}/adjust")
def adjust_stock(
    ingredient_id: str,
    payload: StockAdjustRequest,
    ctx: AuthContext = Depends(require_permissions("inventory:write")),
    db: Session = Depends(get_db),
):
    tenant_id = ctx.assert_tenant_context()
    ing = db.scalar(lock_query(select(Ingredient).where(Ingredient.id == ingredient_id, Ingredient.tenant_id == tenant_id), db))
    if not ing:
        raise HTTPException(status_code=404, detail="Ingredient not found.")
    ctx.assert_branch_access(ing.branch_id)

    delta = payload.quantity_delta
    if payload.movement_type == StockMovementType.WASTAGE and delta > 0:
        delta = -delta

    before_stock = str(ing.current_stock)
    ing.current_stock = Decimal(ing.current_stock) + delta
    if payload.unit_cost_minor is not None:
        ing.unit_cost_minor = payload.unit_cost_minor

    movement = StockMovement(
        tenant_id=tenant_id,
        branch_id=ing.branch_id,
        ingredient_id=ing.id,
        movement_type=payload.movement_type.value,
        quantity_delta=delta,
        unit_cost_minor=ing.unit_cost_minor,
        reason=payload.reason,
        performed_by_user_id=ctx.user.id,
    )
    db.add(movement)
    record_audit(
        db,
        action="INVENTORY_ADJUSTED",
        entity_type="Ingredient",
        entity_id=ing.id,
        ctx=ctx,
        before={"current_stock": before_stock},
        after={"current_stock": str(ing.current_stock), "delta": str(delta), "type": payload.movement_type.value},
    )
    db.commit()
    return {
        "ingredient_id": ing.id,
        "current_stock": str(ing.current_stock),
        "is_low_stock": ing.current_stock <= ing.low_stock_threshold,
        "movement_id": movement.id,
    }


@router.get("/movements")
def list_stock_movements(
    branch_id: Optional[str] = Query(default=None),
    ingredient_id: Optional[str] = Query(default=None),
    ctx: AuthContext = Depends(require_permissions("inventory:read")),
    db: Session = Depends(get_db),
):
    tenant_id = ctx.assert_tenant_context()
    stmt = select(StockMovement).where(StockMovement.tenant_id == tenant_id).order_by(StockMovement.created_at.desc())
    if branch_id:
        ctx.assert_branch_access(branch_id)
        stmt = stmt.where(StockMovement.branch_id == branch_id)
    if ingredient_id:
        stmt = stmt.where(StockMovement.ingredient_id == ingredient_id)
    rows = list(db.scalars(stmt.limit(100)))
    ings = {i.id: i.name for i in db.scalars(select(Ingredient).where(Ingredient.tenant_id == tenant_id))}
    return [
        {
            "id": m.id,
            "ingredient_id": m.ingredient_id,
            "ingredient_name": ings.get(m.ingredient_id, ""),
            "movement_type": m.movement_type,
            "quantity_delta": str(m.quantity_delta),
            "unit_cost_minor": m.unit_cost_minor,
            "reason": m.reason,
            "reference_type": m.reference_type,
            "created_at": m.created_at,
        }
        for m in rows
    ]


@router.get("/recipes")
def list_recipes(
    ctx: AuthContext = Depends(require_permissions("inventory:read")),
    db: Session = Depends(get_db),
):
    tenant_id = ctx.assert_tenant_context()
    rows = list(db.scalars(select(Recipe).where(Recipe.tenant_id == tenant_id)))
    items = {m.id: m.name for m in db.scalars(select(MenuItem).where(MenuItem.tenant_id == tenant_id))}
    ings = {i.id: (i.name, i.unit) for i in db.scalars(select(Ingredient).where(Ingredient.tenant_id == tenant_id))}
    return [
        {
            "id": r.id,
            "menu_item_id": r.menu_item_id,
            "menu_item_name": items.get(r.menu_item_id, ""),
            "ingredient_id": r.ingredient_id,
            "ingredient_name": ings.get(r.ingredient_id, ("", ""))[0],
            "unit": ings.get(r.ingredient_id, ("", ""))[1],
            "quantity_required": str(r.quantity_required),
        }
        for r in rows
    ]


@router.post("/recipes", status_code=status.HTTP_201_CREATED)
def upsert_recipe(
    payload: RecipeUpsertRequest,
    ctx: AuthContext = Depends(require_permissions("inventory:write")),
    db: Session = Depends(get_db),
):
    tenant_id = ctx.assert_tenant_context()
    mi = db.scalar(select(MenuItem).where(MenuItem.id == payload.menu_item_id, MenuItem.tenant_id == tenant_id))
    ing = db.scalar(select(Ingredient).where(Ingredient.id == payload.ingredient_id, Ingredient.tenant_id == tenant_id))
    if not mi or not ing:
        raise HTTPException(status_code=404, detail="Menu item or ingredient not found.")
    existing = db.scalar(
        select(Recipe).where(Recipe.menu_item_id == mi.id, Recipe.ingredient_id == ing.id, Recipe.tenant_id == tenant_id)
    )
    if existing:
        existing.quantity_required = payload.quantity_required
        rec = existing
    else:
        rec = Recipe(
            tenant_id=tenant_id,
            menu_item_id=mi.id,
            ingredient_id=ing.id,
            quantity_required=payload.quantity_required,
        )
        db.add(rec)
    db.commit()
    return {"id": rec.id, "menu_item_id": mi.id, "ingredient_id": ing.id, "quantity_required": str(rec.quantity_required)}


@router.get("/suppliers")
def list_suppliers(
    ctx: AuthContext = Depends(require_permissions("inventory:read")),
    db: Session = Depends(get_db),
):
    tenant_id = ctx.assert_tenant_context()
    rows = list(db.scalars(select(Supplier).where(Supplier.tenant_id == tenant_id, Supplier.is_active.is_(True)).order_by(Supplier.name.asc())))
    return [
        {"id": s.id, "name": s.name, "contact_name": s.contact_name, "phone": s.phone, "email": s.email, "gstin": s.gstin}
        for s in rows
    ]


@router.post("/suppliers", status_code=status.HTTP_201_CREATED)
def create_supplier(
    payload: SupplierCreateRequest,
    ctx: AuthContext = Depends(require_permissions("inventory:write")),
    db: Session = Depends(get_db),
):
    tenant_id = ctx.assert_tenant_context()
    sup = Supplier(tenant_id=tenant_id, **payload.model_dump())
    db.add(sup)
    db.commit()
    return {"id": sup.id, "name": sup.name, "phone": sup.phone, "email": sup.email}


@router.get("/purchase-orders")
def list_purchase_orders(
    branch_id: Optional[str] = Query(default=None),
    ctx: AuthContext = Depends(require_permissions("inventory:read")),
    db: Session = Depends(get_db),
):
    tenant_id = ctx.assert_tenant_context()
    stmt = select(PurchaseOrder).where(PurchaseOrder.tenant_id == tenant_id).order_by(PurchaseOrder.created_at.desc())
    if branch_id:
        ctx.assert_branch_access(branch_id)
        stmt = stmt.where(PurchaseOrder.branch_id == branch_id)
    pos = list(db.scalars(stmt.limit(50)))
    sups = {s.id: s.name for s in db.scalars(select(Supplier).where(Supplier.tenant_id == tenant_id))}
    return [
        {
            "id": po.id,
            "po_number": po.po_number,
            "branch_id": po.branch_id,
            "supplier_id": po.supplier_id,
            "supplier_name": sups.get(po.supplier_id, ""),
            "status": po.status,
            "total_minor": po.total_minor,
            "ordered_at": po.ordered_at,
            "received_at": po.received_at,
        }
        for po in pos
    ]


@router.post("/purchase-orders", status_code=status.HTTP_201_CREATED)
def create_purchase_order(
    payload: PurchaseOrderCreateRequest,
    ctx: AuthContext = Depends(require_permissions("inventory:write")),
    db: Session = Depends(get_db),
):
    tenant_id = ctx.assert_tenant_context()
    ctx.assert_branch_access(payload.branch_id)
    sup = db.scalar(select(Supplier).where(Supplier.id == payload.supplier_id, Supplier.tenant_id == tenant_id))
    if not sup:
        raise HTTPException(status_code=404, detail="Supplier not found.")

    count = db.scalar(select(func.count(PurchaseOrder.id)).where(PurchaseOrder.tenant_id == tenant_id)) or 0
    total_minor = sum(int(Decimal(it.quantity_ordered) * it.unit_cost_minor) for it in payload.items)
    po = PurchaseOrder(
        tenant_id=tenant_id,
        branch_id=payload.branch_id,
        supplier_id=sup.id,
        po_number=f"PO-{count + 1001}-{secrets.token_hex(2).upper()}",
        status=PurchaseOrderStatus.ORDERED.value,
        total_minor=total_minor,
        ordered_at=datetime.now(timezone.utc),
        created_by_user_id=ctx.user.id,
    )
    db.add(po)
    db.flush()
    for it in payload.items:
        ing = db.scalar(select(Ingredient).where(Ingredient.id == it.ingredient_id, Ingredient.tenant_id == tenant_id))
        if not ing:
            raise HTTPException(status_code=404, detail=f"Ingredient {it.ingredient_id} not found.")
        db.add(
            PurchaseOrderItem(
                tenant_id=tenant_id,
                purchase_order_id=po.id,
                ingredient_id=ing.id,
                quantity_ordered=it.quantity_ordered,
                unit_cost_minor=it.unit_cost_minor,
            )
        )
    record_audit(db, action="PURCHASE_ORDER_CREATED", entity_type="PurchaseOrder", entity_id=po.id, ctx=ctx, after={"po_number": po.po_number, "total_minor": total_minor})
    db.commit()
    return {"id": po.id, "po_number": po.po_number, "status": po.status, "total_minor": po.total_minor}


@router.post("/purchase-orders/{po_id}/receive")
def receive_purchase_order(
    po_id: str,
    ctx: AuthContext = Depends(require_permissions("inventory:write")),
    db: Session = Depends(get_db),
):
    tenant_id = ctx.assert_tenant_context()
    po = db.scalar(lock_query(select(PurchaseOrder).where(PurchaseOrder.id == po_id, PurchaseOrder.tenant_id == tenant_id), db))
    if not po:
        raise HTTPException(status_code=404, detail="Purchase order not found.")
    ctx.assert_branch_access(po.branch_id)
    if po.status == PurchaseOrderStatus.RECEIVED.value:
        raise HTTPException(status_code=409, detail="Purchase order has already been received.")

    items = list(db.scalars(select(PurchaseOrderItem).where(PurchaseOrderItem.purchase_order_id == po.id)))
    for item in items:
        ing = db.scalar(lock_query(select(Ingredient).where(Ingredient.id == item.ingredient_id), db))
        if ing:
            ing.current_stock = Decimal(ing.current_stock) + Decimal(item.quantity_ordered)
            ing.unit_cost_minor = item.unit_cost_minor
            item.quantity_received = item.quantity_ordered
            db.add(
                StockMovement(
                    tenant_id=tenant_id,
                    branch_id=po.branch_id,
                    ingredient_id=ing.id,
                    movement_type=StockMovementType.PURCHASE.value,
                    quantity_delta=item.quantity_ordered,
                    unit_cost_minor=item.unit_cost_minor,
                    reference_type="PURCHASE_ORDER",
                    reference_id=po.id,
                    reason=f"Goods received from {po.po_number}",
                    performed_by_user_id=ctx.user.id,
                )
            )
    po.status = PurchaseOrderStatus.RECEIVED.value
    po.received_at = datetime.now(timezone.utc)
    record_audit(db, action="PURCHASE_ORDER_RECEIVED", entity_type="PurchaseOrder", entity_id=po.id, ctx=ctx)
    db.commit()
    return {"id": po.id, "po_number": po.po_number, "status": po.status}
