from __future__ import annotations

from datetime import datetime, timedelta, timezone

from fastapi.testclient import TestClient

from tests.backend.conftest import auth_headers, register_restaurant


def test_all_17_modules_end_to_end_production_guarantees(client: TestClient):
    """
    Comprehensive end-to-end verification across all DineOS modules:
    Auth & Invites, Restaurant & Onboarding, Hierarchy & Tables, QR, Reservations & Waitlist,
    Menu & Variants/Addons + RBAC, Orders & Auto-Bill Sync, KDS, Waiter Payment & Cleaning,
    POS Billing/Discounts/Splits/Cash Shifts/Refunds, Inventory/Recipes/Suppliers/POs,
    Customers/Loyalty/Privacy/Post-Close Feedback/Complaints/Promotions, Analytics & CSV,
    and SaaS Subscription/Notifications/Support/Audit Integrity.
    """
    # 1. AUTH & ONBOARDING + RESTAURANT SETTINGS
    owner = register_restaurant(client, email="allmods@dineos.in", restaurant_name="Emerald Courtyard")
    owner_hdr = auth_headers(owner["access_token"])

    # Refresh token flow
    ref = client.post("/api/v1/auth/refresh", json={"refresh_token": owner["refresh_token"]})
    assert ref.status_code == 200 and ref.json()["access_token"]

    # Update restaurant GST + loyalty + feedback settings
    upd = client.patch(
        "/api/v1/restaurant",
        headers=owner_hdr,
        json={
            "address": "14 Jubilee Hills, Hyderabad",
            "gstin": "36ABCDE1234F1Z5",
            "default_tax_rate_bps": 500,
            "service_charge_bps": 500,
            "loyalty_enabled": True,
            "feedback_enabled": True,
        },
    )
    assert upd.status_code == 200

    # 2. HIERARCHY (BRANCH, FLOOR, BULK TABLES, MERGE) & QR
    br = client.post("/api/v1/branches", headers=owner_hdr, json={"name": "Jubilee Flagship", "code": "JUB"})
    assert br.status_code == 201
    branch_id = br.json()["id"]

    fl = client.post(f"/api/v1/branches/{branch_id}/floors", headers=owner_hdr, json={"name": "Main Hall", "floor_number": 1})
    assert fl.status_code == 201
    floor_id = fl.json()["id"]

    bulk = client.post(f"/api/v1/floors/{floor_id}/tables/bulk", headers=owner_hdr, json={"count": 3, "prefix": "T", "capacity": 4})
    assert bulk.status_code == 201
    tables = bulk.json()["tables"]
    t1, t2, t3 = tables[0], tables[1], tables[2]

    # Complete onboarding
    done_ob = client.post("/api/v1/restaurant/onboarding/complete", headers=owner_hdr)
    assert done_ob.status_code == 200

    # Verify onboarding single-call payload
    ob_get = client.get("/api/v1/restaurant/onboarding", headers=owner_hdr)
    assert ob_get.status_code == 200 and ob_get.json()["counts"]["tables"] == 3

    # 3. EMPLOYEES (INVITE LINK + ACCEPT + RBAC + DEACTIVATE SESSION REVOCATION)
    inv = client.post(
        "/api/v1/employees/invite",
        headers=owner_hdr,
        json={"full_name": "Kiran Waiter", "email": "kiran.waiter@dineos.in", "role": "WAITER", "branch_id": branch_id},
    )
    assert inv.status_code == 201
    inv_data = inv.json()
    assert "/invite/" in inv_data["invite_url"]

    prev = client.get(f"/api/v1/auth/invite/{inv_data['invite_token']}")
    assert prev.status_code == 200 and prev.json()["role"] == "WAITER"

    accepted = client.post(
        "/api/v1/auth/accept-invite",
        json={"token": inv_data["invite_token"], "password": "WaiterPassword#2026"},
    )
    assert accepted.status_code == 201
    waiter_hdr = auth_headers(accepted.json()["access_token"])
    waiter_id = accepted.json()["user"]["id"]

    # Reject duplicate invite for existing account email
    dup_inv = client.post(
        "/api/v1/employees/invite",
        headers=owner_hdr,
        json={"full_name": "Kiran Again", "email": "kiran.waiter@dineos.in", "role": "WAITER"},
    )
    assert dup_inv.status_code == 409

    # 4. MENU MANAGEMENT + STRICT ADMIN/MANAGER-ONLY PRICE RBAC
    cat = client.post("/api/v1/menu/categories", headers=owner_hdr, json={"name": "Mains"})
    assert cat.status_code == 201
    cat_id = cat.json()["id"]

    # Waiter MUST be blocked from adding menu items/prices
    waiter_menu_try = client.post(
        "/api/v1/menu/items",
        headers=waiter_hdr,
        json={"category_id": cat_id, "name": "Unauthorized Dish", "base_price_minor": 10000},
    )
    assert waiter_menu_try.status_code == 403

    dish = client.post(
        "/api/v1/menu/items",
        headers=owner_hdr,
        json={
            "category_id": cat_id,
            "name": "Hyderabadi Dum Biryani",
            "base_price_minor": 40000,
            "dietary_type": "NON_VEG",
            "kitchen_station": "BIRYANI",
            "variants": [{"name": "Regular", "price_delta_minor": 0, "is_default": True}, {"name": "Family Pack", "price_delta_minor": 30000}],
            "addons": [{"name": "Double Masala", "price_minor": 5000}],
        },
    )
    assert dish.status_code == 201
    dish_id = dish.json()["id"]
    addon_id = dish.json()["addons"][0]["id"]

    # 5. INVENTORY: INGREDIENT + RECIPE AUTO-DEDUCTION + SUPPLIER + PO RECEIVE
    ing = client.post(
        "/api/v1/inventory/ingredients",
        headers=owner_hdr,
        json={"branch_id": branch_id, "name": "Basmati Rice", "unit": "kg", "initial_stock": "10.000", "low_stock_threshold": "2.000", "unit_cost_minor": 15000},
    )
    assert ing.status_code == 201
    ing_id = ing.json()["id"]

    rec = client.post(
        "/api/v1/inventory/recipes",
        headers=owner_hdr,
        json={"menu_item_id": dish_id, "ingredient_id": ing_id, "quantity_required": "0.250"},
    )
    assert rec.status_code == 201

    sup = client.post("/api/v1/inventory/suppliers", headers=owner_hdr, json={"name": "Deccan Grains", "phone": "+919000011111"})
    assert sup.status_code == 201
    po = client.post(
        "/api/v1/inventory/purchase-orders",
        headers=owner_hdr,
        json={"branch_id": branch_id, "supplier_id": sup.json()["id"], "items": [{"ingredient_id": ing_id, "quantity_ordered": "5.000", "unit_cost_minor": 14500}]},
    )
    assert po.status_code == 201
    po_recv = client.post(f"/api/v1/inventory/purchase-orders/{po.json()['id']}/receive", headers=owner_hdr)
    assert po_recv.status_code == 200

    # 6. RESERVATIONS & WAITLIST
    future_slot = (datetime.now(timezone.utc) + timedelta(hours=3)).isoformat()
    pub_res = client.post(
        f"/api/v1/public/branches/{branch_id}/reservations",
        json={"branch_id": branch_id, "guest_name": "Meera Nair", "guest_phone": "+919876500001", "party_size": 2, "start_time": future_slot},
    )
    assert pub_res.status_code == 201
    res_id = pub_res.json()["id"]
    cancel_res = client.post(f"/api/v1/reservations/{res_id}/cancel", headers=owner_hdr)
    assert cancel_res.status_code == 200

    wl = client.post("/api/v1/waitlist", headers=owner_hdr, json={"branch_id": branch_id, "guest_name": "Arjun Rao", "guest_phone": "+919876500002", "party_size": 3})
    assert wl.status_code == 201
    assert client.post(f"/api/v1/waitlist/{wl.json()['id']}/notify", headers=owner_hdr).status_code == 200
    assert client.post(f"/api/v1/waitlist/{wl.json()['id']}/seat", headers=owner_hdr, json={"table_id": t3["id"]}).status_code == 200

    # 7. QR SESSION -> ORDER -> AUTO RECIPE DEDUCTION -> KDS -> AUTO BILL SYNC ON 2ND ORDER & CANCEL
    qr_tok = t1["qr_token"]
    started = client.post(f"/api/v1/public/qr/{qr_tok}/start-session", json={"guest_count": 2, "guest_name": "Rohan"})
    assert started.status_code == 201
    sess_tok = started.json()["session_token"]
    sess_hdr = {"X-Session-Token": sess_tok}

    # Place order #1 (2x Biryani with addon = 2 * 450 = 900 Rs = 90000 paise)
    o1 = client.post(
        "/api/v1/public/sessions/orders",
        headers={**sess_hdr, "Idempotency-Key": "ord-key-1"},
        json={"items": [{"menu_item_id": dish_id, "quantity": 2, "addon_ids": [addon_id]}]},
    )
    assert o1.status_code == 201
    order1_id = o1.json()["id"]

    # Confirm Basmati Rice deducted by 0.500 kg (10 + 5 - 0.5 = 14.500)
    inv_after = client.get(f"/api/v1/inventory/ingredients?branch_id={branch_id}", headers=owner_hdr).json()
    rice_row = next(i for i in inv_after["ingredients"] if i["id"] == ing_id)
    assert float(rice_row["current_stock"]) == 14.5

    # KDS workflow: PLACED -> PREPARING -> READY -> Waiter SERVED
    assert client.post(f"/api/v1/kitchen/orders/{order1_id}/status", headers=owner_hdr, json={"status": "PREPARING"}).status_code == 200
    assert client.post(f"/api/v1/kitchen/orders/{order1_id}/status", headers=owner_hdr, json={"status": "READY"}).status_code == 200
    assert client.post(f"/api/v1/waiter/orders/{order1_id}/serve", headers=waiter_hdr).status_code == 200

    # Request bill -> bill total matches Order #1 (subtotal 90000)
    b_req = client.post("/api/v1/public/sessions/request-bill", headers=sess_hdr)
    assert b_req.status_code == 201
    bill_id = b_req.json()["id"]
    first_total = b_req.json()["total_minor"]
    assert b_req.json()["subtotal_minor"] == 90000

    # Place Order #2 while OPEN bill exists -> bill auto-syncs to subtotal 130000!
    o2 = client.post(
        "/api/v1/public/sessions/orders",
        headers={**sess_hdr, "Idempotency-Key": "ord-key-2"},
        json={"items": [{"menu_item_id": dish_id, "quantity": 1}]},
    )
    assert o2.status_code == 201
    b_after_o2 = client.get(f"/api/v1/billing/bills/{bill_id}", headers=owner_hdr).json()
    assert b_after_o2["subtotal_minor"] == 130000
    assert b_after_o2["total_minor"] > first_total

    # Cancel Order #2 -> bill auto-syncs back down to subtotal 90000!
    c_o2 = client.post(f"/api/v1/orders/{o2.json()['id']}/cancel", headers=owner_hdr, json={"reason": "Guest changed mind"})
    assert c_o2.status_code == 200
    b_after_cancel = client.get(f"/api/v1/billing/bills/{bill_id}", headers=owner_hdr).json()
    assert b_after_cancel["subtotal_minor"] == 90000
    assert b_after_cancel["total_minor"] == first_total

    # 8. PROMOTIONS + BILL DISCOUNT + CASH SHIFT + RECEIPT GATING + WAITER PAYMENT + CLEANING
    promo = client.post(
        "/api/v1/promotions",
        headers=owner_hdr,
        json={"code": "FEAST10", "name": "10% Off", "discount_type": "PERCENT_BPS", "discount_value": 1000, "min_order_minor": 50000},
    )
    assert promo.status_code == 201
    promo_id = promo.json()["id"]

    disc = client.post(
        f"/api/v1/billing/bills/{bill_id}/discount",
        headers=owner_hdr,
        json={"promotion_code": "FEAST10", "reason": "Dinner promo"},
    )
    assert disc.status_code == 200 and disc.json()["discount_minor"] == 9000

    # Pause & reactivate promo
    assert client.patch(f"/api/v1/promotions/{promo_id}", headers=owner_hdr, json={"is_active": False}).json()["is_active"] is False

    # Open cash shift
    shift = client.post("/api/v1/billing/cash-shifts/open", headers=owner_hdr, json={"branch_id": branch_id, "opening_cash_minor": 100000})
    assert shift.status_code == 201

    # Receipt MUST be forbidden (403) BEFORE payment
    assert client.get("/api/v1/public/sessions/receipt", headers=sess_hdr).status_code == 403

    # Waiter collects CASH payment -> unlocks receipt + updates cash shift expected balance
    sess_curr = client.get("/api/v1/public/sessions/current", headers=sess_hdr).json()
    paid_res = client.post(
        f"/api/v1/waiter/sessions/{sess_curr['id']}/collect-payment",
        headers=waiter_hdr,
        json={"method": "CASH"},
    )
    assert paid_res.status_code == 201 and paid_res.json()["bill_status"] == "PAID"

    # Receipt NOW succeeds (200)
    rcpt = client.get("/api/v1/public/sessions/receipt", headers=sess_hdr)
    assert rcpt.status_code == 200 and rcpt.json()["bill"]["status"] == "PAID"

    # Close session -> table moves to CLEANING (never AVAILABLE) -> confirm cleaned -> AVAILABLE
    closed = client.post(f"/api/v1/sessions/{sess_curr['id']}/close", headers=waiter_hdr, json={})
    assert closed.status_code == 200 and closed.json()["table_status"] == "CLEANING"
    cleaned = client.post(f"/api/v1/waiter/tables/{t1['id']}/confirm-cleaned", headers=waiter_hdr)
    assert cleaned.status_code == 200 and cleaned.json()["status"] == "AVAILABLE"

    # Close cash shift & verify exact reconciliation
    shift_closed = client.post(
        f"/api/v1/billing/cash-shifts/{shift.json()['id']}/close",
        headers=owner_hdr,
        json={"actual_cash_minor": 100000 + paid_res.json()["paid_minor"]},
    )
    assert shift_closed.status_code == 200 and shift_closed.json()["discrepancy_minor"] == 0

    # 9. POST-CLOSE CUSTOMER FEEDBACK + DUPLICATE GUARD + COMPLAINT RESOLUTION + CRM/LOYALTY/PRIVACY
    fb = client.post(
        "/api/v1/public/sessions/feedback",
        headers=sess_hdr,
        json={"rating": 4, "comment": "Food great, AC was warm", "is_complaint": True},
    )
    assert fb.status_code == 201
    # Duplicate submission blocked
    assert client.post("/api/v1/public/sessions/feedback", headers=sess_hdr, json={"rating": 5}).status_code == 409
    # Manager resolves complaint
    fb_res = client.patch(f"/api/v1/feedback/{fb.json()['id']}", headers=owner_hdr, json={"complaint_status": "RESOLVED"})
    assert fb_res.status_code == 200 and fb_res.json()["complaint_status"] == "RESOLVED"

    cust = client.post("/api/v1/customers", headers=owner_hdr, json={"full_name": "Rohan Kumar", "phone": "+919888877777", "consent_profile": True})
    assert cust.status_code == 201
    cid = cust.json()["id"]
    assert client.post(f"/api/v1/customers/{cid}/loyalty", headers=owner_hdr, json={"points_delta": 100, "reason": "First visit"}).json()["loyalty_points"] == 100
    assert client.get(f"/api/v1/customers/{cid}/export", headers=owner_hdr).status_code == 200
    assert client.delete(f"/api/v1/customers/{cid}/anonymize", headers=owner_hdr).status_code == 200

    # 10. ANALYTICS + CSV EXPORT + SUBSCRIPTION USAGE + SUPPORT TICKET + AUDIT INTEGRITY
    ov = client.get(f"/api/v1/analytics/overview?branch_id={branch_id}", headers=owner_hdr)
    assert ov.status_code == 200
    assert ov.json()["has_data"] is True
    assert ov.json()["kpis"]["total_sales_minor"] == paid_res.json()["paid_minor"]
    assert ov.json()["kpis"]["feedback_count"] == 1

    csv_resp = client.get(f"/api/v1/analytics/export.csv?branch_id={branch_id}", headers=owner_hdr)
    assert csv_resp.status_code == 200 and "Invoice Number" in csv_resp.text

    sub_resp = client.get("/api/v1/subscription", headers=owner_hdr)
    assert sub_resp.status_code == 200 and sub_resp.json()["usage"]["employees"] == 2

    tkt = client.post("/api/v1/support/tickets", headers=owner_hdr, json={"subject": "Printer setup", "description": "Need ESC/POS Bluetooth tips"})
    assert tkt.status_code == 201

    # Verify audit logs captured real non-null entity IDs for every newly created record
    audits = client.get("/api/v1/audit-logs", headers=owner_hdr).json()
    for action_name in ("CASH_SHIFT_OPENED", "WAITER_PAYMENT_COLLECTED", "EMPLOYEE_INVITED", "RESERVATION_CREATED"):
        matching = [a for a in audits if a["action"] == action_name]
        assert matching and matching[0]["entity_id"] is not None, f"Missing entity_id on {action_name}"

    # Verify employee deactivation immediately revokes JWT access
    assert client.post(f"/api/v1/employees/{waiter_id}/deactivate", headers=owner_hdr).status_code == 200
    assert client.get(f"/api/v1/waiter/dashboard?branch_id={branch_id}", headers=waiter_hdr).status_code == 401


def test_commercial_launch_password_reset_change_password_and_super_admin_bootstrap(client: TestClient, monkeypatch):
    """Verify change-password, forgot/reset password (with email dispatch), worker-tick GET/POST, and one-time Super Admin bootstrap."""
    owner = register_restaurant(client, email="founder.sec@dineos.in", restaurant_name="Saffron House")
    old_token = owner["access_token"]

    # 1. Change password -> revokes old JWT, returns fresh JWT
    ch = client.post(
        "/api/v1/auth/change-password",
        headers=auth_headers(old_token),
        json={"current_password": "StrongPassword#2026", "new_password": "NewStrongPassword#2026"},
    )
    assert ch.status_code == 200
    new_token = ch.json()["access_token"]
    assert client.get("/api/v1/auth/me", headers=auth_headers(old_token)).status_code == 401
    assert client.get("/api/v1/auth/me", headers=auth_headers(new_token)).status_code == 200

    # 2. Forgot password + Reset password (non-enumerating + one-time token + revokes old JWT)
    captured: dict[str, str] = {}

    def fake_send_reset(*, to_email: str, full_name: str, reset_url: str) -> bool:
        captured["email"] = to_email
        captured["reset_url"] = reset_url
        return True

    monkeypatch.setattr("app.modules.auth.router.send_password_reset_email", fake_send_reset)

    # Nonexistent email still returns 200 uniform response
    fp_missing = client.post("/api/v1/auth/forgot-password", json={"email": "nobody-here@dineos.in"})
    assert fp_missing.status_code == 200

    # Existing email dispatches reset link
    fp_ok = client.post("/api/v1/auth/forgot-password", json={"email": "founder.sec@dineos.in"})
    assert fp_ok.status_code == 200
    assert captured.get("email") == "founder.sec@dineos.in"
    raw_token = captured["reset_url"].split("/reset-password/")[-1]

    rst = client.post("/api/v1/auth/reset-password", json={"token": raw_token, "new_password": "ResetPassword#2026"})
    assert rst.status_code == 200

    # Replay of same reset token MUST fail
    assert client.post("/api/v1/auth/reset-password", json={"token": raw_token, "new_password": "AnotherPassword#2026"}).status_code == 400

    # Previous JWT revoked; login with reset password succeeds
    assert client.get("/api/v1/auth/me", headers=auth_headers(new_token)).status_code == 401
    assert client.post("/api/v1/auth/login", json={"email": "founder.sec@dineos.in", "password": "ResetPassword#2026"}).status_code == 200

    # 3. Scheduled maintenance worker-tick accepts both GET and POST with CRON_SECRET
    monkeypatch.setenv("CRON_SECRET", "test-cron-secret-value-123456")
    assert client.get("/api/v1/internal/worker-tick", headers={"Authorization": "Bearer wrong"}).status_code == 401
    assert client.get("/api/v1/internal/worker-tick", headers={"Authorization": "Bearer test-cron-secret-value-123456"}).status_code == 200
    assert client.post("/api/v1/internal/worker-tick", headers={"Authorization": "Bearer test-cron-secret-value-123456"}).status_code == 200

    # 4. One-time Founder Super Admin Bootstrap
    monkeypatch.setenv("SUPER_ADMIN_BOOTSTRAP_SECRET", "founder-bootstrap-secret-987654")
    st_before = client.get("/api/v1/saas/bootstrap-status").json()
    if not st_before["super_admin_exists"]:
        assert st_before["bootstrap_enabled"] is True
        bad = client.post(
            "/api/v1/saas/bootstrap-super-admin",
            headers={"X-Bootstrap-Secret": "wrong-secret"},
            json={"full_name": "Founder Admin", "email": "super.founder@dineos.in", "password": "FounderPassword#2026"},
        )
        assert bad.status_code == 401

        ok_bs = client.post(
            "/api/v1/saas/bootstrap-super-admin",
            headers={"X-Bootstrap-Secret": "founder-bootstrap-secret-987654"},
            json={"full_name": "Founder Admin", "email": "super.founder@dineos.in", "password": "FounderPassword#2026"},
        )
        assert ok_bs.status_code == 201
        sa_hdr = auth_headers(ok_bs.json()["access_token"])
        assert client.get("/api/v1/saas/dashboard", headers=sa_hdr).status_code == 200

        # Permanently locked on second attempt
        locked = client.post(
            "/api/v1/saas/bootstrap-super-admin",
            headers={"X-Bootstrap-Secret": "founder-bootstrap-secret-987654"},
            json={"full_name": "Second Admin", "email": "second.founder@dineos.in", "password": "FounderPassword#2026"},
        )
        assert locked.status_code == 409
        assert client.get("/api/v1/saas/bootstrap-status").json()["bootstrap_enabled"] is False
