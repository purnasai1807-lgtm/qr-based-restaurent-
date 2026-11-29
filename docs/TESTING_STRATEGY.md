# Testing Strategy — DineOS

## 1. Test Pyramid & Suites

| Layer | Tooling | Scope | Location |
|---|---|---|---|
| **Backend Unit Tests** | Pytest | Table state machine, integer money/GST calculation, Razorpay HMAC verification, reservation overlap math, RBAC matrix | `tests/backend/test_unit_*.py` |
| **Backend Integration Tests** | Pytest + FastAPI TestClient + Real PostgreSQL 18 | Full lifecycle: registration, onboarding, 30-table bulk QR scenario, reservation check-in, reserved-table protection, multi-order session billing, KDS, waiter ops, POS cash shifts, Razorpay webhooks, refunds, inventory, analytics, SaaS limits | `tests/backend/test_e2e_workflows.py` |
| **Tenant Isolation & Security Tests** | Pytest + Real PostgreSQL | Restaurant A vs Restaurant B cross-tenant access attempts across all endpoints, RBAC privilege escalation, Support Admin financial denial, token revocation, SQLi/input validation | `tests/backend/test_tenant_isolation.py`, `tests/backend/test_security_rbac.py` |
| **Concurrency & Race Tests** | Pytest + ThreadPoolExecutor + Real PostgreSQL | Simultaneous QR table scans (zero duplicate active sessions), concurrent overlapping reservations, simultaneous bill closure, duplicate Razorpay webhook delivery, order idempotency retries | `tests/backend/test_concurrency.py` |
| **Backup & Restore Verification** | Pytest + `pg_dump` + `psql` | Dump live PostgreSQL database, restore into fresh database, verify row counts & data integrity | `tests/backend/test_backup_restore.py` |
| **Load & Latency Benchmarks** | Python async load harness | Concurrent QR scans, menu reads, and order submissions with p50/p95/p99 latency report | `tests/load/run_load_test.py` |
| **Frontend Tests & E2E** | Vitest + Next.js Build + Playwright | Component unit tests, TypeScript/Next build validation, and full browser E2E flows (Owner onboarding, Customer QR menu/order, KDS, Waiter, POS) | `apps/web/`, `tests/e2e/` |

## 2. Mandatory Acceptance Scenario
1. Restaurant A creates 1 branch, 3 floors, 10 tables per floor → 30 distinct opaque QR codes generated automatically.
2. Scanning each QR code resolves to the exact restaurant, branch, floor, and table without exposing internal IDs.
3. Unrelated guest scanning a reserved table sees `"This table is reserved. Please contact restaurant staff for assistance."`.
4. Reservation holder unlocks table with verification code or staff check-in.
5. Two simultaneous scans on an available table produce exactly **1** active `DiningSession`.
6. Multiple orders in one session accumulate into **1** accurate bill (verified to the exact paise).
7. Payment success does not mark table `AVAILABLE`; staff closes session → `CLEANING` → confirms cleaned → `AVAILABLE`.
8. Restaurant B cannot read or mutate any record owned by Restaurant A.

## 3. Verification Honesty Policy
No feature is marked `VERIFIED` in `docs/IMPLEMENTATION_PROGRESS.md` until its automated tests actually execute and pass against real PostgreSQL.
