# Security Design — DineOS

## 1. Threat Model & Mandatory Controls

| Control Area | Implementation |
|---|---|
| **Password Security** | Argon2id / PBKDF2-SHA256 (bcrypt/passlib or argon2-cffi / hashlib pbkdf2_hmac with 600,000 iterations + per-user random salt) — zero plaintext passwords. |
| **Authentication & Sessions** | Short-lived signed JWT access tokens (`HS256` with server secret from env) + refresh tokens + per-user `token_version` stored in DB so employee deactivation/revocation immediately invalidates all active tokens. |
| **RBAC Enforcement** | Backend dependency `require_permissions(...)` and `require_roles(...)` evaluated on every protected route; never reliant on frontend route hiding. |
| **Multi-Tenant Isolation** | Server-side `TenantContext` derived exclusively from authenticated user's JWT + verified DB `user_role_assignments` (or verified opaque QR token for public guest flows). Frontend-supplied `tenant_id` headers/params are never trusted without authorization checks. |
| **QR Privacy & Security** | 256-bit cryptographically random opaque URL-safe tokens (`secrets.token_urlsafe(32)`). Never encode tenant/branch/table UUIDs or customer PII into QR URLs. Active sessions never expose existing orders to unauthenticated scanners without valid `X-Session-Token` or `join_pin`. |
| **Financial & Payment Integrity** | Integer minor currency units (`BIGINT`), immutable order-item price snapshots, server-side Razorpay HMAC-SHA256 signature verification, webhook HMAC verification + deduplication (`webhook_events.event_id`), and `Idempotency-Key` enforcement. Card data never touches DineOS servers. |
| **Input & Query Safety** | Strict Pydantic v2 validation, parameterized SQLAlchemy ORM queries (SQL injection prevention), React auto-escaping + strict Content-Security headers (XSS prevention), validated image MIME/extension/size limits on uploads. |
| **Rate Limiting & Abuse Protection** | Sliding-window rate limiting on login, QR resolution, reservation creation, and payment verification (Redis-backed when configured, memory fallback for local dev). |
| **CORS & Headers** | Explicit allowlisted origins from `CORS_ORIGINS`; security headers (`X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: strict-origin-when-cross-origin`). |
| **Audit Logging** | Append-only `audit_logs` capturing actor, role, tenant, action, entity, before/after state, IP, and timestamp for auth, role changes, refunds, voids, discounts, table overrides, QR revocations, and Super Admin actions. |
| **Support Admin Restriction** | `SAAS_SUPPORT_ADMIN` is explicitly denied access to restaurant revenue totals, payment ledgers, and customer PII exports; restricted to support tickets and operational health status. |
| **Secrets Management** | Zero hardcoded credentials. All secrets loaded via environment variables; `.env.example` documents required keys with placeholder non-production values. |
| **Privacy & Data Rights** | Customer consent flags, customer data export endpoint, and customer anonymization/deletion endpoint preserving legal invoice records without PII. |
