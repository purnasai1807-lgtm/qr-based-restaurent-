from __future__ import annotations

from datetime import datetime
from typing import Optional

from sqlalchemy import DateTime, ForeignKey, Index, Integer, String, Text, text
from sqlalchemy.orm import Mapped, mapped_column

from app.core.database import Base
from app.models.base_types import TimestampMixin, new_uuid, utcnow


class Reservation(Base, TimestampMixin):
    __tablename__ = "reservations"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_uuid)
    tenant_id: Mapped[str] = mapped_column(String(36), ForeignKey("tenants.id", ondelete="CASCADE"), nullable=False, index=True)
    branch_id: Mapped[str] = mapped_column(String(36), ForeignKey("branches.id", ondelete="CASCADE"), nullable=False, index=True)
    table_id: Mapped[str] = mapped_column(String(36), ForeignKey("dining_tables.id", ondelete="CASCADE"), nullable=False, index=True)
    customer_id: Mapped[Optional[str]] = mapped_column(String(36), nullable=True)
    guest_name: Mapped[str] = mapped_column(String(180), nullable=False)
    guest_phone: Mapped[str] = mapped_column(String(32), nullable=False)
    guest_email: Mapped[Optional[str]] = mapped_column(String(255), nullable=True)
    party_size: Mapped[int] = mapped_column(Integer, nullable=False)
    reservation_code: Mapped[str] = mapped_column(String(24), unique=True, nullable=False, index=True)
    check_in_token: Mapped[str] = mapped_column(String(96), unique=True, nullable=False)
    start_time: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, index=True)
    end_time: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, index=True)
    cleaning_buffer_minutes: Mapped[int] = mapped_column(Integer, default=15, nullable=False)
    status: Mapped[str] = mapped_column(String(24), default="CONFIRMED", nullable=False, index=True)
    special_requests: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    created_by_user_id: Mapped[Optional[str]] = mapped_column(String(36), ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    checked_in_at: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True), nullable=True)

    __table_args__ = (Index("ix_reservation_table_window", "table_id", "start_time", "end_time"),)


class DiningSession(Base, TimestampMixin):
    __tablename__ = "dining_sessions"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_uuid)
    tenant_id: Mapped[str] = mapped_column(String(36), ForeignKey("tenants.id", ondelete="CASCADE"), nullable=False, index=True)
    branch_id: Mapped[str] = mapped_column(String(36), ForeignKey("branches.id", ondelete="CASCADE"), nullable=False, index=True)
    table_id: Mapped[str] = mapped_column(String(36), ForeignKey("dining_tables.id", ondelete="CASCADE"), nullable=False, index=True)
    reservation_id: Mapped[Optional[str]] = mapped_column(String(36), ForeignKey("reservations.id", ondelete="SET NULL"), nullable=True)
    customer_id: Mapped[Optional[str]] = mapped_column(String(36), nullable=True)
    guest_name: Mapped[Optional[str]] = mapped_column(String(180), nullable=True)
    session_token: Mapped[str] = mapped_column(String(128), unique=True, nullable=False, index=True)
    join_pin: Mapped[str] = mapped_column(String(12), nullable=False)
    guest_count: Mapped[int] = mapped_column(Integer, default=1, nullable=False)
    status: Mapped[str] = mapped_column(String(24), default="ACTIVE", nullable=False, index=True)
    started_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)
    closed_at: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True), nullable=True)
    closed_by_user_id: Mapped[Optional[str]] = mapped_column(String(36), ForeignKey("users.id", ondelete="SET NULL"), nullable=True)

    __table_args__ = (
        Index(
            "uq_active_session_per_table",
            "table_id",
            unique=True,
            postgresql_where=text("status IN ('ACTIVE', 'BILL_REQUESTED', 'PAYMENT_PENDING')"),
            sqlite_where=text("status IN ('ACTIVE', 'BILL_REQUESTED', 'PAYMENT_PENDING')"),
        ),
    )


class WaitlistEntry(Base, TimestampMixin):
    __tablename__ = "waitlist_entries"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_uuid)
    tenant_id: Mapped[str] = mapped_column(String(36), ForeignKey("tenants.id", ondelete="CASCADE"), nullable=False, index=True)
    branch_id: Mapped[str] = mapped_column(String(36), ForeignKey("branches.id", ondelete="CASCADE"), nullable=False, index=True)
    guest_name: Mapped[str] = mapped_column(String(180), nullable=False)
    guest_phone: Mapped[str] = mapped_column(String(32), nullable=False)
    party_size: Mapped[int] = mapped_column(Integer, nullable=False)
    status: Mapped[str] = mapped_column(String(24), default="WAITING", nullable=False, index=True)
    estimated_wait_minutes: Mapped[Optional[int]] = mapped_column(Integer, nullable=True)
    seated_table_id: Mapped[Optional[str]] = mapped_column(String(36), ForeignKey("dining_tables.id", ondelete="SET NULL"), nullable=True)
    notified_at: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True), nullable=True)
    seated_at: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True), nullable=True)


class ServiceRequest(Base, TimestampMixin):
    __tablename__ = "service_requests"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_uuid)
    tenant_id: Mapped[str] = mapped_column(String(36), ForeignKey("tenants.id", ondelete="CASCADE"), nullable=False, index=True)
    branch_id: Mapped[str] = mapped_column(String(36), ForeignKey("branches.id", ondelete="CASCADE"), nullable=False, index=True)
    floor_id: Mapped[str] = mapped_column(String(36), ForeignKey("floors.id", ondelete="CASCADE"), nullable=False)
    table_id: Mapped[str] = mapped_column(String(36), ForeignKey("dining_tables.id", ondelete="CASCADE"), nullable=False, index=True)
    dining_session_id: Mapped[Optional[str]] = mapped_column(String(36), ForeignKey("dining_sessions.id", ondelete="SET NULL"), nullable=True)
    request_type: Mapped[str] = mapped_column(String(32), nullable=False)
    note: Mapped[Optional[str]] = mapped_column(String(300), nullable=True)
    status: Mapped[str] = mapped_column(String(24), default="OPEN", nullable=False, index=True)
    assigned_waiter_id: Mapped[Optional[str]] = mapped_column(String(36), ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    acknowledged_at: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True), nullable=True)
    resolved_at: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True), nullable=True)
