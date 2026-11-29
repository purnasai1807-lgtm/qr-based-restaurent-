# DineOS — Multi-Tenant QR Restaurant Management SaaS

**DineOS** is a commercial-grade, multi-tenant QR-based restaurant operations and dining lifecycle SaaS platform designed with a **Simplicity First** philosophy: powerful multi-tenant backend engineering paired with effortless interfaces for customers, restaurant staff, owners, and SaaS administrators.

## Architecture Overview

- **Monorepo Layout**:
  - `apps/web/` — Next.js (App Router), React, TypeScript, Tailwind CSS (Mobile-first customer QR app, Kitchen Display System, Waiter Floor Dashboard, Cashier POS, Owner Dashboard & Onboarding Wizard, SaaS Super Admin)
  - `apps/api/` — Python 3.13, FastAPI, SQLAlchemy 2.0 (async/sync), Pydantic v2, Alembic, WebSockets, modular business domain architecture
  - `apps/worker/` — Background task processor for asynchronous notifications, reservation no-show sweeps, low-stock alerts, and scheduled jobs
  - `packages/shared-types/` — Shared TypeScript domain contracts and state enums
  - `packages/api-client/` — Typed API client with offline retry queue and idempotency-key support
  - `packages/ui/` — Shared accessible UI primitives
  - `infrastructure/` — Docker Compose, Nginx reverse proxy template, PostgreSQL backup/restore scripts, observability config
  - `docs/` — Complete engineering, product, database, security, and operations documentation
  - `tests/` — Cross-system integration, concurrency, tenant isolation, security, backup/restore, load, and Playwright E2E tests
  - `scripts/` — Local environment setup, local PostgreSQL bootstrap, seed, and verification scripts

## Key Capabilities

1. **Multi-Tenant Isolation**: Every restaurant business is an isolated tenant (`tenant_id`) enforced server-side with RBAC, branch-scoped permissions, database constraints, and audit logs.
2. **Hierarchy**: `Tenant → Restaurant → Branch → Floor → Table → Opaque QR Token`.
3. **Controlled Table State Machine**: Enforced server-side transitions (`AVAILABLE`, `RESERVED`, `RESERVED_CHECKED_IN`, `OCCUPIED`, `ORDERING`, `FOOD_PREPARATION`, `AWAITING_SERVICE`, `SERVED`, `BILL_REQUESTED`, `PAYMENT_PENDING`, `CLEANING`, `OUT_OF_SERVICE`). Payment never automatically marks a table `AVAILABLE` — staff must confirm cleaning.
4. **Reservation Engine & Reserved-Table Protection**: Capacity-matched table allocation, cleaning buffers, overlap prevention via database locks, and reserved-table QR guardrails.
5. **Dining Sessions**: Separate from table identity and reservations. Enforces at most one `ACTIVE` dining session per table via PostgreSQL partial unique index + row-level locks. Multi-device session join via short-lived session PIN.
6. **Customer Mobile-First Ordering**: No app install or mandatory registration. Scan QR → browse menu → customize items → order → live WebSocket tracking → request waiter/bill → pay & view receipt.
7. **Live Operations**: Real-time WebSocket updates for Kitchen Display System (KDS), Waiter Floor Console, Cashier POS, and Customer Order Tracker.
8. **Financial Precision & India-Ready Billing**: Minor currency units (`paise` integers) — zero floating-point arithmetic. Configurable GST (tax-inclusive or exclusive), GSTIN invoice metadata, split billing, cash drawer shift reconciliation, historical price snapshots, Razorpay test-mode integration with server-side HMAC signature & webhook verification, and idempotency keys.
9. **Business Operations**: Menu & recipe management, inventory & supplier procurement with auditable stock movements, employee/shift management, customer CRM/loyalty/feedback, waitlist, omnichannel order types (dine-in, takeaway, pickup, delivery), hardware/ESC-POS printer abstraction, and real database-backed analytics.
10. **SaaS Administration**: Subscription plans, backend-enforced feature/branch/table/employee limits, Super Admin & scoped Support Admin controls, and audit trails.

## Quick Start

### 1. Environment Variables
Copy `.env.example` to `.env` and fill in values (safe defaults are provided for local development; Razorpay operates strictly in test/mock verification mode unless test keys are provided).

### 2. Run with Docker Compose
```bash
docker compose -f infrastructure/docker-compose.yml up -d
```

### 3. Run Locally (Windows / Linux / macOS without Docker)
```powershell
# Start local PostgreSQL (if using local PostgreSQL 18 installation)
powershell -ExecutionPolicy Bypass -File scripts/start_local_pg.ps1

# Run database migrations
cd apps/api
..\..\.venv\Scripts\python.exe -m alembic upgrade head

# Start API server
..\..\.venv\Scripts\python.exe -m uvicorn app.main:app --reload --port 8000

# Start Frontend (in another terminal)
cd apps/web
pnpm dev
```

## Documentation Index

- [Product Requirements](docs/PRODUCT_REQUIREMENTS.md)
- [System Architecture](docs/SYSTEM_ARCHITECTURE.md)
- [Database Schema](docs/DATABASE_SCHEMA.md)
- [API Documentation](docs/API_DOCUMENTATION.md)
- [Security Design](docs/SECURITY_DESIGN.md)
- [Tenant Isolation](docs/TENANT_ISOLATION.md)
- [Business Workflows](docs/BUSINESS_WORKFLOWS.md)
- [Testing Strategy](docs/TESTING_STRATEGY.md)
- [Deployment Guide](docs/DEPLOYMENT_GUIDE.md)
- [Backup and Recovery](docs/BACKUP_AND_RECOVERY.md)
- [Implementation Progress](docs/IMPLEMENTATION_PROGRESS.md)
- [Known Issues](docs/KNOWN_ISSUES.md)
- [Decision Log](docs/DECISION_LOG.md)
