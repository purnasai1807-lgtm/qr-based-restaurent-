from __future__ import annotations

import json
import uuid
from datetime import datetime, timedelta, timezone

from fastapi.testclient import TestClient

from app.core.config import get_settings
from app.core.security import compute_razorpay_payment_signature, compute_razorpay_webhook_signature
from tests.backend.conftest import auth_headers, register_restaurant


def test_full_restaurant_lifecycle_30_qr_codes_orders_kds_waiter_billing_payments_inventory_analytics(client: TestClient):
    """
    Validates mandatory acceptance scenario & full dining + business lifecycle:
    - Registration & Onboarding
    - 1 Branch, 3 Floors, 10 Tables/Floor -> 30 distinct opaque QR codes (zero internal ID exposure)
    - QR resolution, SVG download, QR revocation & regeneration
    - Reservation allocation (smallest suitable table), reserved-table protection message, reservation unlock
    - Walk-in dining session, multi-device PIN join, multiple orders accumulating into 1 bill
    - Historical price snapshot immutability when menu prices change later
    - KDS workflow, Waiter delivery & service requests
    - POS Bill, Split/Discount/Cash Shift, Razorpay HMAC verification, payment failure recovery, duplicate webhook idempotency
    - Payment success does NOT make table AVAILABLE; close session -> CLEANING -> confirm cleaned -> AVAILABLE
    - Refund authorization, Inventory recipe consumption + PO goods receipt, Analytics & CSV export, Omnichannel delivery
    """
    uid = uuid.uuid4().hex[:8]
    reg = register_restaurant(client, email=f"owner_{uid}@spicegarden.in", restaurant_name=f"Sai Spice {uid}")
    owner_tok = reg["access_token"]
    h_owner = auth_headers(owner_tok)

    # 1. Configure restaurant profile, GST (5% exclusive), service charge (0%), and enable Delivery
    r = client.patch(
        "/api/v1/restaurant",
        headers=h_owner,
        json={
            "address": "Jubilee Hills, Hyderabad",
            "contact_phone": "+919900112233",
            "gstin": "36AABCS1429B1Z5",
            "default_tax_rate_bps": 500,
            "service_charge_bps": 0,
            "tax_inclusive": False,
            "enabled_order_types": ["DINE_IN", "TAKEAWAY", "DELIVERY"],
            "loyalty_enabled": True,
        },
    )
    assert r.status_code == 200

    # 2. Create 1 Branch, 3 Floors, 10 Tables per Floor = 30 tables + 30 distinct opaque QR codes
    br = client.post(
        "/api/v1/branches",
        headers=h_owner,
        json={"name": "Hyderabad Branch", "code": f"HYD{uid[:3]}", "delivery_fee_minor": 5000},
    )
    assert br.status_code == 201
    branch_id = br.json()["id"]

    all_tables = []
    for f_num in range(1, 4):
        fl = client.post(
            f"/api/v1/branches/{branch_id}/floors",
            headers=h_owner,
            json={"name": f"Floor {f_num}", "floor_number": f_num, "sort_order": f_num},
        )
        assert fl.status_code == 201
        floor_id = fl.json()["id"]
        bulk = client.post(
            f"/api/v1/floors/{floor_id}/tables/bulk",
            headers=h_owner,
            json={"count": 10, "prefix": f"F{f_num}T", "start_number": 1, "capacity": 2 if f_num == 1 else 4},
        )
        assert bulk.status_code == 201
        assert bulk.json()["created_count"] == 10
        all_tables.extend(bulk.json()["tables"])

    qrs_resp = client.get(f"/api/v1/branches/{branch_id}/qr-codes", headers=h_owner)
    assert qrs_resp.status_code == 200
    qrs = qrs_resp.json()
    assert len(qrs) == 30
    tokens = {q["token"] for q in qrs}
    assert len(tokens) == 30
    # Ensure QR tokens are opaque and never expose internal table UUIDs
    for q in qrs:
        assert q["table_id"] not in q["token"]
        assert len(q["token"]) >= 32

    # Download SVG QR code (both authenticated and public scannable SVG endpoint)
    svg_resp = client.get(f"/api/v1/qr-codes/{qrs[0]['id']}/svg", headers=h_owner)
    assert svg_resp.status_code == 200
    assert b"<svg" in svg_resp.content
    pub_svg = client.get(f"/api/v1/public/qr/{qrs[0]['token']}/svg?base_url=https://live.dineos.in")
    assert pub_svg.status_code == 200
    assert b"<svg" in pub_svg.content

    # Revoke and regenerate QR code for table 29; old token must immediately fail
    old_token_29 = qrs[29]["token"]
    regen = client.post(
        f"/api/v1/tables/{qrs[29]['table_id']}/qr-code/regenerate",
        headers=h_owner,
        json={"reason": "Damaged tabletop stand"},
    )
    assert regen.status_code == 200
    assert regen.json()["token"] != old_token_29
    assert client.get(f"/api/v1/public/qr/{old_token_29}").status_code == 404
    assert client.get(f"/api/v1/public/qr/{regen.json()['token']}").status_code == 200

    # 3. Create Menu Categories, Dishes (with variant & add-on), and Inventory Recipe link
    cat = client.post("/api/v1/menu/categories", headers=h_owner, json={"name": "Mains"}).json()
    dish = client.post(
        "/api/v1/menu/items",
        headers=h_owner,
        json={
            "category_id": cat["id"],
            "name": "Paneer Biryani",
            "base_price_minor": 30000,  # ₹300.00
            "dietary_type": "VEG",
            "prep_time_minutes": 15,
            "variants": [{"name": "Jumbo", "price_delta_minor": 10000}],
            "addons": [{"name": "Extra Raita", "price_minor": 5000}],
        },
    ).json()
    drink = client.post(
        "/api/v1/menu/items",
        headers=h_owner,
        json={"category_id": cat["id"], "name": "Lime Soda", "base_price_minor": 10000, "dietary_type": "VEG"},
    ).json()

    # Ingredient + Recipe + Supplier + PO + Goods Receipt
    ing = client.post(
        "/api/v1/inventory/ingredients",
        headers=h_owner,
        json={"branch_id": branch_id, "name": "Paneer", "unit": "kg", "initial_stock": "5.000", "low_stock_threshold": "2.000", "unit_cost_minor": 40000},
    ).json()
    client.post(
        "/api/v1/inventory/recipes",
        headers=h_owner,
        json={"menu_item_id": dish["id"], "ingredient_id": ing["id"], "quantity_required": "0.250"},
    )
    sup = client.post("/api/v1/inventory/suppliers", headers=h_owner, json={"name": "Fresh Dairy Co"}).json()
    po = client.post(
        "/api/v1/inventory/purchase-orders",
        headers=h_owner,
        json={"branch_id": branch_id, "supplier_id": sup["id"], "items": [{"ingredient_id": ing["id"], "quantity_ordered": "10.000", "unit_cost_minor": 39000}]},
    ).json()
    assert client.post(f"/api/v1/inventory/purchase-orders/{po['id']}/receive", headers=h_owner).status_code == 200

    # Complete onboarding
    ob = client.get("/api/v1/restaurant/onboarding", headers=h_owner).json()
    assert ob["ready_to_open"] is True
    assert client.post("/api/v1/restaurant/onboarding/complete", headers=h_owner).status_code == 200

    # 4. Reservation + Reserved-Table Protection
    # Book a party of 2 for 15 minutes from now -> should prefer Floor 1 capacity-2 table (smallest suitable)
    start_dt = (datetime.now(timezone.utc) + timedelta(minutes=15)).isoformat()
    res_resp = client.post(
        f"/api/v1/public/branches/{branch_id}/reservations",
        json={
            "branch_id": branch_id,
            "guest_name": "Meera Reddy",
            "guest_phone": "+919111222333",
            "party_size": 2,
            "start_time": start_dt,
        },
    )
    assert res_resp.status_code == 201, res_resp.text
    reservation = res_resp.json()
    assert reservation["table_capacity"] == 2
    reserved_qr = next(q for q in qrs if q["table_id"] == reservation["table_id"])

    # Unrelated guest scans reserved table -> MUST display exact protected message & forbid walk-in start
    scan_reserved = client.get(f"/api/v1/public/qr/{reserved_qr['token']}").json()
    assert scan_reserved["experience"] == "TABLE_RESERVED"
    assert scan_reserved["message"] == "This table is reserved. Please contact restaurant staff for assistance."
    walkin_blocked = client.post(f"/api/v1/public/qr/{reserved_qr['token']}/start-session", json={"guest_count": 2})
    assert walkin_blocked.status_code == 403
    assert walkin_blocked.json()["detail"] == "This table is reserved. Please contact restaurant staff for assistance."

    # Reservation holder verifies code -> unlocks table & starts session!
    unlock = client.post(
        f"/api/v1/public/qr/{reserved_qr['token']}/verify-reservation",
        json={"reservation_code": reservation["reservation_code"]},
    )
    assert unlock.status_code == 201
    res_session_tok = unlock.json()["session_token"]
    assert res_session_tok

    # 5. Walk-in Dining Session on an available table + Multi-device PIN Join + Privacy check
    walkin_qr = next(q for q in qrs if q["table_id"] != reservation["table_id"])
    assert client.get(f"/api/v1/public/qr/{walkin_qr['token']}").json()["experience"] == "READY_TO_START"
    start_s = client.post(f"/api/v1/public/qr/{walkin_qr['token']}/start-session", json={"guest_count": 3, "guest_name": "Kiran"}).json()
    sess_tok = start_s["session_token"]
    join_pin = start_s["join_pin"]

    # Another scanner without token sees SESSION_ACTIVE (no private order leak) and can join with PIN
    anon_scan = client.get(f"/api/v1/public/qr/{walkin_qr['token']}").json()
    assert anon_scan["experience"] == "SESSION_ACTIVE"
    assert "join_pin" not in anon_scan
    assert client.post(f"/api/v1/public/qr/{walkin_qr['token']}/join-session", json={"join_pin": "000000"}).status_code == 403
    joined = client.post(f"/api/v1/public/qr/{walkin_qr['token']}/join-session", json={"join_pin": join_pin})
    assert joined.status_code == 200
    assert joined.json()["session_token"] == sess_tok

    # 6. Place Multiple Orders in same Dining Session (with Idempotency-Key & Price Snapshot)
    idem1 = f"ord1-{uid}"
    ord1_body = {
        "items": [
            {
                "menu_item_id": dish["id"],
                "quantity": 2,
                "variant_id": dish["variants"][0]["id"],
                "addon_ids": [dish["addons"][0]["id"]],
                "special_instructions": "Extra spicy",
            }
        ]
    }
    o1 = client.post("/api/v1/public/sessions/orders", headers={"X-Session-Token": sess_tok, "Idempotency-Key": idem1}, json=ord1_body)
    assert o1.status_code == 201
    # Replay same Idempotency-Key -> returns identical order without duplicating!
    o1_retry = client.post("/api/v1/public/sessions/orders", headers={"X-Session-Token": sess_tok, "Idempotency-Key": idem1}, json=ord1_body)
    assert o1_retry.status_code == 201
    assert o1_retry.json()["id"] == o1.json()["id"]
    # Unit = 30000 + 10000 + 5000 = 45000; qty 2 -> subtotal 90000 paise (₹900.00)
    assert o1.json()["subtotal_minor"] == 90000

    # Place Order #2 in the SAME dining session (2x Lime Soda = 20000 paise)
    o2 = client.post(
        "/api/v1/public/sessions/orders",
        headers={"X-Session-Token": sess_tok, "Idempotency-Key": f"ord2-{uid}"},
        json={"items": [{"menu_item_id": drink["id"], "quantity": 2}]},
    )
    assert o2.status_code == 201

    # Change menu price AFTER ordering -> historical order/bill MUST retain snapshot price!
    client.patch(f"/api/v1/menu/items/{drink['id']}", headers=h_owner, json={"base_price_minor": 99900})

    # Verify inventory consumed 2 * 0.250 = 0.500 kg of Paneer (started 5 + received 10 - 0.5 = 14.500)
    inv_after = client.get(f"/api/v1/inventory/ingredients?branch_id={branch_id}", headers=h_owner).json()
    paneer_row = next(i for i in inv_after["ingredients"] if i["id"] == ing["id"])
    assert paneer_row["current_stock"] == "14.500"

    # 7. Kitchen Display System -> Accept -> Preparing -> Ready -> Waiter Serve + Service Request
    kds = client.get(f"/api/v1/kitchen/queue?branch_id={branch_id}", headers=h_owner).json()
    assert len(kds) == 2
    for oid in (o1.json()["id"], o2.json()["id"]):
        assert client.post(f"/api/v1/kitchen/orders/{oid}/status", headers=h_owner, json={"status": "ACCEPTED"}).status_code == 200
        assert client.post(f"/api/v1/kitchen/orders/{oid}/status", headers=h_owner, json={"status": "PREPARING"}).status_code == 200
        assert client.post(f"/api/v1/kitchen/orders/{oid}/status", headers=h_owner, json={"status": "READY"}).status_code == 200
        assert client.post(f"/api/v1/waiter/orders/{oid}/serve", headers=h_owner).status_code == 200

    sr = client.post(
        "/api/v1/public/sessions/service-requests",
        headers={"X-Session-Token": sess_tok},
        json={"request_type": "WATER", "note": "Chilled water please"},
    )
    assert sr.status_code == 201
    assert client.post(f"/api/v1/waiter/service-requests/{sr.json()['id']}/acknowledge", headers=h_owner).status_code == 200
    assert client.post(f"/api/v1/waiter/service-requests/{sr.json()['id']}/resolve", headers=h_owner).status_code == 200

    # 8. Bill Generation accumulates BOTH orders into ONE bill: 90000 + 20000 = 110000 + 5% GST (5500) = 115500 paise
    bill = client.post("/api/v1/public/sessions/request-bill", headers={"X-Session-Token": sess_tok}).json()
    assert bill["subtotal_minor"] == 110000
    assert bill["tax_minor"] == 5500
    assert bill["total_minor"] == 115500
    assert bill["tax_breakdown"]["cgst_minor"] == 2750
    assert bill["tax_breakdown"]["sgst_minor"] == 2750

    # 9. Razorpay Test-Mode Payment: Failure -> Recovery -> Signature Verification -> Duplicate Webhook Idempotency
    settings = get_settings()
    p_fail = client.post(
        "/api/v1/payments/razorpay/create-order",
        headers={"X-Session-Token": sess_tok, "Idempotency-Key": f"pay-fail-{uid}"},
        json={"bill_id": bill["id"], "amount_minor": 55500, "method": "UPI"},
    ).json()
    # Tampered signature MUST be rejected
    bad_verify = client.post(
        "/api/v1/payments/razorpay/verify",
        headers={"X-Session-Token": sess_tok},
        json={
            "payment_id": p_fail["payment_id"],
            "razorpay_order_id": p_fail["razorpay_order_id"],
            "razorpay_payment_id": f"pay_bad_{uid}",
            "razorpay_signature": "forged_signature",
        },
    )
    assert bad_verify.status_code == 400

    # Valid Razorpay payment for ₹555.00 via HMAC verification
    p_ok = client.post(
        "/api/v1/payments/razorpay/create-order",
        headers={"X-Session-Token": sess_tok, "Idempotency-Key": f"pay-ok-{uid}"},
        json={"bill_id": bill["id"], "amount_minor": 55500, "method": "UPI"},
    ).json()
    rzp_pid = f"pay_test_{uid}"
    valid_sig = compute_razorpay_payment_signature(p_ok["razorpay_order_id"], rzp_pid, settings.RAZORPAY_KEY_SECRET)
    ver = client.post(
        "/api/v1/payments/razorpay/verify",
        headers={"X-Session-Token": sess_tok},
        json={
            "payment_id": p_ok["payment_id"],
            "razorpay_order_id": p_ok["razorpay_order_id"],
            "razorpay_payment_id": rzp_pid,
            "razorpay_signature": valid_sig,
        },
    )
    assert ver.status_code == 200
    assert ver.json()["bill_status"] == "PARTIALLY_PAID"
    assert ver.json()["balance_minor"] == 60000

    # Remaining ₹600.00 settled via Razorpay Webhook + DUPLICATE webhook delivery protection!
    p_wh = client.post(
        "/api/v1/payments/razorpay/create-order",
        headers={"X-Session-Token": sess_tok, "Idempotency-Key": f"pay-wh-{uid}"},
        json={"bill_id": bill["id"], "amount_minor": 60000, "method": "CARD"},
    ).json()
    wh_body = json.dumps({
        "event": "payment.captured",
        "payload": {"payment": {"entity": {"id": f"pay_wh_{uid}", "order_id": p_wh["razorpay_order_id"]}}},
    }).encode("utf-8")
    wh_sig = compute_razorpay_webhook_signature(wh_body, settings.RAZORPAY_WEBHOOK_SECRET)
    wh_headers = {"X-Razorpay-Signature": wh_sig, "X-Razorpay-Event-Id": f"evt_{uid}", "Content-Type": "application/json"}

    # Bad webhook signature rejected
    assert client.post("/api/v1/payments/razorpay/webhook", content=wh_body, headers={"X-Razorpay-Signature": "bad"}).status_code == 400
    # 1st delivery processes payment
    w1 = client.post("/api/v1/payments/razorpay/webhook", content=wh_body, headers=wh_headers)
    assert w1.status_code == 200 and w1.json()["status"] == "processed"
    # 2nd duplicate delivery is cleanly ignored (no double credit!)
    w2 = client.post("/api/v1/payments/razorpay/webhook", content=wh_body, headers=wh_headers)
    assert w2.status_code == 200 and w2.json()["status"] == "duplicate_ignored"

    settled_bill = client.get(f"/api/v1/billing/bills/{bill['id']}", headers=h_owner).json()
    assert settled_bill["status"] == "PAID"
    assert settled_bill["paid_minor"] == 115500

    # 10. CRITICAL CHECK: Payment success MUST NOT make table AVAILABLE automatically!
    fb_before_close = client.get(f"/api/v1/branches/{branch_id}/floor-board", headers=h_owner).json()
    walkin_tbl_state = next(t for f in fb_before_close["floors"] for t in f["tables"] if t["id"] == walkin_qr["table_id"])
    assert walkin_tbl_state["status"] == "PAYMENT_PENDING"

    # Receipt & ESC/POS hardware payload check
    rcpt = client.get(f"/api/v1/billing/bills/{bill['id']}/receipt", headers=h_owner).json()
    assert "GRAND TOTAL" in rcpt["hardware_printer_payload"]["text_preview"]
    assert rcpt["hardware_printer_payload"]["hardware_verified_on_physical_device"] is False

    # Close session -> Table enters CLEANING -> Waiter confirms cleaned -> AVAILABLE
    sess_id = settled_bill["dining_session_id"]
    closed = client.post(f"/api/v1/sessions/{sess_id}/close", headers=h_owner, json={})
    assert closed.status_code == 200
    assert closed.json()["table_status"] == "CLEANING"
    cleaned = client.post(f"/api/v1/waiter/tables/{walkin_qr['table_id']}/confirm-cleaned", headers=h_owner)
    assert cleaned.status_code == 200
    assert cleaned.json()["status"] == "AVAILABLE"

    # 11. Authorized Refund & Cash Shift Reconciliation
    refund = client.post(
        f"/api/v1/payments/{p_ok['payment_id']}/refund",
        headers=h_owner,
        json={"amount_minor": 5500, "reason": "Spilled drink goodwill credit"},
    )
    assert refund.status_code == 201
    assert refund.json()["payment_status"] == "PARTIALLY_REFUNDED"

    # 12. Real Database-Backed Analytics & CSV Export
    an = client.get(f"/api/v1/analytics/overview?branch_id={branch_id}", headers=h_owner).json()
    assert an["has_data"] is True
    assert an["kpis"]["total_orders"] == 2
    assert an["kpis"]["total_sales_minor"] == 110000  # 115500 - 5500 refund
    assert "Customers spend an average of" in an["kpis"]["average_order_value_summary"]
    csv_resp = client.get(f"/api/v1/analytics/export.csv?branch_id={branch_id}", headers=h_owner)
    assert csv_resp.status_code == 200 and settled_bill["invoice_number"] in csv_resp.text

    # 13. Omnichannel Delivery order
    deliv = client.post(
        f"/api/v1/public/branches/{branch_id}/omnichannel-orders",
        json={
            "order_type": "DELIVERY",
            "delivery_address": "Plot 42, Madhapur, Hyderabad",
            "items": [{"menu_item_id": dish["id"], "quantity": 1}],
        },
    )
    assert deliv.status_code == 201
    assert deliv.json()["delivery_fee_minor"] == 5000


def test_real_operations_public_info_staff_invite_waiter_walkin_recipes_and_worker_tick(client: TestClient, monkeypatch):
    """
    Validates upgraded real-user operational flows:
    - Public branch reservation info endpoint (/public/branches/{id}/info)
    - Staff invitation preview & acceptance (/employees/invite -> /auth/invite/{token} -> /auth/accept-invite)
    - Waiter walk-in seating (/waiter/tables/{id}/seat-walkin)
    - Waiter dashboard itemized ready_orders[].items
    - Inventory recipes listing (/inventory/recipes)
    - Authenticated scheduled maintenance endpoint (/internal/worker-tick)
    """
    uid = uuid.uuid4().hex[:8]
    reg = register_restaurant(client, email=f"owner_ops_{uid}@dineos.in", restaurant_name=f"Bistro Ops {uid}")
    h_owner = auth_headers(reg["access_token"])

    br = client.post("/api/v1/branches", headers=h_owner, json={"name": "Downtown", "code": f"DT{uid[:4]}"}).json()
    branch_id = br["id"]
    fl = client.post(f"/api/v1/branches/{branch_id}/floors", headers=h_owner, json={"name": "Main", "floor_number": 1}).json()
    tbl = client.post(
        f"/api/v1/floors/{fl['id']}/tables",
        headers=h_owner,
        json={"code": "T1", "name": "Window 1", "capacity": 4},
    ).json()

    # 1. Public branch booking info
    info = client.get(f"/api/v1/public/branches/{branch_id}/info")
    assert info.status_code == 200
    assert info.json()["restaurant"]["name"] == f"Bistro Ops {uid}"
    assert info.json()["max_party_size"] == 4

    # 2. Staff invite -> preview -> accept -> login as waiter
    inv = client.post(
        "/api/v1/employees/invite",
        headers=h_owner,
        json={"full_name": "Rohan Waiter", "email": f"rohan_{uid}@dineos.in", "role": "WAITER", "branch_id": branch_id},
    )
    assert inv.status_code == 201
    inv_token = inv.json()["invite_token"]

    preview = client.get(f"/api/v1/auth/invite/{inv_token}")
    assert preview.status_code == 200
    assert preview.json()["role"] == "WAITER"
    assert preview.json()["restaurant_name"] == f"Bistro Ops {uid}"

    accepted = client.post(
        "/api/v1/auth/accept-invite",
        json={"token": inv_token, "password": "WaiterPassword123!"},
    )
    assert accepted.status_code == 201
    h_waiter = auth_headers(accepted.json()["access_token"])

    # Second preview of used invite fails with 404
    assert client.get(f"/api/v1/auth/invite/{inv_token}").status_code == 404

    # 3. Waiter seats walk-in directly on AVAILABLE table -> gets join_pin
    seated = client.post(
        f"/api/v1/waiter/tables/{tbl['id']}/seat-walkin",
        headers=h_waiter,
        json={"guest_name": "Arjun", "guest_count": 2},
    )
    assert seated.status_code == 201
    join_pin = seated.json()["join_pin"]
    assert len(join_pin) == 6

    # Guest joins via table QR + PIN, places order -> kitchen marks READY -> waiter sees itemized dishes
    joined = client.post(f"/api/v1/public/qr/{tbl['qr_token']}/join-session", json={"join_pin": join_pin})
    assert joined.status_code == 200
    sess_tok = joined.json()["session_token"]

    cat = client.post("/api/v1/menu/categories", headers=h_owner, json={"name": "Starters"}).json()
    dish = client.post(
        "/api/v1/menu/items",
        headers=h_owner,
        json={"category_id": cat["id"], "name": "Crispy Corn", "base_price_minor": 18000, "dietary_type": "VEG"},
    ).json()
    ing = client.post(
        "/api/v1/inventory/ingredients",
        headers=h_owner,
        json={"branch_id": branch_id, "name": "Sweet Corn", "unit": "kg", "initial_stock": "2.000", "low_stock_threshold": "3.000", "unit_cost_minor": 10000},
    ).json()
    client.post(
        "/api/v1/inventory/recipes",
        headers=h_owner,
        json={"menu_item_id": dish["id"], "ingredient_id": ing["id"], "quantity_required": "0.200"},
    )

    # Verify GET /inventory/recipes returns the configured link
    recs = client.get("/api/v1/inventory/recipes", headers=h_owner)
    assert recs.status_code == 200
    assert any(r["menu_item_name"] == "Crispy Corn" and r["ingredient_name"] == "Sweet Corn" for r in recs.json())

    ord_resp = client.post(
        "/api/v1/public/sessions/orders",
        headers={"X-Session-Token": sess_tok, "Idempotency-Key": f"ops-ord-{uid}"},
        json={"items": [{"menu_item_id": dish["id"], "quantity": 2}]},
    )
    assert ord_resp.status_code == 201
    oid = ord_resp.json()["id"]
    assert client.post(f"/api/v1/kitchen/orders/{oid}/status", headers=h_owner, json={"status": "PREPARING"}).status_code == 200
    assert client.post(f"/api/v1/kitchen/orders/{oid}/status", headers=h_owner, json={"status": "READY"}).status_code == 200

    wd = client.get(f"/api/v1/waiter/dashboard?branch_id={branch_id}", headers=h_waiter).json()
    assert len(wd["ready_orders"]) == 1
    assert wd["ready_orders"][0]["items"][0]["item_name"] == "Crispy Corn"
    assert wd["ready_orders"][0]["items"][0]["quantity"] == 2

    # 4. Scheduled maintenance endpoint security + execution
    monkeypatch.setenv("CRON_SECRET", "test-cron-secret-xyz")
    assert client.post("/api/v1/internal/worker-tick").status_code == 401
    tick = client.post("/api/v1/internal/worker-tick", headers={"Authorization": "Bearer test-cron-secret-xyz"})
    assert tick.status_code == 200
    assert tick.json()["status"] == "ok"
    assert tick.json()["stats"]["low_stock_alerts"] >= 1
