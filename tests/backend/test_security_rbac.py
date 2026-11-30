from __future__ import annotations

import uuid

from fastapi.testclient import TestClient

import app.core.database as db_mod
from app.core.security import hash_password
from app.models.enums import UserRole
from app.models.platform import User, UserRoleAssignment
from tests.backend.conftest import auth_headers, register_restaurant


def _create_platform_user(client: TestClient, email: str, role: str) -> str:
    db = db_mod.SessionLocal()
    try:
        u = User(email=email, full_name=role, password_hash=hash_password("Platform#2026"), is_active=True)
        db.add(u)
        db.flush()
        db.add(UserRoleAssignment(user_id=u.id, tenant_id=None, role=role))
        db.commit()
    finally:
        db.close()
    res = client.post("/api/v1/auth/login", json={"email": email, "password": "Platform#2026"})
    assert res.status_code == 200
    return res.json()["access_token"]


def test_rbac_enforcement_employee_revocation_support_restrictions_and_subscription_limits(client: TestClient):
    uid = uuid.uuid4().hex[:8]
    owner = register_restaurant(client, email=f"rbac_own_{uid}@dineos-test.in", restaurant_name=f"RBAC Resto {uid}")
    h_owner = auth_headers(owner["access_token"])
    tenant_id = owner["user"]["tenant_id"]

    br = client.post("/api/v1/branches", headers=h_owner, json={"name": "Branch 1", "code": f"B1{uid[:2]}"}).json()
    fl = client.post(f"/api/v1/branches/{br['id']}/floors", headers=h_owner, json={"name": "Ground", "floor_number": 1}).json()
    tbl = client.post(f"/api/v1/floors/{fl['id']}/tables", headers=h_owner, json={"code": "T1", "name": "T1", "capacity": 4}).json()

    # Create Waiter, Kitchen Staff, and Cashier
    waiter_u = client.post(
        "/api/v1/employees",
        headers=h_owner,
        json={"full_name": "Waiter One", "email": f"w_{uid}@dineos-test.in", "password": "StaffPassword#1", "role": "WAITER", "branch_id": br["id"]},
    ).json()
    kitchen_u = client.post(
        "/api/v1/employees",
        headers=h_owner,
        json={"full_name": "Chef One", "email": f"k_{uid}@dineos-test.in", "password": "StaffPassword#1", "role": "KITCHEN_STAFF", "branch_id": br["id"]},
    ).json()
    cashier_u = client.post(
        "/api/v1/employees",
        headers=h_owner,
        json={"full_name": "Cashier One", "email": f"c_{uid}@dineos-test.in", "password": "StaffPassword#1", "role": "CASHIER", "branch_id": br["id"]},
    ).json()

    w_tok = client.post("/api/v1/auth/login", json={"email": waiter_u["email"], "password": "StaffPassword#1"}).json()["access_token"]
    k_tok = client.post("/api/v1/auth/login", json={"email": kitchen_u["email"], "password": "StaffPassword#1"}).json()["access_token"]
    c_tok = client.post("/api/v1/auth/login", json={"email": cashier_u["email"], "password": "StaffPassword#1"}).json()["access_token"]

    # Backend RBAC checks:
    # - Waiter cannot access analytics, inventory writes, refunds, or SaaS admin
    assert client.get("/api/v1/analytics/overview", headers=auth_headers(w_tok)).status_code == 403
    assert client.get("/api/v1/saas/dashboard", headers=auth_headers(w_tok)).status_code == 403
    # - Kitchen Staff cannot record offline payments or create branches
    assert client.post("/api/v1/branches", headers=auth_headers(k_tok), json={"name": "Rogue", "code": "ROG"}).status_code == 403
    assert client.get("/api/v1/kitchen/queue?branch_id=" + br["id"], headers=auth_headers(k_tok)).status_code == 200
    # - Cashier can view bills & open cash shifts, but CANNOT authorize refunds or void bills
    assert client.get("/api/v1/billing/bills", headers=auth_headers(c_tok)).status_code == 200
    assert client.post("/api/v1/payments/nonexistent/refund", headers=auth_headers(c_tok), json={"amount_minor": 100, "reason": "no"}).status_code == 403

    # Employee deactivation IMMEDIATELY revokes existing JWT token via token_version increment
    assert client.get("/api/v1/auth/me", headers=auth_headers(w_tok)).status_code == 200
    assert client.post(f"/api/v1/employees/{waiter_u['id']}/deactivate", headers=h_owner).status_code == 200
    assert client.get("/api/v1/auth/me", headers=auth_headers(w_tok)).status_code == 401

    # Staff invitation flow
    inv = client.post(
        "/api/v1/employees/invite",
        headers=h_owner,
        json={"full_name": "Invited Manager", "email": f"inv_{uid}@dineos-test.in", "role": "FLOOR_MANAGER", "branch_id": br["id"]},
    ).json()
    acc = client.post("/api/v1/auth/accept-invite", json={"token": inv["invite_token"], "password": "InvitedPass#2026"})
    assert acc.status_code == 201

    # Customer Privacy Export & Anonymization
    cust = client.post("/api/v1/customers", headers=h_owner, json={"full_name": "Privacy Guest", "phone": "+919999888877", "email": "p@guest.in"}).json()
    exp = client.get(f"/api/v1/customers/{cust['id']}/export", headers=h_owner)
    assert exp.status_code == 200 and exp.json()["profile"]["full_name"] == "Privacy Guest"
    anon = client.delete(f"/api/v1/customers/{cust['id']}/anonymize", headers=h_owner)
    assert anon.status_code == 200 and anon.json()["anonymized"] is True

    # Support ticket created by owner
    tk = client.post("/api/v1/support/tickets", headers=h_owner, json={"subject": "Need printer help", "description": "80mm thermal setup"}).json()

    # SaaS Super Admin vs Support Admin separation
    sa_tok = _create_platform_user(client, f"sa_{uid}@dineos.in", UserRole.SAAS_SUPER_ADMIN.value)
    sup_tok = _create_platform_user(client, f"sup_{uid}@dineos.in", UserRole.SAAS_SUPPORT_ADMIN.value)

    # Support Admin CAN manage support tickets, CANNOT view platform revenue dashboard or global financial/audit dumps
    assert client.get("/api/v1/saas/support-tickets", headers=auth_headers(sup_tok)).status_code == 200
    assert client.patch(f"/api/v1/saas/support-tickets/{tk['id']}", headers=auth_headers(sup_tok), json={"status": "RESOLVED"}).status_code == 200
    assert client.get("/api/v1/saas/dashboard", headers=auth_headers(sup_tok)).status_code == 403
    assert client.get("/api/v1/saas/audit-logs", headers=auth_headers(sup_tok)).status_code == 403

    # Super Admin CAN view dashboard, create tight plan, and enforce subscription limits on backend
    assert client.get("/api/v1/saas/dashboard", headers=auth_headers(sa_tok)).status_code == 200
    tight_code = f"MICRO_{uid[:4].upper()}"
    assert client.post(
        "/api/v1/saas/plans",
        headers=auth_headers(sa_tok),
        json={"code": tight_code, "name": "Micro", "monthly_price_minor": 0, "max_branches": 1, "max_tables": 1, "max_employees": 10},
    ).status_code == 201
    assert client.post(
        f"/api/v1/saas/tenants/{tenant_id}/subscription",
        headers=auth_headers(sa_tok),
        json={"plan_code": tight_code, "status": "ACTIVE"},
    ).status_code == 200

    # Branch limit (1) and Table limit (1) MUST now block creating a 2nd branch or 2nd table!
    assert client.post("/api/v1/branches", headers=h_owner, json={"name": "Branch 2", "code": "B2"}).status_code == 403
    assert client.post(f"/api/v1/floors/{fl['id']}/tables", headers=h_owner, json={"code": "T2", "name": "T2", "capacity": 4}).status_code == 403


def test_only_manager_and_admin_can_add_update_and_delete_menu_and_prices(client: TestClient):
    uid = uuid.uuid4().hex[:8]
    owner = register_restaurant(client, email=f"m_own_{uid}@dineos-test.in", restaurant_name=f"MenuAuth {uid}")
    h_own = auth_headers(owner["access_token"])
    br = client.post("/api/v1/branches", headers=h_own, json={"name": "Main", "code": f"M{uid[:3]}"}).json()

    admin_u = client.post(
        "/api/v1/employees",
        headers=h_own,
        json={"full_name": "Resto Admin", "email": f"adm_{uid}@dineos-test.in", "password": "AdminPassword#1", "role": "RESTAURANT_ADMIN"},
    ).json()
    mgr_u = client.post(
        "/api/v1/employees",
        headers=h_own,
        json={"full_name": "Branch Mgr", "email": f"mgr_{uid}@dineos-test.in", "password": "ManagerPassword#1", "role": "BRANCH_MANAGER", "branch_id": br["id"]},
    ).json()
    waiter_u = client.post(
        "/api/v1/employees",
        headers=h_own,
        json={"full_name": "Waiter", "email": f"wt_{uid}@dineos-test.in", "password": "WaiterPassword#1", "role": "WAITER", "branch_id": br["id"]},
    ).json()

    h_adm = auth_headers(client.post("/api/v1/auth/login", json={"email": admin_u["email"], "password": "AdminPassword#1"}).json()["access_token"])
    h_mgr = auth_headers(client.post("/api/v1/auth/login", json={"email": mgr_u["email"], "password": "ManagerPassword#1"}).json()["access_token"])
    h_wt = auth_headers(client.post("/api/v1/auth/login", json={"email": waiter_u["email"], "password": "WaiterPassword#1"}).json()["access_token"])

    # Admin creates category & dish with price
    cat = client.post("/api/v1/menu/categories", headers=h_adm, json={"name": "Chef Specials"})
    assert cat.status_code == 201
    dish = client.post(
        "/api/v1/menu/items",
        headers=h_adm,
        json={"category_id": cat.json()["id"], "name": "Ghee Roast Dosa", "base_price_minor": 18000, "dietary_type": "VEG"},
    )
    assert dish.status_code == 201
    dish_id = dish.json()["id"]

    # Manager updates dish price and toggles availability
    upd = client.patch(f"/api/v1/menu/items/{dish_id}", headers=h_mgr, json={"base_price_minor": 21000})
    assert upd.status_code == 200 and upd.json()["base_price_minor"] == 21000
    avail = client.patch(f"/api/v1/menu/items/{dish_id}/availability", headers=h_mgr, json={"is_available": False})
    assert avail.status_code == 200 and avail.json()["is_available"] is False

    # Waiter MUST NOT be allowed to add, edit price, or delete menu items
    assert client.post("/api/v1/menu/categories", headers=h_wt, json={"name": "Unauthorized"}).status_code == 403
    assert client.post("/api/v1/menu/items", headers=h_wt, json={"category_id": cat.json()["id"], "name": "Free Food", "base_price_minor": 0}).status_code == 403
    assert client.patch(f"/api/v1/menu/items/{dish_id}", headers=h_wt, json={"base_price_minor": 100}).status_code == 403
    assert client.delete(f"/api/v1/menu/items/{dish_id}", headers=h_wt).status_code == 403

    # Manager deletes dish cleanly
    assert client.delete(f"/api/v1/menu/items/{dish_id}", headers=h_mgr).status_code == 200

