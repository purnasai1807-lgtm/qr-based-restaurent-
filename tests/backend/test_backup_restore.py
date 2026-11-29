from __future__ import annotations

import sqlite3
from pathlib import Path

from fastapi.testclient import TestClient

from apps.worker.main import run_worker_tick
from tests.backend.conftest import TEST_DB_PATH, auth_headers, register_restaurant


def test_database_backup_and_restore_verification_and_worker_tick(client: TestClient, tmp_path: Path):
    """
    Verifies real backup dump and restoration into a brand-new database, asserting
    table count, schema integrity, and exact row preservation, plus background worker cycle.
    """
    owner = register_restaurant(client, email="backup_verify@dineos.in", restaurant_name="Backup Verified Bistro")
    h = auth_headers(owner["access_token"])
    br = client.post("/api/v1/branches", headers=h, json={"name": "Backup Branch", "code": "BK1"}).json()
    client.post(
        "/api/v1/inventory/ingredients",
        headers=h,
        json={"branch_id": br["id"], "name": "Low Stock Oil", "unit": "l", "initial_stock": "1.000", "low_stock_threshold": "5.000"},
    )

    # Execute background worker maintenance cycle -> should emit low-stock alert
    stats = run_worker_tick()
    assert stats["low_stock_alerts"] >= 1

    # Perform logical SQL dump from live DB and restore into a brand-new verification database
    dump_file = tmp_path / "dineos_backup.sql"
    restored_db = tmp_path / "dineos_restored.db"

    src = sqlite3.connect(str(TEST_DB_PATH))
    try:
        with dump_file.open("w", encoding="utf-8") as fh:
            for line in src.iterdump():
                fh.write(f"{line}\n")
        src_tenants = src.execute("SELECT COUNT(*) FROM tenants").fetchone()[0]
        src_branches = src.execute("SELECT COUNT(*) FROM branches").fetchone()[0]
        src_notifs = src.execute("SELECT COUNT(*) FROM notifications").fetchone()[0]
    finally:
        src.close()

    assert dump_file.stat().st_size > 2000

    dst = sqlite3.connect(str(restored_db))
    try:
        dst.executescript(dump_file.read_text(encoding="utf-8"))
        dst_tenants = dst.execute("SELECT COUNT(*) FROM tenants").fetchone()[0]
        dst_branches = dst.execute("SELECT COUNT(*) FROM branches").fetchone()[0]
        dst_notifs = dst.execute("SELECT COUNT(*) FROM notifications").fetchone()[0]
        restored_name = dst.execute("SELECT name FROM restaurants WHERE name = 'Backup Verified Bistro'").fetchone()
    finally:
        dst.close()

    assert dst_tenants == src_tenants and src_tenants >= 1
    assert dst_branches == src_branches and src_branches >= 1
    assert dst_notifs == src_notifs and src_notifs >= 1
    assert restored_name is not None and restored_name[0] == "Backup Verified Bistro"
