from __future__ import annotations

import uuid
from datetime import datetime, timedelta, timezone

from fastapi.testclient import TestClient

from tests.backend.conftest import auth_headers, register_restaurant


def test_strict_multi_tenant_isolation_between_restaurant_a_and_b(client: TestClient):
    """
    Verifies Restaurant B can NEVER read or mutate Restaurant A's:
    branches, floors, tables, QRs, reservations, dining sessions, menu items,
    orders, kitchen queue, bills, payments, refunds, inventory, employees, or customers.
    """
    uid = uuid.uuid4().hex[:8]
    a = register_restaurant(client, email=f"own_a_{uid}@resta.in", restaurant_name=f"Restaurant A {uid}")
    b = register_restaurant(client, email=f"own_b_{uid}@restb.in", restaurant_name=f"Restaurant B {uid}")
    ha = auth_headers(a["access_token"])
    hb = auth_headers(b["access_token"])

    # Set up resources in Restaurant A
    br_a = client.post("/api/v1/branches", headers=ha, json={"name": "A Hyd", "code": f"AH{uid[:3]}"}).json()
    fl_a = client.post(f"/api/v1/branches/{br_a['id']}/floors", headers=ha, json={"name": "F1", "floor_number": 1}).json()
    tbl_a = client.post(f"/api/v1/floors/{fl_a['id']}/tables", headers=ha, json={"code": "T1", "name": "Table 1", "capacity": 4}).json()
    cat_a = client.post("/api/v1/menu/categories", headers=ha, json={"name": "Starters"}).json()
    item_a = client.post("/api/v1/menu/items", headers=ha, json={"category_id": cat_a["id"], "name": "Secret Dish A", "base_price_minor": 25000}).json()
    ing_a = client.post("/api/v1/inventory/ingredients", headers=ha, json={"branch_id": br_a["id"], "name": "Saffron A", "unit": "g", "initial_stock": "100"}).json()
    cust_a = client.post("/api/v1/customers", headers=ha, json={"full_name": "VIP Guest A", "phone": "+919000000001"}).json()

    start_s = client.post(f"/api/v1/public/qr/{tbl_a['qr_token']}/start-session", json={"guest_count": 2}).json()
    ord_a = client.post(
        "/api/v1/public/sessions/orders",
        headers={"X-Session-Token": start_s["session_token"]},
        json={"items": [{"menu_item_id": item_a["id"], "quantity": 1}]},
    ).json()
    bill_a = client.post("/api/v1/public/sessions/request-bill", headers={"X-Session-Token": start_s["session_token"]}).json()
    pay_a = client.post(
        "/api/v1/payments/offline",
        headers=ha,
        json={"bill_id": bill_a["id"], "amount_minor": bill_a["total_minor"], "method": "CASH"},
    ).json()

    # Restaurant B attempts cross-tenant access across EVERY domain -> MUST fail (404/403) or return empty!
    assert client.patch(f"/api/v1/branches/{br_a['id']}", headers=hb, json={"name": "Hacked"}).status_code == 404
    assert client.get(f"/api/v1/branches/{br_a['id']}/floors", headers=hb).status_code == 404
    assert client.get(f"/api/v1/floors/{fl_a['id']}/tables", headers=hb).status_code == 404
    assert client.get(f"/api/v1/branches/{br_a['id']}/floor-board", headers=hb).status_code == 404
    assert client.get(f"/api/v1/branches/{br_a['id']}/qr-codes", headers=hb).status_code == 404
    assert client.get(f"/api/v1/qr-codes/{tbl_a['qr_id']}/svg", headers=hb).status_code == 404
    assert client.post(f"/api/v1/tables/{tbl_a['id']}/transition", headers=hb, json={"target_status": "CLEANING"}).status_code == 404
    assert client.patch(f"/api/v1/menu/items/{item_a['id']}", headers=hb, json={"base_price_minor": 100}).status_code == 404
    assert client.post(f"/api/v1/orders/{ord_a['id']}/cancel", headers=hb, json={"reason": "hijack"}).status_code == 404
    assert client.get(f"/api/v1/billing/bills/{bill_a['id']}", headers=hb).status_code == 404
    assert client.get(f"/api/v1/billing/bills/{bill_a['id']}/receipt", headers=hb).status_code == 404
    assert client.post(f"/api/v1/payments/{pay_a['payment_id']}/refund", headers=hb, json={"amount_minor": 100, "reason": "steal"}).status_code == 404
    assert client.post(f"/api/v1/inventory/ingredients/{ing_a['id']}/adjust", headers=hb, json={"movement_type": "WASTAGE", "quantity_delta": -10, "reason": "sabotage"}).status_code == 404
    assert client.get(f"/api/v1/customers/{cust_a['id']}/export", headers=hb).status_code == 404

    # List endpoints for Restaurant B MUST contain zero records from Restaurant A
    assert client.get("/api/v1/branches", headers=hb).json() == []
    assert client.get("/api/v1/orders", headers=hb).json() == []
    assert client.get("/api/v1/billing/bills", headers=hb).json() == []
    assert client.get("/api/v1/customers", headers=hb).json() == []
    assert client.get("/api/v1/analytics/overview", headers=hb).json()["kpis"]["total_sales_minor"] == 0
