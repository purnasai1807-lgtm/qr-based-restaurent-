"""
Idempotent local development seed script.
Creates:
  - SaaS Super Admin (superadmin@dineos.in / SuperAdmin#2026)
  - SaaS Support Admin (support@dineos.in / SupportAdmin#2026)
  - Restaurant A: Sai's Spice Garden (owner@spicegarden.in / OwnerPass#2026)
    - Branch Hyderabad (HYD1), 3 Floors, 10 tables per floor = 30 unique opaque QR codes
    - Categories + Dishes with variants & add-ons + Ingredients + Staff (Kitchen, Waiter, Cashier)
  - Restaurant B: Coastal Kitchen (owner@coastalkitchen.in / OwnerPass#2026)
    - Branch Vijayawada (VJA1), 1 Floor, 5 tables
Note: Zero fake sales, bills, or analytics are seeded. All metrics start strictly from real transactions.
"""
from __future__ import annotations

import os
import sys
from decimal import Decimal
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "apps" / "api"))

from sqlalchemy import select

from app.core.database import SessionLocal
from app.core.security import generate_opaque_token, hash_password
from app.core.subscriptions import assign_trial_subscription, ensure_default_plans
from app.models.business import Ingredient
from app.models.enums import UserRole
from app.models.menu_orders import MenuCategory, MenuItem, MenuItemAddon, MenuItemVariant
from app.models.platform import Tenant, User, UserRoleAssignment
from app.models.restaurant import Branch, DiningTable, Floor, QrCode, Restaurant


def seed() -> dict[str, str]:
    db = SessionLocal()
    info: dict[str, str] = {}
    try:
        ensure_default_plans(db)

        # Platform admins
        for email, name, pwd, role in [
            ("superadmin@dineos.in", "Platform Super Admin", "SuperAdmin#2026", UserRole.SAAS_SUPER_ADMIN.value),
            ("support@dineos.in", "Platform Support Desk", "SupportAdmin#2026", UserRole.SAAS_SUPPORT_ADMIN.value),
        ]:
            if not db.scalar(select(User).where(User.email == email)):
                u = User(email=email, full_name=name, password_hash=hash_password(pwd), is_active=True)
                db.add(u)
                db.flush()
                db.add(UserRoleAssignment(user_id=u.id, tenant_id=None, role=role))

        # Restaurant A: Sai's Spice Garden (1 branch, 3 floors, 10 tables/floor = 30 QR codes)
        t_a = db.scalar(select(Tenant).where(Tenant.slug == "sais-spice-garden"))
        if not t_a:
            t_a = Tenant(name="Sai's Spice Garden", slug="sais-spice-garden", status="ACTIVE")
            db.add(t_a)
            db.flush()
            assign_trial_subscription(db, t_a.id)
            r_a = Restaurant(
                tenant_id=t_a.id,
                name="Sai's Spice Garden",
                legal_name="Sai's Spice Garden Hospitality Pvt Ltd",
                brand_primary_color="#0F766E",
                brand_accent_color="#F59E0B",
                contact_email="owner@spicegarden.in",
                contact_phone="+91-9876543210",
                address="Road No. 36, Jubilee Hills, Hyderabad",
                gstin="36AABCS1429B1Z5",
                default_tax_rate_bps=500,
                service_charge_bps=500,
                enabled_order_types=["DINE_IN", "TAKEAWAY", "PICKUP", "DELIVERY"],
                enabled_payment_methods=["UPI", "CARD", "CASH"],
                loyalty_enabled=True,
                onboarding_completed=True,
                onboarding_step=6,
            )
            db.add(r_a)
            db.flush()

            b_hyd = Branch(
                tenant_id=t_a.id,
                restaurant_id=r_a.id,
                name="Hyderabad - Jubilee Hills",
                code="HYD1",
                address="Road No. 36, Jubilee Hills, Hyderabad",
                delivery_fee_minor=4000,
            )
            db.add(b_hyd)
            db.flush()

            # Users for Restaurant A
            owner_a = User(
                tenant_id=t_a.id,
                email="owner@spicegarden.in",
                full_name="Sai Krishna",
                password_hash=hash_password("OwnerPass#2026"),
            )
            db.add(owner_a)
            db.flush()
            db.add(UserRoleAssignment(user_id=owner_a.id, tenant_id=t_a.id, role=UserRole.RESTAURANT_OWNER.value))

            for email, name, role, pwd in [
                ("admin@spicegarden.in", "Aarav Admin", UserRole.RESTAURANT_ADMIN.value, "AdminPass#2026"),
                ("manager@spicegarden.in", "Vikram Manager", UserRole.BRANCH_MANAGER.value, "ManagerPass#2026"),
                ("kitchen@spicegarden.in", "Chef Ravi", UserRole.KITCHEN_STAFF.value, "StaffPass#2026"),
                ("waiter@spicegarden.in", "Arjun Waiter", UserRole.WAITER.value, "StaffPass#2026"),
                ("cashier@spicegarden.in", "Priya Cashier", UserRole.CASHIER.value, "StaffPass#2026"),
            ]:
                u = User(tenant_id=t_a.id, email=email, full_name=name, password_hash=hash_password(pwd))
                db.add(u)
                db.flush()
                bid = None if role == UserRole.RESTAURANT_ADMIN.value else b_hyd.id
                db.add(UserRoleAssignment(user_id=u.id, tenant_id=t_a.id, role=role, branch_id=bid))

            # 3 Floors x 10 Tables = 30 unique QR codes
            first_qr = None
            for fl_idx in range(1, 4):
                fl = Floor(tenant_id=t_a.id, branch_id=b_hyd.id, name=f"Floor {fl_idx}", floor_number=fl_idx, sort_order=fl_idx)
                db.add(fl)
                db.flush()
                for t_idx in range(1, 11):
                    cap = 2 if t_idx <= 3 else (4 if t_idx <= 8 else 6)
                    tbl = DiningTable(
                        tenant_id=t_a.id,
                        branch_id=b_hyd.id,
                        floor_id=fl.id,
                        code=f"F{fl_idx}T{t_idx}",
                        name=f"Table {t_idx}",
                        capacity=cap,
                        status="AVAILABLE",
                    )
                    db.add(tbl)
                    db.flush()
                    qr = QrCode(
                        tenant_id=t_a.id,
                        branch_id=b_hyd.id,
                        floor_id=fl.id,
                        table_id=tbl.id,
                        token=generate_opaque_token(32),
                        is_active=True,
                    )
                    db.add(qr)
                    if first_qr is None:
                        first_qr = qr.token

            # Menu
            cat_starters = MenuCategory(tenant_id=t_a.id, name="Starters", sort_order=1)
            cat_mains = MenuCategory(tenant_id=t_a.id, name="Biryani & Mains", sort_order=2)
            cat_drinks = MenuCategory(tenant_id=t_a.id, name="Beverages", sort_order=3)
            db.add_all([cat_starters, cat_mains, cat_drinks])
            db.flush()

            paneer = MenuItem(
                tenant_id=t_a.id,
                category_id=cat_starters.id,
                name="Paneer Tikka",
                description="Charcoal-grilled cottage cheese marinated in spiced yogurt.",
                base_price_minor=28000,
                dietary_type="VEG",
                prep_time_minutes=14,
                kitchen_station="TANDOOR",
            )
            biryani = MenuItem(
                tenant_id=t_a.id,
                category_id=cat_mains.id,
                name="Hyderabadi Dum Biryani",
                description="Slow-cooked aromatic basmati rice layered with signature spices.",
                base_price_minor=34000,
                dietary_type="NON_VEG",
                prep_time_minutes=18,
                kitchen_station="MAIN",
            )
            lassi = MenuItem(
                tenant_id=t_a.id,
                category_id=cat_drinks.id,
                name="Mango Lassi",
                description="Chilled Alphonso mango yogurt smoothie.",
                base_price_minor=12000,
                dietary_type="VEG",
                prep_time_minutes=5,
                kitchen_station="BAR",
            )
            db.add_all([paneer, biryani, lassi])
            db.flush()

            db.add_all([
                MenuItemVariant(tenant_id=t_a.id, menu_item_id=biryani.id, name="Regular", price_delta_minor=0, is_default=True),
                MenuItemVariant(tenant_id=t_a.id, menu_item_id=biryani.id, name="Family Pack", price_delta_minor=24000),
                MenuItemAddon(tenant_id=t_a.id, menu_item_id=biryani.id, name="Extra Mirchi Ka Salan", price_minor=4000),
                MenuItemAddon(tenant_id=t_a.id, menu_item_id=paneer.id, name="Mint Chutney Jar", price_minor=3000),
            ])

            # Ingredients
            db.add_all([
                Ingredient(tenant_id=t_a.id, branch_id=b_hyd.id, name="Basmati Rice", unit="kg", current_stock=Decimal("25.000"), low_stock_threshold=Decimal("5.000"), unit_cost_minor=14000),
                Ingredient(tenant_id=t_a.id, branch_id=b_hyd.id, name="Fresh Paneer", unit="kg", current_stock=Decimal("8.000"), low_stock_threshold=Decimal("3.000"), unit_cost_minor=38000),
            ])
            info["first_qr_token"] = first_qr or ""
        else:
            qr = db.scalar(select(QrCode).where(QrCode.tenant_id == t_a.id, QrCode.is_active.is_(True)))
            info["first_qr_token"] = qr.token if qr else ""
            b_hyd = db.scalar(select(Branch).where(Branch.tenant_id == t_a.id))
            # Ensure Admin and Manager accounts also exist on already-seeded local DBs
            for email, name, role, pwd in [
                ("admin@spicegarden.in", "Aarav Admin", UserRole.RESTAURANT_ADMIN.value, "AdminPass#2026"),
                ("manager@spicegarden.in", "Vikram Manager", UserRole.BRANCH_MANAGER.value, "ManagerPass#2026"),
            ]:
                if not db.scalar(select(User).where(User.email == email)):
                    u = User(tenant_id=t_a.id, email=email, full_name=name, password_hash=hash_password(pwd))
                    db.add(u)
                    db.flush()
                    bid = None if role == UserRole.RESTAURANT_ADMIN.value else (b_hyd.id if b_hyd else None)
                    db.add(UserRoleAssignment(user_id=u.id, tenant_id=t_a.id, role=role, branch_id=bid))

        # Restaurant B: Coastal Kitchen
        if not db.scalar(select(Tenant).where(Tenant.slug == "coastal-kitchen")):
            t_b = Tenant(name="Coastal Kitchen", slug="coastal-kitchen", status="ACTIVE")
            db.add(t_b)
            db.flush()
            assign_trial_subscription(db, t_b.id)
            r_b = Restaurant(tenant_id=t_b.id, name="Coastal Kitchen", address="MG Road, Vijayawada", onboarding_completed=True)
            db.add(r_b)
            db.flush()
            b_vja = Branch(tenant_id=t_b.id, restaurant_id=r_b.id, name="Vijayawada", code="VJA1")
            db.add(b_vja)
            db.flush()
            u_b = User(tenant_id=t_b.id, email="owner@coastalkitchen.in", full_name="Ananya Coastal", password_hash=hash_password("OwnerPass#2026"))
            db.add(u_b)
            db.flush()
            db.add(UserRoleAssignment(user_id=u_b.id, tenant_id=t_b.id, role=UserRole.RESTAURANT_OWNER.value))

        db.commit()
        return info
    finally:
        db.close()


if __name__ == "__main__":
    res = seed()
    print("Seed completed:", res)
