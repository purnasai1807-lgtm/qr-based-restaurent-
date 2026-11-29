from __future__ import annotations

import uuid
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta, timezone

from fastapi.testclient import TestClient

from tests.backend.conftest import auth_headers, register_restaurant


def test_concurrent_qr_scans_never_create_duplicate_active_sessions(client: TestClient):
    uid = uuid.uuid4().hex[:8]
    owner = register_restaurant(client, email=f"conc_{uid}@dineos-test.in", restaurant_name=f"Conc Resto {uid}")
    h = auth_headers(owner["access_token"])
    br = client.post("/api/v1/branches", headers=h, json={"name": "Main", "code": f"C{uid[:3]}"}).json()
    fl = client.post(f"/api/v1/branches/{br['id']}/floors", headers=h, json={"name": "F1", "floor_number": 1}).json()
    tbl = client.post(f"/api/v1/floors/{fl['id']}/tables", headers=h, json={"code": "T1", "name": "Table 1", "capacity": 4}).json()

    def scan_and_start(i: int) -> int:
        r = client.post(
            f"/api/v1/public/qr/{tbl['qr_token']}/start-session",
            json={"guest_count": 2, "guest_name": f"Guest {i}"},
        )
        return r.status_code

    with ThreadPoolExecutor(max_workers=6) as pool:
        codes = list(pool.map(scan_and_start, range(6)))

    assert codes.count(201) == 1, f"Expected exactly 1 session created, got status codes: {codes}"
    assert codes.count(409) == 5, f"Expected 5 conflict rejections, got: {codes}"

    active = client.get(f"/api/v1/sessions?branch_id={br['id']}&active_only=true", headers=h).json()
    assert len(active) == 1


def test_concurrent_reservations_prevent_double_booking_same_table(client: TestClient):
    uid = uuid.uuid4().hex[:8]
    owner = register_restaurant(client, email=f"resconc_{uid}@dineos-test.in", restaurant_name=f"ResConc {uid}")
    h = auth_headers(owner["access_token"])
    br = client.post("/api/v1/branches", headers=h, json={"name": "Main", "code": f"R{uid[:3]}"}).json()
    fl = client.post(f"/api/v1/branches/{br['id']}/floors", headers=h, json={"name": "F1", "floor_number": 1}).json()
    # Only ONE table in branch -> 5 concurrent bookings for the same slot MUST only allow 1!
    client.post(f"/api/v1/floors/{fl['id']}/tables", headers=h, json={"code": "ONLY1", "name": "Only Table", "capacity": 4})

    slot = (datetime.now(timezone.utc) + timedelta(hours=3)).isoformat()

    def book(i: int) -> int:
        r = client.post(
            f"/api/v1/public/branches/{br['id']}/reservations",
            json={
                "branch_id": br["id"],
                "guest_name": f"Booker {i}",
                "guest_phone": f"+9190000000{i:02d}",
                "party_size": 4,
                "start_time": slot,
            },
        )
        return r.status_code

    with ThreadPoolExecutor(max_workers=5) as pool:
        codes = list(pool.map(book, range(5)))

    assert codes.count(201) == 1, f"Double booking detected! Status codes: {codes}"
    assert codes.count(409) == 4
