# Architecture & Engineering Decision Log — DineOS

| ID | Date | Decision | Rationale |
|---|---|---|---|
| ADR-001 | 2026-11-29 | **Modular Monolith Backend (FastAPI + SQLAlchemy 2.0)** | Clean domain module boundaries (`auth`, `tenants`, `tables`, `qr_codes`, `reservations`, `dining_sessions`, `orders`, `billing`, `payments`, `inventory`, etc.) without premature microservices latency or distributed transaction complexity. |
| ADR-002 | 2026-11-29 | **Integer Minor Units (`BIGINT` paise) for All Money** | Eliminates floating-point rounding bugs in GST, service charges, split bills, partial payments, and cash reconciliation. |
| ADR-003 | 2026-11-29 | **Separated Table / QR / Reservation / DiningSession Entities** | A QR code identifies a physical table, never an order or availability proof. Separating sessions from reservations allows multiple orders per visit, safe reservation locking, and auditable history. |
| ADR-004 | 2026-11-29 | **PostgreSQL Partial Unique Index + `SELECT ... FOR UPDATE`** | Guarantees at the database level that two simultaneous QR scans cannot create duplicate active dining sessions on one table, and overlapping reservations cannot double-book a table. |
| ADR-005 | 2026-11-29 | **Opaque 256-bit QR Tokens (`secrets.token_urlsafe(32)`)** | Prevents enumeration of internal table/tenant UUIDs, supports instant revocation/replacement, and never leaks guest PII in URLs. |
| ADR-006 | 2026-11-29 | **PBKDF2-HMAC-SHA256 (600,000 iterations) / Argon2 Password Hashing + `token_version` JWT Revocation** | Cryptographically strong password hashing with zero fragile C-extension issues on Python 3.13 Windows, paired with instant employee session invalidation on deactivation. |
| ADR-007 | 2026-11-29 | **Real Local PostgreSQL 18 for Development & Automated Tests** | Ensures Alembic migrations, `FOR UPDATE` row locks, JSONB, partial unique indexes, and `pg_dump`/`psql` backup-restore scripts are tested against real PostgreSQL rather than SQLite approximations. |
| ADR-008 | 2026-11-29 | **Simplicity-First Role-Specific Frontends** | Dedicated uncluttered views per persona: Mobile QR Customer Web App (`/q/[token]`), KDS (`/kds`), Waiter Console (`/waiter`), Cashier POS (`/pos`), Owner/Manager Dashboard (`/dashboard`), Onboarding (`/onboarding`), and SaaS Admin (`/admin`). |
