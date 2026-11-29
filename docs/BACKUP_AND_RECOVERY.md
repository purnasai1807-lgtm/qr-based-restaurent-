# Backup, Recovery & Business Continuity — DineOS

## 1. Recovery Objectives
- **RPO (Recovery Point Objective)**: ≤ 15 minutes (with PostgreSQL WAL archiving / PITR in production; daily + hourly snapshots for pilot).
- **RTO (Recovery Time Objective)**: ≤ 30 minutes for single-region database restore and service restart.

## 2. Backup Strategy
- **Logical Backups**: `pg_dump --format=custom --no-owner --no-privileges` via `infrastructure/scripts/backup_db.ps1` and `infrastructure/scripts/backup_db.sh`.
- **Encryption at Rest**: Production backups must be encrypted (AES-256 / KMS / GPG) before upload to off-site S3-compatible storage with object lock / retention policy (30 daily, 12 monthly).
- **Backup Verification Policy**: A backup is never considered valid until restored into a clean verification database and checked for schema & row integrity (`tests/backend/test_backup_restore.py`).

## 3. Restore Procedure
1. Provision a clean target PostgreSQL database.
2. Decrypt backup artifact (in encrypted production setup).
3. Restore via `pg_restore` or `psql` (`infrastructure/scripts/restore_db.ps1` / `.sh`).
4. Run `alembic current` to confirm schema migration head matches application release.
5. Verify table row counts (`tenants`, `restaurants`, `orders`, `bills`, `payments`, `audit_logs`).
6. Point application traffic to restored DB and run `/health/ready` smoke check.

## 4. Incident Response Runbook
- **Payment Webhook Outage**: Razorpay retries automatically; failed events logged in `webhook_events`; manual reconciliation tool verifies status against Razorpay order ID without double-charging thanks to `idempotency_key` & `provider_payment_id` uniqueness.
- **Network Drop at Restaurant**: Frontend displays explicit Offline Banner; safe non-payment drafts queue locally with idempotency keys; online payments and real-time table availability are explicitly disabled while offline (never faked).
- **Database Failover**: Promote standby replica or execute Restore Procedure; verify WebSocket clients automatically reconnect with exponential backoff.
