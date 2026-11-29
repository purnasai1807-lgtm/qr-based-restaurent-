from __future__ import annotations

import uuid

from fastapi.testclient import TestClient

from tests.backend.conftest import auth_headers, register_restaurant


def test_pos_split_bill_promo_discount_cash_shift_and_websocket_rooms(client: TestClient):
    uid = uuid.uuid4().hex[:8]
    owner = register_restaurant(client, email=f"pos_{uid}@dineos-test.in", restaurant_name=f"POS Cafe {uid}")
    h = auth_headers(owner["access_token"])

    br = client.post("/api/v1/branches", headers=h, json={"name": "Main", "code": f"P{uid[:3]}"}).json()
    fl = client.post(f"/api/v1/branches/{br['id']}/floors", headers=h, json={"name": "F1", "floor_number": 1}).json()
    tbl = client.post(f"/api/v1/floors/{fl['id']}/tables", headers=h, json={"code": "P1", "name": "Table P1", "capacity": 4}).json()
    cat = client.post("/api/v1/menu/categories", headers=h, json={"name": "Coffee"}).json()
    item = client.post("/api/v1/menu/items", headers=h, json={"category_id": cat["id"], "name": "Espresso", "base_price_minor": 20000}).json()

    # Open Cash Shift with ₹1,000.00 opening cash
    shift = client.post(
        "/api/v1/billing/cash-shifts/open",
        headers=h,
        json={"branch_id": br["id"], "opening_cash_minor": 100000},
    ).json()
    assert shift["status"] == "OPEN"

    # Promotion code 10% off
    client.post(
        "/api/v1/promotions",
        headers=h,
        json={"code": "WELCOME10", "name": "10% Off", "discount_type": "PERCENT_BPS", "discount_value": 1000},
    )

    # Start session, place order (5x ₹200 = ₹1,000), generate bill, apply promo, split 2 ways, pay Cash
    s = client.post(f"/api/v1/public/qr/{tbl['qr_token']}/start-session", json={"guest_count": 2}).json()
    sess_tok = s["session_token"]

    # Connect to real-time WebSocket for KDS & Customer Session and verify ping/pong + room auth
    with client.websocket_connect(f"/ws/branch/{br['id']}?token={owner['access_token']}&channel=kds") as ws_kds:
        ws_kds.send_text("ping")
        assert '"pong"' in ws_kds.receive_text()

    with client.websocket_connect(f"/ws/session/{sess_tok}") as ws_cust:
        ws_cust.send_text("ping")
        assert '"pong"' in ws_cust.receive_text()

    client.post(
        "/api/v1/public/sessions/orders",
        headers={"X-Session-Token": sess_tok},
        json={"items": [{"menu_item_id": item["id"], "quantity": 5}]},
    )
    bill = client.post("/api/v1/public/sessions/request-bill", headers={"X-Session-Token": sess_tok}).json()

    # Apply 10% promo discount: subtotal 100000 -> discount 10000 -> net 90000 + 5% GST 4500 = 94500
    discounted = client.post(
        f"/api/v1/billing/bills/{bill['id']}/discount",
        headers=h,
        json={"promotion_code": "WELCOME10", "reason": "Guest promo code"},
    ).json()
    assert discounted["discount_minor"] == 10000
    assert discounted["total_minor"] == 94500

    # Split bill into 2 equal halves -> [47250, 47250]
    split = client.post(f"/api/v1/billing/bills/{bill['id']}/split", headers=h, json={"equal_parts": 2}).json()
    assert len(split["splits"]) == 2
    assert sum(sp["amount_minor"] for sp in split["splits"]) == 94500

    # Pay both splits in Cash
    for sp in split["splits"]:
        pay = client.post(
            "/api/v1/payments/offline",
            headers=h,
            json={"bill_id": bill["id"], "bill_split_id": sp["id"], "amount_minor": sp["amount_minor"], "method": "CASH"},
        )
        assert pay.status_code == 201

    # Close cash shift: opening 100000 + cash sales 94500 = 194500 expected; declare 194000 -> discrepancy -500
    closed_shift = client.post(
        f"/api/v1/billing/cash-shifts/{shift['id']}/close",
        headers=h,
        json={"actual_cash_minor": 194000, "notes": "Short ₹5 coin"},
    ).json()
    assert closed_shift["expected_cash_minor"] == 194500
    assert closed_shift["discrepancy_minor"] == -500
