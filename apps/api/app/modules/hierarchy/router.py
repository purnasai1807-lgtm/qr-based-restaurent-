from __future__ import annotations

from typing import Any, Optional

from fastapi import APIRouter, Depends, HTTPException, status
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.audit import record_audit
from app.core.database import get_db, lock_query
from app.core.rbac import AuthContext, require_permissions
from app.core.security import generate_opaque_token
from app.core.subscriptions import enforce_branch_limit, enforce_table_limit
from app.core.websocket import hub
from app.models.dining import DiningSession, ServiceRequest
from app.models.enums import TableStatus, TableType
from app.models.restaurant import Branch, DiningTable, Floor, QrCode, Restaurant
from app.modules.hierarchy.state_machine import validate_table_transition

router = APIRouter(tags=["Branches, Floors & Tables"])


class BranchCreateRequest(BaseModel):
    name: str = Field(min_length=2, max_length=180)
    code: str = Field(min_length=2, max_length=40)
    address: Optional[str] = None
    phone: Optional[str] = Field(default=None, max_length=32)
    timezone: str = Field(default="Asia/Kolkata", max_length=64)
    delivery_fee_minor: int = Field(default=0, ge=0)
    operating_hours: Optional[dict[str, Any]] = None


class BranchUpdateRequest(BaseModel):
    name: Optional[str] = Field(default=None, min_length=2, max_length=180)
    address: Optional[str] = None
    phone: Optional[str] = None
    timezone: Optional[str] = None
    delivery_fee_minor: Optional[int] = Field(default=None, ge=0)
    operating_hours: Optional[dict[str, Any]] = None
    is_active: Optional[bool] = None
    is_accepting_orders: Optional[bool] = None


class FloorCreateRequest(BaseModel):
    name: str = Field(min_length=1, max_length=120)
    floor_number: int = Field(default=1)
    sort_order: int = Field(default=0)


class TableCreateRequest(BaseModel):
    code: str = Field(min_length=1, max_length=40)
    name: str = Field(min_length=1, max_length=120)
    capacity: int = Field(default=4, ge=1, le=50)
    table_type: TableType = TableType.STANDARD
    location_note: Optional[str] = Field(default=None, max_length=180)


class BulkTableCreateRequest(BaseModel):
    count: int = Field(ge=1, le=200)
    prefix: str = Field(default="T", min_length=1, max_length=16)
    start_number: int = Field(default=1, ge=1)
    capacity: int = Field(default=4, ge=1, le=50)
    table_type: TableType = TableType.STANDARD


class TableUpdateRequest(BaseModel):
    name: Optional[str] = Field(default=None, min_length=1, max_length=120)
    capacity: Optional[int] = Field(default=None, ge=1, le=50)
    table_type: Optional[TableType] = None
    location_note: Optional[str] = None
    floor_id: Optional[str] = None
    is_active: Optional[bool] = None


class TableTransitionRequest(BaseModel):
    target_status: TableStatus
    reason: Optional[str] = None


class AssignWaiterRequest(BaseModel):
    waiter_user_id: Optional[str] = None


class MergeTableRequest(BaseModel):
    target_table_id: Optional[str] = None  # None unmerges


def _create_qr_for_table(db: Session, table: DiningTable) -> QrCode:
    qr = QrCode(
        tenant_id=table.tenant_id,
        branch_id=table.branch_id,
        floor_id=table.floor_id,
        table_id=table.id,
        token=generate_opaque_token(32),
        is_active=True,
    )
    db.add(qr)
    return qr


@router.get("/branches")
def list_branches(
    ctx: AuthContext = Depends(require_permissions("branches:read")),
    db: Session = Depends(get_db),
):
    tenant_id = ctx.assert_tenant_context()
    stmt = select(Branch).where(Branch.tenant_id == tenant_id).order_by(Branch.created_at.asc())
    if ctx.allowed_branch_ids is not None:
        stmt = stmt.where(Branch.id.in_(ctx.allowed_branch_ids))
    branches = list(db.scalars(stmt))
    return [
        {
            "id": b.id,
            "name": b.name,
            "code": b.code,
            "address": b.address,
            "phone": b.phone,
            "timezone": b.timezone,
            "delivery_fee_minor": b.delivery_fee_minor,
            "operating_hours": b.operating_hours,
            "is_active": b.is_active,
            "is_accepting_orders": b.is_accepting_orders,
        }
        for b in branches
    ]


@router.post("/branches", status_code=status.HTTP_201_CREATED)
def create_branch(
    payload: BranchCreateRequest,
    ctx: AuthContext = Depends(require_permissions("branches:write")),
    db: Session = Depends(get_db),
):
    tenant_id = ctx.assert_tenant_context()
    enforce_branch_limit(db, tenant_id)
    restaurant = db.scalar(select(Restaurant).where(Restaurant.tenant_id == tenant_id))
    if not restaurant:
        raise HTTPException(status_code=404, detail="Restaurant profile not found.")

    code_norm = payload.code.strip().upper()
    if db.scalar(select(Branch).where(Branch.tenant_id == tenant_id, Branch.code == code_norm)):
        raise HTTPException(status_code=409, detail=f"Branch code '{code_norm}' already exists.")

    branch = Branch(
        tenant_id=tenant_id,
        restaurant_id=restaurant.id,
        name=payload.name.strip(),
        code=code_norm,
        address=payload.address,
        phone=payload.phone,
        timezone=payload.timezone,
        delivery_fee_minor=payload.delivery_fee_minor,
        operating_hours=payload.operating_hours or {"open": "09:00", "close": "23:00", "days": ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"]},
    )
    db.add(branch)
    db.flush()
    record_audit(db, action="BRANCH_CREATED", entity_type="Branch", entity_id=branch.id, ctx=ctx, after={"name": branch.name, "code": branch.code})
    db.commit()
    return {
        "id": branch.id,
        "name": branch.name,
        "code": branch.code,
        "address": branch.address,
        "phone": branch.phone,
        "timezone": branch.timezone,
        "delivery_fee_minor": branch.delivery_fee_minor,
        "is_active": branch.is_active,
        "is_accepting_orders": branch.is_accepting_orders,
    }


@router.patch("/branches/{branch_id}")
def update_branch(
    branch_id: str,
    payload: BranchUpdateRequest,
    ctx: AuthContext = Depends(require_permissions("branches:write")),
    db: Session = Depends(get_db),
):
    tenant_id = ctx.assert_tenant_context()
    ctx.assert_branch_access(branch_id)
    branch = db.scalar(select(Branch).where(Branch.id == branch_id, Branch.tenant_id == tenant_id))
    if not branch:
        raise HTTPException(status_code=404, detail="Branch not found.")
    updates = payload.model_dump(exclude_unset=True)
    for k, v in updates.items():
        setattr(branch, k, v)
    record_audit(db, action="BRANCH_UPDATED", entity_type="Branch", entity_id=branch.id, ctx=ctx, after=updates)
    db.commit()
    return {
        "id": branch.id,
        "name": branch.name,
        "code": branch.code,
        "is_active": branch.is_active,
        "is_accepting_orders": branch.is_accepting_orders,
    }


@router.get("/branches/{branch_id}/floors")
def list_floors(
    branch_id: str,
    ctx: AuthContext = Depends(require_permissions("floors:read")),
    db: Session = Depends(get_db),
):
    tenant_id = ctx.assert_tenant_context()
    ctx.assert_branch_access(branch_id)
    branch = db.scalar(select(Branch).where(Branch.id == branch_id, Branch.tenant_id == tenant_id))
    if not branch:
        raise HTTPException(status_code=404, detail="Branch not found.")
    floors = list(
        db.scalars(
            select(Floor)
            .where(Floor.tenant_id == tenant_id, Floor.branch_id == branch_id)
            .order_by(Floor.sort_order.asc(), Floor.floor_number.asc())
        )
    )
    return [
        {
            "id": f.id,
            "branch_id": f.branch_id,
            "name": f.name,
            "floor_number": f.floor_number,
            "sort_order": f.sort_order,
            "is_active": f.is_active,
        }
        for f in floors
    ]


@router.post("/branches/{branch_id}/floors", status_code=status.HTTP_201_CREATED)
def create_floor(
    branch_id: str,
    payload: FloorCreateRequest,
    ctx: AuthContext = Depends(require_permissions("floors:write")),
    db: Session = Depends(get_db),
):
    tenant_id = ctx.assert_tenant_context()
    ctx.assert_branch_access(branch_id)
    branch = db.scalar(select(Branch).where(Branch.id == branch_id, Branch.tenant_id == tenant_id))
    if not branch:
        raise HTTPException(status_code=404, detail="Branch not found.")
    if db.scalar(select(Floor).where(Floor.branch_id == branch_id, Floor.name == payload.name.strip())):
        raise HTTPException(status_code=409, detail=f"Floor '{payload.name}' already exists in this branch.")
    floor = Floor(
        tenant_id=tenant_id,
        branch_id=branch_id,
        name=payload.name.strip(),
        floor_number=payload.floor_number,
        sort_order=payload.sort_order,
    )
    db.add(floor)
    db.flush()
    record_audit(db, action="FLOOR_CREATED", entity_type="Floor", entity_id=floor.id, ctx=ctx, after={"name": floor.name})
    db.commit()
    return {
        "id": floor.id,
        "branch_id": floor.branch_id,
        "name": floor.name,
        "floor_number": floor.floor_number,
        "sort_order": floor.sort_order,
        "is_active": floor.is_active,
    }


@router.get("/floors/{floor_id}/tables")
def list_floor_tables(
    floor_id: str,
    ctx: AuthContext = Depends(require_permissions("tables:read")),
    db: Session = Depends(get_db),
):
    tenant_id = ctx.assert_tenant_context()
    floor = db.scalar(select(Floor).where(Floor.id == floor_id, Floor.tenant_id == tenant_id))
    if not floor:
        raise HTTPException(status_code=404, detail="Floor not found.")
    ctx.assert_branch_access(floor.branch_id)
    tables = list(
        db.scalars(
            select(DiningTable)
            .where(DiningTable.tenant_id == tenant_id, DiningTable.floor_id == floor_id)
            .order_by(DiningTable.code.asc())
        )
    )
    qrs = {
        q.table_id: q
        for q in db.scalars(
            select(QrCode).where(QrCode.floor_id == floor_id, QrCode.is_active.is_(True))
        )
    }
    return [
        {
            "id": t.id,
            "branch_id": t.branch_id,
            "floor_id": t.floor_id,
            "code": t.code,
            "name": t.name,
            "capacity": t.capacity,
            "table_type": t.table_type,
            "location_note": t.location_note,
            "status": t.status,
            "assigned_waiter_id": t.assigned_waiter_id,
            "merged_into_table_id": t.merged_into_table_id,
            "is_active": t.is_active,
            "qr_token": qrs[t.id].token if t.id in qrs else None,
            "qr_id": qrs[t.id].id if t.id in qrs else None,
        }
        for t in tables
    ]


@router.post("/floors/{floor_id}/tables", status_code=status.HTTP_201_CREATED)
def create_table(
    floor_id: str,
    payload: TableCreateRequest,
    ctx: AuthContext = Depends(require_permissions("tables:write")),
    db: Session = Depends(get_db),
):
    tenant_id = ctx.assert_tenant_context()
    floor = db.scalar(select(Floor).where(Floor.id == floor_id, Floor.tenant_id == tenant_id))
    if not floor:
        raise HTTPException(status_code=404, detail="Floor not found.")
    ctx.assert_branch_access(floor.branch_id)
    enforce_table_limit(db, tenant_id, adding=1)

    code_norm = payload.code.strip().upper()
    if db.scalar(select(DiningTable).where(DiningTable.floor_id == floor_id, DiningTable.code == code_norm)):
        raise HTTPException(status_code=409, detail=f"Table code '{code_norm}' already exists on this floor.")

    table = DiningTable(
        tenant_id=tenant_id,
        branch_id=floor.branch_id,
        floor_id=floor.id,
        code=code_norm,
        name=payload.name.strip(),
        capacity=payload.capacity,
        table_type=payload.table_type.value,
        location_note=payload.location_note,
        status=TableStatus.AVAILABLE.value,
    )
    db.add(table)
    db.flush()
    qr = _create_qr_for_table(db, table)
    db.flush()
    record_audit(db, action="TABLE_CREATED", entity_type="DiningTable", entity_id=table.id, ctx=ctx, after={"code": table.code, "capacity": table.capacity})
    db.commit()
    return {
        "id": table.id,
        "branch_id": table.branch_id,
        "floor_id": table.floor_id,
        "code": table.code,
        "name": table.name,
        "capacity": table.capacity,
        "table_type": table.table_type,
        "status": table.status,
        "qr_id": qr.id,
        "qr_token": qr.token,
    }


@router.post("/floors/{floor_id}/tables/bulk", status_code=status.HTTP_201_CREATED)
def bulk_create_tables(
    floor_id: str,
    payload: BulkTableCreateRequest,
    ctx: AuthContext = Depends(require_permissions("tables:write")),
    db: Session = Depends(get_db),
):
    tenant_id = ctx.assert_tenant_context()
    floor = db.scalar(select(Floor).where(Floor.id == floor_id, Floor.tenant_id == tenant_id))
    if not floor:
        raise HTTPException(status_code=404, detail="Floor not found.")
    ctx.assert_branch_access(floor.branch_id)
    enforce_table_limit(db, tenant_id, adding=payload.count)

    existing_codes = set(
        db.scalars(select(DiningTable.code).where(DiningTable.floor_id == floor_id))
    )
    created = []
    num = payload.start_number
    for _ in range(payload.count):
        while f"{payload.prefix.upper()}{num}" in existing_codes:
            num += 1
        code = f"{payload.prefix.upper()}{num}"
        existing_codes.add(code)
        table = DiningTable(
            tenant_id=tenant_id,
            branch_id=floor.branch_id,
            floor_id=floor.id,
            code=code,
            name=f"Table {num}",
            capacity=payload.capacity,
            table_type=payload.table_type.value,
            status=TableStatus.AVAILABLE.value,
        )
        db.add(table)
        db.flush()
        qr = _create_qr_for_table(db, table)
        db.flush()
        created.append(
            {
                "id": table.id,
                "code": table.code,
                "name": table.name,
                "capacity": table.capacity,
                "status": table.status,
                "qr_id": qr.id,
                "qr_token": qr.token,
            }
        )
        num += 1

    record_audit(
        db,
        action="TABLES_BULK_CREATED",
        entity_type="Floor",
        entity_id=floor.id,
        ctx=ctx,
        after={"count": len(created), "floor_name": floor.name},
    )
    db.commit()
    return {"floor_id": floor.id, "created_count": len(created), "tables": created}


@router.patch("/tables/{table_id}")
def update_table(
    table_id: str,
    payload: TableUpdateRequest,
    ctx: AuthContext = Depends(require_permissions("tables:write")),
    db: Session = Depends(get_db),
):
    tenant_id = ctx.assert_tenant_context()
    table = db.scalar(select(DiningTable).where(DiningTable.id == table_id, DiningTable.tenant_id == tenant_id))
    if not table:
        raise HTTPException(status_code=404, detail="Table not found.")
    ctx.assert_branch_access(table.branch_id)
    updates = payload.model_dump(exclude_unset=True)
    if "floor_id" in updates and updates["floor_id"]:
        target_floor = db.scalar(
            select(Floor).where(
                Floor.id == updates["floor_id"],
                Floor.tenant_id == tenant_id,
                Floor.branch_id == table.branch_id,
            )
        )
        if not target_floor:
            raise HTTPException(status_code=404, detail="Target floor not found in this branch.")
    if "table_type" in updates and isinstance(updates["table_type"], TableType):
        updates["table_type"] = updates["table_type"].value
    for k, v in updates.items():
        setattr(table, k, v)
    table.version += 1
    record_audit(db, action="TABLE_UPDATED", entity_type="DiningTable", entity_id=table.id, ctx=ctx, after=updates)
    db.commit()
    return {"id": table.id, "code": table.code, "name": table.name, "capacity": table.capacity, "is_active": table.is_active, "floor_id": table.floor_id}


@router.post("/tables/{table_id}/transition")
def transition_table_status(
    table_id: str,
    payload: TableTransitionRequest,
    ctx: AuthContext = Depends(require_permissions("tables:transition")),
    db: Session = Depends(get_db),
):
    tenant_id = ctx.assert_tenant_context()
    table = db.scalar(
        lock_query(select(DiningTable).where(DiningTable.id == table_id, DiningTable.tenant_id == tenant_id), db)
    )
    if not table:
        raise HTTPException(status_code=404, detail="Table not found.")
    ctx.assert_branch_access(table.branch_id)

    target = payload.target_status.value
    # Guard: cannot mark OUT_OF_SERVICE or AVAILABLE while an active dining session is still open
    if target in (TableStatus.OUT_OF_SERVICE.value, TableStatus.AVAILABLE.value):
        active_session = db.scalar(
            select(DiningSession).where(
                DiningSession.table_id == table.id,
                DiningSession.status.in_(["ACTIVE", "BILL_REQUESTED", "PAYMENT_PENDING"]),
            )
        )
        if active_session:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail="Cannot change table to this status while a dining session is active. Close the session first.",
            )

    validate_table_transition(table.status, target)
    old_status = table.status
    table.status = target
    table.version += 1
    record_audit(
        db,
        action="TABLE_STATUS_CHANGED",
        entity_type="DiningTable",
        entity_id=table.id,
        ctx=ctx,
        before={"status": old_status},
        after={"status": target, "reason": payload.reason},
    )
    db.commit()
    hub.emit_branch_event(
        tenant_id,
        table.branch_id,
        ["floor", "waiter", "pos"],
        "table.status_changed",
        {"table_id": table.id, "code": table.code, "old_status": old_status, "status": target},
    )
    return {"id": table.id, "code": table.code, "status": table.status, "version": table.version}


@router.post("/tables/{table_id}/assign-waiter")
def assign_waiter(
    table_id: str,
    payload: AssignWaiterRequest,
    ctx: AuthContext = Depends(require_permissions("tables:write")),
    db: Session = Depends(get_db),
):
    tenant_id = ctx.assert_tenant_context()
    table = db.scalar(select(DiningTable).where(DiningTable.id == table_id, DiningTable.tenant_id == tenant_id))
    if not table:
        raise HTTPException(status_code=404, detail="Table not found.")
    ctx.assert_branch_access(table.branch_id)
    table.assigned_waiter_id = payload.waiter_user_id
    record_audit(db, action="TABLE_WAITER_ASSIGNED", entity_type="DiningTable", entity_id=table.id, ctx=ctx, after={"waiter_user_id": payload.waiter_user_id})
    db.commit()
    return {"id": table.id, "assigned_waiter_id": table.assigned_waiter_id}


@router.post("/tables/{table_id}/merge")
def merge_table(
    table_id: str,
    payload: MergeTableRequest,
    ctx: AuthContext = Depends(require_permissions("tables:write")),
    db: Session = Depends(get_db),
):
    tenant_id = ctx.assert_tenant_context()
    table = db.scalar(select(DiningTable).where(DiningTable.id == table_id, DiningTable.tenant_id == tenant_id))
    if not table:
        raise HTTPException(status_code=404, detail="Table not found.")
    ctx.assert_branch_access(table.branch_id)
    if payload.target_table_id:
        if payload.target_table_id == table.id:
            raise HTTPException(status_code=400, detail="A table cannot be merged into itself.")
        target = db.scalar(
            select(DiningTable).where(
                DiningTable.id == payload.target_table_id,
                DiningTable.tenant_id == tenant_id,
                DiningTable.branch_id == table.branch_id,
            )
        )
        if not target:
            raise HTTPException(status_code=404, detail="Target table not found in this branch.")
    table.merged_into_table_id = payload.target_table_id
    record_audit(db, action="TABLE_MERGED", entity_type="DiningTable", entity_id=table.id, ctx=ctx, after={"merged_into_table_id": payload.target_table_id})
    db.commit()
    return {"id": table.id, "merged_into_table_id": table.merged_into_table_id}


@router.get("/branches/{branch_id}/floor-board")
def get_floor_board(
    branch_id: str,
    ctx: AuthContext = Depends(require_permissions("tables:read")),
    db: Session = Depends(get_db),
):
    tenant_id = ctx.assert_tenant_context()
    ctx.assert_branch_access(branch_id)
    branch = db.scalar(select(Branch).where(Branch.id == branch_id, Branch.tenant_id == tenant_id))
    if not branch:
        raise HTTPException(status_code=404, detail="Branch not found.")

    floors = list(
        db.scalars(
            select(Floor)
            .where(Floor.tenant_id == tenant_id, Floor.branch_id == branch_id, Floor.is_active.is_(True))
            .order_by(Floor.sort_order.asc(), Floor.floor_number.asc())
        )
    )
    tables = list(
        db.scalars(
            select(DiningTable)
            .where(DiningTable.tenant_id == tenant_id, DiningTable.branch_id == branch_id)
            .order_by(DiningTable.code.asc())
        )
    )
    active_sessions = {
        s.table_id: s
        for s in db.scalars(
            select(DiningSession).where(
                DiningSession.tenant_id == tenant_id,
                DiningSession.branch_id == branch_id,
                DiningSession.status.in_(["ACTIVE", "BILL_REQUESTED", "PAYMENT_PENDING"]),
            )
        )
    }
    open_requests_by_table: dict[str, int] = {}
    for sr in db.scalars(
        select(ServiceRequest).where(
            ServiceRequest.tenant_id == tenant_id,
            ServiceRequest.branch_id == branch_id,
            ServiceRequest.status.in_(["OPEN", "ACKNOWLEDGED"]),
        )
    ):
        open_requests_by_table[sr.table_id] = open_requests_by_table.get(sr.table_id, 0) + 1

    qrs = {
        q.table_id: q.token
        for q in db.scalars(select(QrCode).where(QrCode.branch_id == branch_id, QrCode.is_active.is_(True)))
    }

    tables_by_floor: dict[str, list[dict[str, Any]]] = {f.id: [] for f in floors}
    for t in tables:
        sess = active_sessions.get(t.id)
        tables_by_floor.setdefault(t.floor_id, []).append(
            {
                "id": t.id,
                "code": t.code,
                "name": t.name,
                "capacity": t.capacity,
                "table_type": t.table_type,
                "status": t.status,
                "is_active": t.is_active,
                "assigned_waiter_id": t.assigned_waiter_id,
                "merged_into_table_id": t.merged_into_table_id,
                "qr_token": qrs.get(t.id),
                "open_service_requests": open_requests_by_table.get(t.id, 0),
                "active_session": {
                    "id": sess.id,
                    "guest_count": sess.guest_count,
                    "join_pin": sess.join_pin,
                    "status": sess.status,
                    "started_at": sess.started_at,
                }
                if sess
                else None,
            }
        )

    return {
        "branch": {"id": branch.id, "name": branch.name, "code": branch.code},
        "floors": [
            {
                "id": f.id,
                "name": f.name,
                "floor_number": f.floor_number,
                "tables": tables_by_floor.get(f.id, []),
            }
            for f in floors
        ],
    }
