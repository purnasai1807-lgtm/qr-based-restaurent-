# Known Issues & Environment Limitations — DineOS

Track active issues, environment caveats, and commercial launch prerequisites transparently.

## Environment Notes (Recorded at Project Kickoff)
1. **Docker Daemon Not Running Locally**: Docker CLI (`29.8.2`) is installed, but the Docker Desktop daemon is currently stopped on this workstation. Local PostgreSQL 18 (`C:\Program Files\PostgreSQL\18\bin`) is available and will be used to run real PostgreSQL databases, Alembic migrations, concurrency tests, and `pg_dump`/`psql` backup-restore tests. `infrastructure/docker-compose.yml` is also maintained for full containerized deployments.
2. **Redis Daemon Not Installed Locally**: Redis client (`redis-py`) is integrated with full Redis pub/sub and rate-limiting support when `REDIS_URL` is configured, plus an automatic in-process fallback adapter when Redis is unavailable locally.
3. **PowerShell Script Execution Policy**: Direct `pnpm`/`npm` `.ps1` shims are blocked by Windows execution policy; `node <npm/pnpm entry>` or `scripts/` handles invocation reliably.
4. **External Hardware & Live Razorpay**:
   - Razorpay runs strictly in test/verification mode without live merchant credentials. Live activation requires merchant KYC and explicit authorization.
   - ESC/POS thermal receipt and kitchen printer payloads are implemented behind a documented hardware integration layer, but physical hardware verification requires actual thermal printers and cash drawers.
   - Indian GST invoice formats are configurable and must be reviewed by a qualified tax professional before commercial production launch.
