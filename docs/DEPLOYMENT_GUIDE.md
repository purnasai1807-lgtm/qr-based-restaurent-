# Deployment Guide — DineOS

## 1. Environments
- **Local Development**: Local PostgreSQL 18 (or Docker Compose) + FastAPI Uvicorn + Next.js dev server + Python background worker.
- **Staging**: Containerized deployment with Razorpay **Test Mode** credentials, dedicated PostgreSQL, Redis, S3/MinIO bucket, TLS termination.
- **Production** *(requires explicit authorization, verified merchant credentials, security review, and tax/legal sign-off)*: Managed PostgreSQL with automated encrypted backups & PITR, managed Redis, S3 object storage, horizontal API pods behind load balancer with sticky/Redis-backed WebSockets, structured JSON log shipping, and uptime alerts.

## 2. Environment Variables
Never commit `.env` files. Copy `.env.example` and configure:
- `DATABASE_URL` — PostgreSQL connection string (`postgresql+psycopg://...`)
- `REDIS_URL` — Optional Redis URL (`redis://localhost:6379/0`)
- `JWT_SECRET_KEY` — Minimum 32-byte high-entropy secret
- `CORS_ORIGINS` — Comma-separated allowed origins
- `RAZORPAY_MODE` — `test` (default; live requires explicit commercial approval)
- `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET`
- `STORAGE_BACKEND` — `local` or `s3`
- `NEXT_PUBLIC_API_URL`, `NEXT_PUBLIC_WS_URL`

## 3. Container Deployment (Docker Compose)
```bash
cp .env.example .env
docker compose -f infrastructure/docker-compose.yml up --build -d
docker compose -f infrastructure/docker-compose.yml exec api alembic upgrade head
```

## 4. Health & Readiness Checks
- Liveness: `GET /health` → `200 OK {"status": "ok"}`
- Readiness: `GET /health/ready` → verifies PostgreSQL `SELECT 1` and Redis ping (if enabled).

## 5. Pre-Commercial Launch Checklist
- [ ] Replace all default/dev secrets with vault-managed secrets.
- [ ] Complete Razorpay KYC and explicitly switch to live keys only after sign-off.
- [ ] Validate GST invoice formatting & tax rates with a qualified Indian CA/tax advisor.
- [ ] Test ESC/POS thermal receipt & kitchen printers on actual target hardware.
- [ ] Run restore drill on encrypted production backup snapshot.
