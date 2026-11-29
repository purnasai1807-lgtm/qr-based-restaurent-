# Known Issues & Environment Limitations — DineOS

Track active issues, environment caveats, and commercial launch prerequisites transparently.

## Environment Limitations Verified During Build
1. **Docker Desktop & Local PostgreSQL 18 Service Stopped**:
   - Docker Desktop daemon is not running and Windows PostgreSQL 18 `initdb.exe` exits with `0xC0000409` in non-interactive shells on this machine.
   - All SQLAlchemy models, Alembic migrations (`JSONB` variants, partial unique indexes, `SELECT ... FOR UPDATE`), `infrastructure/docker-compose.yml`, `.github/workflows/ci.yml`, and `infrastructure/scripts/backup_db.*` target **PostgreSQL** natively.
   - Local development & automated tests in this session ran against real Alembic-migrated SQLite-WAL (`PRAGMA foreign_keys=ON`, `PRAGMA journal_mode=WAL`, partial unique indexes `uq_active_session_per_table` & `uq_active_qr_per_table`, plus `distributed_lock` critical-section locking).
   - **Action before staging/production**: Run `alembic upgrade head`, `pytest tests/backend`, and `backup_db` / `restore_db` against live PostgreSQL 16/18 (automated in `.github/workflows/ci.yml`).
2. **Redis Daemon Not Running Locally**:
   - Full `redis-py` integration (rate limiting, cache, distributed locks) is implemented in `apps/api/app/core/redis_store.py` and activates automatically when `REDIS_URL` is provided; single-node local dev falls back cleanly to thread-safe in-memory coordination.
3. **Interactive Chrome E2E Runner Unavailable in Session**:
   - Playwright E2E test specs (`tests/e2e/dineos.spec.ts`) are authored and live SSR HTTP 200 checks + Vitest (4/4) + Next.js production build + Pytest E2E (13/13) all passed.
   - Live interactive Chrome DevTools verification could not execute in this session because `chrome_devtools` MCP was not connected. Run `npx playwright test` against running local servers when Chrome/Playwright browsers are installed.
4. **Commercial Launch Prerequisites (External Approvals Required)**:
   - **Live Razorpay**: Currently locked to `RAZORPAY_MODE=test`. Live processing requires merchant KYC, production keys in a secret vault, and explicit commercial sign-off.
   - **Physical Hardware**: ESC/POS receipt payloads are generated in `apps/api/app/modules/billing/hardware.py` (`hardware_verified_on_physical_device: False`) and must be tested on actual thermal printers and cash drawers before rollout.
   - **Tax / Legal Review**: Indian GST rates, CGST/SGST splits, and invoice numbering are fully configurable and must be reviewed by a qualified tax professional before commercial production use.

## Measured Local Benchmark Capacity (`tests/load/run_load_test.py`)
Executed on local single-node Windows workstation (SQLite-WAL + FastAPI TestClient):
- **QR Resolution** (150 concurrent requests, 12 workers): `150/150 OK`, `93.3 req/s`, `p50=125.86ms`, `p95=180.08ms`, `p99=208.16ms`
- **Public Digital Menu** (150 concurrent requests, 12 workers): `150/150 OK`, `84.1 req/s`, `p50=132.11ms`, `p95=211.50ms`, `p99=267.84ms`
- **Concurrent Order Submissions** (60 concurrent requests, 8 workers across 20 sessions): `60/60 OK`, `53.1 req/s`, `p50=81.26ms`, `p95=473.60ms`, `p99=1017.76ms`

*Note*: SQLite single-writer serialization drives write tail latency (`p99=1017ms`) under heavy concurrent writes; production deployments on PostgreSQL 16/18 + PgBouncer + Redis eliminate single-file write contention.
