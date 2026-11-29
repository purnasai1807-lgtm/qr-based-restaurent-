"""
DineOS Load & Latency Benchmark Harness.
Measures actual p50, p95, p99 latency and throughput for QR resolution, menu reads, and concurrent order bursts.
"""
from __future__ import annotations

import os
import statistics
import sys
import time
import uuid
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "apps" / "api"))
sys.path.insert(0, str(ROOT))

os.environ["DATABASE_URL"] = f"sqlite:///{(ROOT / '.local' / 'load_test.db').as_posix()}"
os.environ["RATE_LIMIT_DEFAULT_PER_MINUTE"] = "100000"
os.environ["RATE_LIMIT_AUTH_PER_MINUTE"] = "100000"

from alembic import command
from alembic.config import Config
from fastapi.testclient import TestClient

from app.core.config import get_settings

get_settings.cache_clear()
from app.main import create_app


def percentile(values: list[float], pct: float) -> float:
    if not values:
        return 0.0
    ordered = sorted(values)
    idx = min(len(ordered) - 1, int(round((pct / 100.0) * (len(ordered) - 1))))
    return round(ordered[idx], 2)


def run_benchmark() -> None:
    db_file = ROOT / ".local" / "load_test.db"
    for s in ("", "-wal", "-shm"):
        p = Path(str(db_file) + s)
        if p.exists():
            p.unlink()
    cfg = Config(str(ROOT / "apps" / "api" / "alembic.ini"))
    cfg.set_main_option("script_location", str(ROOT / "apps" / "api" / "alembic"))
    cfg.set_main_option("sqlalchemy.url", os.environ["DATABASE_URL"])
    command.upgrade(cfg, "head")

    app = create_app()
    with TestClient(app) as client:
        uid = uuid.uuid4().hex[:6]
        reg = client.post(
            "/api/v1/auth/register-owner",
            json={
                "full_name": "Load Bench",
                "email": f"load_{uid}@dineos.in",
                "password": "StrongPassword#2026",
                "restaurant_name": "Load Test Bistro",
            },
        ).json()
        h = {"Authorization": f"Bearer {reg['access_token']}"}
        br = client.post("/api/v1/branches", headers=h, json={"name": "Main", "code": "LD1"}).json()
        fl = client.post(f"/api/v1/branches/{br['id']}/floors", headers=h, json={"name": "F1", "floor_number": 1}).json()
        bulk = client.post(f"/api/v1/floors/{fl['id']}/tables/bulk", headers=h, json={"count": 30, "prefix": "L", "capacity": 4}).json()
        cat = client.post("/api/v1/menu/categories", headers=h, json={"name": "All"}).json()
        item = client.post("/api/v1/menu/items", headers=h, json={"category_id": cat["id"], "name": "Biryani", "base_price_minor": 30000}).json()
        qr_tokens = [t["qr_token"] for t in bulk["tables"]]

        # Benchmark 1: 150 concurrent QR resolutions across 30 tables
        qr_latencies: list[float] = []

        def do_qr(i: int) -> int:
            tok = qr_tokens[i % len(qr_tokens)]
            t0 = time.perf_counter()
            r = client.get(f"/api/v1/public/qr/{tok}")
            qr_latencies.append((time.perf_counter() - t0) * 1000.0)
            return r.status_code

        t_start = time.perf_counter()
        with ThreadPoolExecutor(max_workers=12) as pool:
            qr_codes = list(pool.map(do_qr, range(150)))
        qr_total_s = time.perf_counter() - t_start

        # Benchmark 2: 150 concurrent menu reads
        menu_latencies: list[float] = []

        def do_menu(i: int) -> int:
            tok = qr_tokens[i % len(qr_tokens)]
            t0 = time.perf_counter()
            r = client.get(f"/api/v1/public/qr/{tok}/menu")
            menu_latencies.append((time.perf_counter() - t0) * 1000.0)
            return r.status_code

        t_start = time.perf_counter()
        with ThreadPoolExecutor(max_workers=12) as pool:
            menu_codes = list(pool.map(do_menu, range(150)))
        menu_total_s = time.perf_counter() - t_start

        # Benchmark 3: Start 20 sessions and place 60 concurrent orders
        sessions = [
            client.post(f"/api/v1/public/qr/{qr_tokens[i]}/start-session", json={"guest_count": 2}).json()["session_token"]
            for i in range(20)
        ]
        order_latencies: list[float] = []

        def do_order(i: int) -> int:
            st = sessions[i % len(sessions)]
            t0 = time.perf_counter()
            r = client.post(
                "/api/v1/public/sessions/orders",
                headers={"X-Session-Token": st, "Idempotency-Key": f"load-ord-{i}"},
                json={"items": [{"menu_item_id": item["id"], "quantity": 1}]},
            )
            order_latencies.append((time.perf_counter() - t0) * 1000.0)
            return r.status_code

        t_start = time.perf_counter()
        with ThreadPoolExecutor(max_workers=8) as pool:
            order_codes = list(pool.map(do_order, range(60)))
        order_total_s = time.perf_counter() - t_start

        print("=== DineOS Load & Latency Report ===")
        print(f"QR Resolve (150 reqs, 12 workers):  ok={qr_codes.count(200)}/150 | rps={150/qr_total_s:.1f} | p50={percentile(qr_latencies,50)}ms | p95={percentile(qr_latencies,95)}ms | p99={percentile(qr_latencies,99)}ms")
        print(f"Menu Read  (150 reqs, 12 workers):  ok={menu_codes.count(200)}/150 | rps={150/menu_total_s:.1f} | p50={percentile(menu_latencies,50)}ms | p95={percentile(menu_latencies,95)}ms | p99={percentile(menu_latencies,99)}ms")
        print(f"Orders     (60 reqs,   8 workers):  ok={order_codes.count(201)}/60  | rps={60/order_total_s:.1f} | p50={percentile(order_latencies,50)}ms | p95={percentile(order_latencies,95)}ms | p99={percentile(order_latencies,99)}ms")

        assert qr_codes.count(200) == 150
        assert menu_codes.count(200) == 150
        assert order_codes.count(201) == 60


if __name__ == "__main__":
    run_benchmark()
