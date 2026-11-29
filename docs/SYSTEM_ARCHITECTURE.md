# System Architecture — DineOS

## 1. Architectural Style

DineOS is built as a **Modular Monolith** inside a clean monorepo. This avoids premature distributed-systems overhead while enforcing strict domain boundaries so individual modules (e.g., KDS real-time engine, payments, analytics) can later be extracted into standalone services if traffic demands it.

```
┌─────────────────────────────────────────────────────────────────────────┐
│                             Clients                                     │
│  Mobile Browser (Customer QR) │ Tablet (KDS/Waiter) │ Desktop (POS/SaaS)│
└──────────────────┬─────────────────────────────┬────────────────────────┘
                   │ HTTPS / REST (JSON)         │ WSS (Real-time Events)
                   ▼                             ▼
┌─────────────────────────────────────────────────────────────────────────┐
│                    Next.js App Router (apps/web)                        │
│  Customer QR Flow │ Staff Ops (KDS/Waiter/POS) │ Owner/Admin │ SuperAdmin│
└──────────────────┬─────────────────────────────┬────────────────────────┘
                   │                             │
                   ▼                             ▼
┌─────────────────────────────────────────────────────────────────────────┐
│                   FastAPI Modular Monolith (apps/api)                   │
│  ┌───────────────────────────────────────────────────────────────────┐  │
│  │ Middleware: RequestID │ Structured Logging │ Rate Limit │ CORS    │  │
│  │ Security: JWT Auth │ RBAC Guard │ Tenant Context │ Audit Hook     │  │
│  └───────────────────────────────────────────────────────────────────┘  │
│  Domain Modules:                                                        │
│  auth │ tenants │ restaurants │ branches │ floors │ tables │ qr_codes   │
│  reservations │ dining_sessions │ menus │ orders │ kitchen │ waiter     │
│  billing │ payments │ inventory │ employees │ customers │ waitlist      │
│  loyalty │ analytics │ notifications │ subscriptions │ support │ audit  │
│  ┌───────────────────────────────────────────────────────────────────┐  │
│  │ Real-Time Hub (WebSocket Manager + Optional Redis Pub/Sub Bridge) │  │
│  └───────────────────────────────────────────────────────────────────┘  │
└───────────┬──────────────────────────┬──────────────────────┬───────────┘
            │ SQLAlchemy 2.0 + Alembic │ Redis (Cache/PubSub) │ Object Storage
            ▼                          ▼                      ▼
┌─────────────────────┐    ┌─────────────────────┐   ┌────────────────────┐
│   PostgreSQL 16/18  │    │       Redis 7       │   │ S3-Compatible/Local│
│  Primary Relational │    │ Cache, Rate Limits, │   │ Logos, Menu Photos,│
│  ACID + Row Locks   │    │ Queues, WS Fan-out  │   │ Printable QR PDFs  │
└─────────────────────┘    └──────────▲──────────┘   └────────────────────┘
                                      │
                           ┌──────────┴──────────┐
                           │ Background Worker   │
                           │ (apps/worker)       │
                           │ Notifications,      │
                           │ No-show sweeps,     │
                           │ Low-stock alerts    │
                           └─────────────────────┘
```

## 2. Monorepo Structure

```text
/
├── apps/
│   ├── api/                 # FastAPI backend (Python 3.13)
│   │   ├── alembic/         # Database migrations
│   │   ├── app/
│   │   │   ├── core/        # Config, DB, security, RBAC, tenant ctx, errors, logging, redis, ws
│   │   │   ├── models/      # SQLAlchemy 2.0 ORM models
│   │   │   ├── schemas/     # Pydantic v2 request/response DTOs
│   │   │   ├── modules/     # Independent business modules (router + service per domain)
│   │   │   └── main.py      # FastAPI app factory & lifespan
│   │   └── requirements.txt
│   ├── web/                 # Next.js 15 App Router frontend (React + TypeScript + Tailwind)
│   │   ├── src/
│   │   │   ├── app/         # Routes: /q/[token], /login, /onboarding, /dashboard/*, /kds, /waiter, /pos, /admin
│   │   │   ├── components/  # Reusable UI & domain components
│   │   │   ├── lib/         # API client, offline queue, WebSocket hook, i18n, currency formatter
│   │   │   └── store/       # Auth & Cart state
│   └── worker/              # Async background worker for scheduled & queued jobs
├── packages/
│   ├── shared-types/        # Shared TS enums & interfaces mirroring backend schemas
│   ├── api-client/          # Typed HTTP client with idempotency & retry support
│   └── ui/                  # Shared accessible UI primitives
├── infrastructure/          # docker-compose.yml, nginx, backup scripts, monitoring config
├── docs/                    # Architecture, PRD, DB schema, API, security, runbooks
├── scripts/                 # Local PG bootstrap, seed script, test runners
├── tests/                   # Backend pytest (unit, integration, concurrency, security, load, backup) & E2E
└── .github/workflows/       # CI pipeline (lint, pytest, next build, playwright)
```

## 3. Core Design Decisions

1. **Separated Identity Model**: `DiningTable` (physical asset), `QrCode` (revocable opaque token), `Reservation` (time-boxed future booking), and `DiningSession` (live visit accumulating orders and one bill) are completely separate tables.
2. **Database-Enforced Concurrency**:
   - Partial unique index on `dining_sessions (table_id) WHERE status = 'ACTIVE'` makes duplicate active sessions impossible at the database level.
   - `SELECT ... FOR UPDATE` on `dining_tables` during QR session creation, table status transitions, reservation booking, and bill closing prevents race conditions.
   - `idempotency_keys` table guarantees retries of orders, bills, and payment webhooks never double-execute.
3. **Graceful Local & Cloud Infrastructure**:
   - PostgreSQL is always the primary database (both locally and in production).
   - Redis is used when configured (`REDIS_URL`) for rate limiting, caching, and multi-worker WebSocket pub/sub, with a clean in-process fallback adapter for single-node local testing so tests run reliably even without a Redis daemon while staying 100% Redis-compatible when Redis is running.
   - S3-compatible storage uses an abstraction layer supporting local filesystem storage in development and S3/MinIO in production.
4. **Hardware Integration Layer**:
   - Thermal receipt printers (ESC/POS), kitchen printers, and cash drawers are abstracted behind `app/modules/hardware/service.py` producing standard ESC/POS byte-buffer payloads / printable HTML templates and recording print job status without falsely claiming physical hardware verification.
