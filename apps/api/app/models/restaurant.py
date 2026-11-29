from __future__ import annotations

from datetime import datetime
from typing import Any, Optional

from sqlalchemy import BigInteger, Boolean, DateTime, ForeignKey, Index, Integer, String, Text, UniqueConstraint, text
from sqlalchemy.orm import Mapped, mapped_column

from app.core.database import Base
from app.models.base_types import JSONType, TimestampMixin, new_uuid


class Restaurant(Base, TimestampMixin):
    __tablename__ = "restaurants"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_uuid)
    tenant_id: Mapped[str] = mapped_column(String(36), ForeignKey("tenants.id", ondelete="CASCADE"), unique=True, nullable=False, index=True)
    name: Mapped[str] = mapped_column(String(180), nullable=False)
    legal_name: Mapped[Optional[str]] = mapped_column(String(220), nullable=True)
    logo_url: Mapped[Optional[str]] = mapped_column(String(500), nullable=True)
    brand_primary_color: Mapped[str] = mapped_column(String(16), default="#0F766E", nullable=False)
    brand_accent_color: Mapped[str] = mapped_column(String(16), default="#F59E0B", nullable=False)
    contact_email: Mapped[Optional[str]] = mapped_column(String(255), nullable=True)
    contact_phone: Mapped[Optional[str]] = mapped_column(String(32), nullable=True)
    address: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    timezone: Mapped[str] = mapped_column(String(64), default="Asia/Kolkata", nullable=False)
    currency: Mapped[str] = mapped_column(String(8), default="INR", nullable=False)
    language: Mapped[str] = mapped_column(String(16), default="en", nullable=False)
    gstin: Mapped[Optional[str]] = mapped_column(String(32), nullable=True)
    tax_inclusive: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    default_tax_rate_bps: Mapped[int] = mapped_column(Integer, default=500, nullable=False)  # 500 = 5.00%
    service_charge_bps: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    enabled_order_types: Mapped[list[str]] = mapped_column(JSONType, default=lambda: ["DINE_IN"], nullable=False)
    enabled_payment_methods: Mapped[list[str]] = mapped_column(JSONType, default=lambda: ["UPI", "CARD", "CASH"], nullable=False)
    reservation_policy: Mapped[dict[str, Any]] = mapped_column(
        JSONType,
        default=lambda: {
            "default_duration_minutes": 90,
            "cleaning_buffer_minutes": 15,
            "walk_in_buffer_before_reservation_minutes": 60,
            "no_show_grace_minutes": 20,
            "allow_walk_in_before_reservation": True,
        },
        nullable=False,
    )
    receipt_footer: Mapped[str] = mapped_column(String(300), default="Thank you for dining with us!", nullable=False)
    loyalty_enabled: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    feedback_enabled: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    veg_filter_enabled: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    onboarding_step: Mapped[int] = mapped_column(Integer, default=1, nullable=False)
    onboarding_completed: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    is_active: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)


class Branch(Base, TimestampMixin):
    __tablename__ = "branches"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_uuid)
    tenant_id: Mapped[str] = mapped_column(String(36), ForeignKey("tenants.id", ondelete="CASCADE"), nullable=False, index=True)
    restaurant_id: Mapped[str] = mapped_column(String(36), ForeignKey("restaurants.id", ondelete="CASCADE"), nullable=False, index=True)
    name: Mapped[str] = mapped_column(String(180), nullable=False)
    code: Mapped[str] = mapped_column(String(40), nullable=False)
    address: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    phone: Mapped[Optional[str]] = mapped_column(String(32), nullable=True)
    timezone: Mapped[str] = mapped_column(String(64), default="Asia/Kolkata", nullable=False)
    operating_hours: Mapped[dict[str, Any]] = mapped_column(
        JSONType,
        default=lambda: {"open": "09:00", "close": "23:00", "days": ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"]},
        nullable=False,
    )
    delivery_fee_minor: Mapped[int] = mapped_column(BigInteger, default=0, nullable=False)
    is_active: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    is_accepting_orders: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)

    __table_args__ = (UniqueConstraint("tenant_id", "code", name="uq_branch_tenant_code"),)


class Floor(Base, TimestampMixin):
    __tablename__ = "floors"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_uuid)
    tenant_id: Mapped[str] = mapped_column(String(36), ForeignKey("tenants.id", ondelete="CASCADE"), nullable=False, index=True)
    branch_id: Mapped[str] = mapped_column(String(36), ForeignKey("branches.id", ondelete="CASCADE"), nullable=False, index=True)
    name: Mapped[str] = mapped_column(String(120), nullable=False)
    floor_number: Mapped[int] = mapped_column(Integer, default=1, nullable=False)
    sort_order: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    is_active: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)

    __table_args__ = (UniqueConstraint("branch_id", "name", name="uq_floor_branch_name"),)


class DiningTable(Base, TimestampMixin):
    __tablename__ = "dining_tables"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_uuid)
    tenant_id: Mapped[str] = mapped_column(String(36), ForeignKey("tenants.id", ondelete="CASCADE"), nullable=False, index=True)
    branch_id: Mapped[str] = mapped_column(String(36), ForeignKey("branches.id", ondelete="CASCADE"), nullable=False, index=True)
    floor_id: Mapped[str] = mapped_column(String(36), ForeignKey("floors.id", ondelete="CASCADE"), nullable=False, index=True)
    code: Mapped[str] = mapped_column(String(40), nullable=False)
    name: Mapped[str] = mapped_column(String(120), nullable=False)
    capacity: Mapped[int] = mapped_column(Integer, default=4, nullable=False)
    table_type: Mapped[str] = mapped_column(String(24), default="STANDARD", nullable=False)
    location_note: Mapped[Optional[str]] = mapped_column(String(180), nullable=True)
    status: Mapped[str] = mapped_column(String(32), default="AVAILABLE", nullable=False, index=True)
    assigned_waiter_id: Mapped[Optional[str]] = mapped_column(String(36), ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    merged_into_table_id: Mapped[Optional[str]] = mapped_column(String(36), ForeignKey("dining_tables.id", ondelete="SET NULL"), nullable=True)
    is_active: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    version: Mapped[int] = mapped_column(Integer, default=1, nullable=False)

    __table_args__ = (UniqueConstraint("floor_id", "code", name="uq_table_floor_code"),)


class QrCode(Base, TimestampMixin):
    __tablename__ = "qr_codes"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_uuid)
    tenant_id: Mapped[str] = mapped_column(String(36), ForeignKey("tenants.id", ondelete="CASCADE"), nullable=False, index=True)
    branch_id: Mapped[str] = mapped_column(String(36), ForeignKey("branches.id", ondelete="CASCADE"), nullable=False, index=True)
    floor_id: Mapped[str] = mapped_column(String(36), ForeignKey("floors.id", ondelete="CASCADE"), nullable=False)
    table_id: Mapped[str] = mapped_column(String(36), ForeignKey("dining_tables.id", ondelete="CASCADE"), nullable=False, index=True)
    token: Mapped[str] = mapped_column(String(128), unique=True, nullable=False, index=True)
    is_active: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    revoked_at: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True), nullable=True)
    revoked_reason: Mapped[Optional[str]] = mapped_column(String(200), nullable=True)

    __table_args__ = (
        Index(
            "uq_active_qr_per_table",
            "table_id",
            unique=True,
            postgresql_where=text("is_active = true"),
            sqlite_where=text("is_active = 1"),
        ),
    )
