# API Documentation — DineOS REST & WebSocket API

Base URL: `/api/v1` (Interactive OpenAPI/Swagger available at `/docs` and OpenAPI JSON at `/openapi.json`).

## Authentication
- **Staff / Owner / Admin**: `Authorization: Bearer <access_token>`
- **Customer Active Dining Session**: `X-Session-Token: <session_token>` (returned when starting or joining a table dining session)
- **Idempotency**: `Idempotency-Key: <unique-client-uuid>` supported on order placement, bill creation, payment initiation, and webhooks.

## Endpoint Groups

### 1. Health & Observability
- `GET /health` — Liveness check
- `GET /health/ready` — Readiness check (verifies PostgreSQL & Redis status)

### 2. Authentication & Account (`/api/v1/auth`)
- `POST /auth/register-owner` — Register restaurant owner, create tenant + initial restaurant + trial subscription
- `POST /auth/login` — Email/password login returning access + refresh tokens + role assignments
- `POST /auth/refresh` — Refresh access token (checks `token_version`)
- `GET /auth/me` — Current authenticated profile, tenant, roles, permissions, restaurant summary
- `POST /auth/logout` — Revoke tokens by incrementing `token_version`
- `POST /auth/accept-invite` — Accept staff invitation and activate employee account

### 3. Restaurant & Onboarding (`/api/v1/restaurant`)
- `GET /restaurant` — Current tenant restaurant profile & settings
- `PATCH /restaurant` — Update branding, logo, GSTIN, tax rules, currency, timezone, order types, payment methods, reservation policies
- `GET /restaurant/onboarding` — Onboarding checklist & resumable progress percentage
- `POST /restaurant/onboarding/complete` — Mark onboarding complete & open restaurant for live operations

### 4. Hierarchy: Branches, Floors & Tables (`/api/v1/branches`, `/api/v1/floors`, `/api/v1/tables`)
- `GET/POST /branches`, `PATCH/DELETE /branches/{id}`
- `GET/POST /branches/{branch_id}/floors`, `PATCH /floors/{id}`
- `GET/POST /floors/{floor_id}/tables`, `POST /floors/{floor_id}/tables/bulk` (bulk table creation + auto QR generation)
- `PATCH /tables/{id}`, `POST /tables/{id}/transition` (controlled state-machine transition), `POST /tables/{id}/assign-waiter`, `POST /tables/{id}/merge`
- `GET /branches/{branch_id}/floor-board` — Real-time visual floor/table dashboard snapshot

### 5. QR Code System (`/api/v1/qr`, `/api/v1/public/qr`)
- `GET /branches/{branch_id}/qr-codes` — List active QR codes for branch
- `POST /branches/{branch_id}/qr-codes/bulk-generate` — Ensure every active table has a unique opaque QR token
- `POST /tables/{table_id}/qr-code/regenerate` — Revoke old QR token and issue a fresh opaque token
- `GET /qr-codes/{id}/svg` — Downloadable/printable SVG QR image
- `GET /public/qr/{token}` — **Public customer QR resolution** (returns restaurant branding, branch, floor, table state, reservation protection status, or active session state — zero internal IDs or guest PII leaked)
- `POST /public/qr/{token}/start-session` — Start walk-in dining session (protected by row lock + partial unique index + reservation check)
- `POST /public/qr/{token}/verify-reservation` — Verify reservation code/check-in token to unlock reserved table and start session
- `POST /public/qr/{token}/join-session` — Join existing active dining session using 6-digit `join_pin`

### 6. Reservations & Waitlist (`/api/v1/reservations`, `/api/v1/waitlist`)
- `POST /public/branches/{branch_id}/reservations` — Customer reservation request with automatic smallest-suitable-table allocation & overlap lock
- `GET/POST /reservations`, `PATCH /reservations/{id}`, `POST /reservations/{id}/confirm`, `POST /reservations/{id}/check-in`, `POST /reservations/{id}/cancel`, `POST /reservations/{id}/no-show`
- `GET/POST /waitlist`, `POST /waitlist/{id}/notify`, `POST /waitlist/{id}/seat`, `POST /waitlist/{id}/cancel`

### 7. Dining Sessions (`/api/v1/sessions`)
- `GET /sessions` — Active and historical sessions for branch
- `GET /sessions/{id}` — Session details, orders, running bill, duration
- `POST /sessions/{id}/close` — Staff close session (verifies bill settled or authorized closure, moves table to `CLEANING`)
- `GET /public/sessions/current` — Customer current session via `X-Session-Token` (orders, bill, table status, join PIN)

### 8. Menu Management & Customer Menu (`/api/v1/menu`, `/api/v1/public/menu`)
- `GET/POST /menu/categories`, `PATCH/DELETE /menu/categories/{id}`
- `GET/POST /menu/items`, `PATCH/DELETE /menu/items/{id}`, `PATCH /menu/items/{id}/availability`
- `POST /menu/items/{id}/variants`, `POST /menu/items/{id}/addons`
- `GET /public/qr/{token}/menu` — Public customer digital menu filtered by branch & dietary preferences

### 9. Ordering, KDS & Waiter Operations (`/api/v1/orders`, `/api/v1/kitchen`, `/api/v1/waiter`)
- `POST /public/sessions/orders` — Customer places dine-in order (supports `Idempotency-Key`)
- `POST /public/branches/{branch_id}/omnichannel-orders` — Takeaway / Pickup / Delivery order (only if enabled by restaurant)
- `GET /orders`, `GET /orders/{id}`, `POST /orders/{id}/cancel` (authorized cancellation)
- `GET /kitchen/queue` — Active KDS tickets for branch/station
- `POST /kitchen/orders/{id}/status` — Transition `PLACED → ACCEPTED → PREPARING → READY`
- `POST /kitchen/order-items/{id}/status` — Item-level prep status update
- `POST /public/sessions/service-requests` — Customer waiter/bill/water/cutlery request
- `GET /waiter/dashboard` — Assigned tables, ready orders, open service requests
- `POST /waiter/orders/{id}/serve` — Mark ready order delivered (`SERVED`)
- `POST /waiter/service-requests/{id}/acknowledge`, `POST /waiter/service-requests/{id}/resolve`
- `POST /waiter/tables/{id}/confirm-cleaned` — Confirm `CLEANING → AVAILABLE`

### 10. POS, Billing & Payments (`/api/v1/billing`, `/api/v1/payments`)
- `POST /billing/sessions/{session_id}/generate` — Generate/recalculate session bill from all active orders (integer minor units, GST breakdown)
- `GET /billing/bills`, `GET /billing/bills/{id}`, `GET /billing/bills/{id}/receipt` (printable + ESC/POS payload)
- `POST /billing/bills/{id}/discount` — Apply authorized discount with audit log
- `POST /billing/bills/{id}/split` — Split bill equally or by custom minor-unit amounts
- `POST /billing/bills/{id}/void` — Authorized bill void with audit log
- `POST /billing/cash-shifts/open`, `POST /billing/cash-shifts/{id}/close`, `GET /billing/cash-shifts`
- `POST /payments/razorpay/create-order` — Create Razorpay test-mode payment order
- `POST /payments/razorpay/verify` — Server-side HMAC-SHA256 signature verification
- `POST /payments/razorpay/webhook` — Verified, idempotent Razorpay webhook ingestion
- `POST /payments/offline` — Cashier records Cash / Manual UPI / Card terminal payment
- `POST /payments/{id}/refund` — Authorized refund creation & ledger update

### 11. Inventory, Employees, Customers, Loyalty & Feedback
- `GET/POST /inventory/ingredients`, `POST /inventory/ingredients/{id}/adjust`, `GET /inventory/movements`, `GET /inventory/low-stock`
- `POST /inventory/recipes`, `GET/POST /inventory/suppliers`, `GET/POST /inventory/purchase-orders`, `POST /inventory/purchase-orders/{id}/receive`
- `GET/POST /employees`, `POST /employees/invite`, `PATCH /employees/{id}`, `POST /employees/{id}/deactivate`, `POST /employees/shifts/clock-in`, `POST /employees/shifts/clock-out`
- `GET/POST /customers`, `GET /customers/{id}/export` (privacy export), `DELETE /customers/{id}/anonymize` (privacy deletion)
- `POST /public/sessions/feedback`, `GET /feedback`, `GET/POST /promotions`

### 12. Analytics, Notifications, SaaS Admin & Hardware
- `GET /analytics/overview`, `GET /analytics/branches`, `GET /analytics/top-items`, `GET /analytics/export.csv`
- `GET /notifications`, `POST /notifications/{id}/read`
- `GET /hardware/receipt-escpos/{bill_id}` — ESC/POS printer payload preview (hardware abstraction layer)
- `GET /saas/dashboard`, `GET /saas/tenants`, `PATCH /saas/tenants/{id}/status`, `GET/POST /saas/plans`, `POST /saas/tenants/{id}/subscription`, `GET/POST /saas/support-tickets`, `GET /saas/audit-logs`

### 13. Real-Time WebSockets
- `WS /ws/branch/{branch_id}?token=<jwt>&channel=<kds|waiter|pos|floor>`
- `WS /ws/session/{session_token}` — Live customer order & bill updates
