# Business Workflows & State Machines — DineOS

## 1. Table Status State Machine

Allowed transitions are strictly validated on the backend (`app/modules/tables/state_machine.py`). Frontend clients can never arbitrarily force invalid states.

```
AVAILABLE ──► RESERVED ──► RESERVED_CHECKED_IN ──► OCCUPIED
   ▲             │                                    │
   │             └──► AVAILABLE (cancel/no-show)      ▼
   │                                               ORDERING
   │                                                  │
   ├──► OCCUPIED (walk-in)                            ▼
   │                                           FOOD_PREPARATION
   │                                                  │
   │                                                  ▼
   │                                           AWAITING_SERVICE
   │                                                  │
   │                                                  ▼
   │                                               SERVED ◄──┐ (additional orders loop back to ORDERING/FOOD_PREPARATION)
   │                                                  │      │
   │                                                  ▼      │
   │                                           BILL_REQUESTED
   │                                                  │
   │                                                  ▼
   │                                           PAYMENT_PENDING
   │                                                  │
   │                                                  ▼ (Session closed after settlement & guest departure)
   └──── CLEANING ◄───────────────────────────────────┘
             ▲ (Staff confirms cleaning completed -> AVAILABLE)

Any non-active-session state ◄──► OUT_OF_SERVICE (Authorized floor/branch manager only)
```

**Critical Rule**: Payment success transitions the bill to `PAID`, NOT the table to `AVAILABLE`. Authorized staff must close the session / confirm customer departure (moving table to `CLEANING`), and then confirm cleaning to transition `CLEANING → AVAILABLE`.

## 2. QR Scanning & Session Resolution Workflow

1. Customer scans `https://<host>/q/<opaque_token>`.
2. Backend resolves `qr_codes.token` (`is_active = true`) → identifies `tenant`, `restaurant`, `branch`, `floor`, `table`.
3. Checks:
   - Tenant status = `ACTIVE` or `TRIAL` (not `SUSPENDED`)
   - Restaurant `is_active = true`
   - Branch `is_active = true` and `is_accepting_orders = true`
   - Table `is_active = true` and `status != OUT_OF_SERVICE`
4. Checks active `DiningSession` on table:
   - If active session exists: returns `SESSION_ACTIVE` (does NOT leak guest PII or orders without either the existing customer's `X-Session-Token` or valid 6-digit `join_pin` / staff approval).
5. Checks active/upcoming `Reservation` on table:
   - If table is currently reserved or within the configured pre-reservation lockout window (e.g., default 60 minutes before start when insufficient walk-in window remains):
     - Returns `TABLE_RESERVED` with exact message: `"This table is reserved. Please contact restaurant staff for assistance."`
     - Offers optional reservation code/token verification (`POST /api/v1/qr/{token}/verify-reservation`) so the legitimate reservation holder can check in.
6. If table is `AVAILABLE` (and no conflicting reservation within walk-in window):
   - Returns `READY_TO_START` so customer can tap "Start Dining" (or auto-start with transaction lock `SELECT ... FOR UPDATE` on `dining_tables`).
   - Database partial unique index ensures two simultaneous scans cannot create two active sessions — the second concurrent request receives `SESSION_ACTIVE` requiring PIN/staff join.

## 3. Multi-Order Dining Session & Billing Workflow

1. Customer adds items to cart and places Order #1 (`Idempotency-Key` enforced).
   - Order created with item price snapshots (`unit_price_minor_snapshot`, `addons_snapshot`).
   - Table transitions `OCCUPIED/ORDERING → FOOD_PREPARATION`.
   - Real-time WebSocket event broadcast to Branch KDS & Waiter rooms.
2. Kitchen accepts → prepares → marks items/order `READY`.
   - Table transitions → `AWAITING_SERVICE`.
   - Waiter notified via WebSocket.
3. Waiter delivers food → confirms delivery (`SERVED`).
   - Table transitions → `SERVED`.
4. Customer places Order #2 (e.g., desserts/drinks) within the same `dining_session_id`.
   - Order #2 links to the same session; KDS receives a new ticket.
5. Customer taps "Request Bill" → `ServiceRequest(BILL_REQUEST)` created; table transitions to `BILL_REQUESTED`.
6. Cashier (or customer self-checkout) generates/refreshes Session Bill:
   - Aggregates all non-cancelled orders in `dining_session_id`.
   - Computes subtotal, authorized discounts, service charge, configurable GST (inclusive or exclusive), and grand total in integer minor units (`paise`).
   - Table moves to `PAYMENT_PENDING`.
7. Payment:
   - Online (Razorpay test mode): Backend creates Razorpay order → frontend completes checkout → backend verifies HMAC-SHA256 signature AND/OR webhook signature before marking payment `CAPTURED`.
   - Offline (Cash/UPI/Card terminal): Cashier records payment; cash drawer expected balance updates.
8. Session Closure & Cleaning:
   - Once bill is `PAID`, staff closes dining session → table enters `CLEANING`.
   - Waiter/Floor staff confirms cleaning → table returns to `AVAILABLE`.

## 4. Reservation Allocation Algorithm

Given `(branch_id, party_size, start_time, duration_minutes)`:
1. Lock candidate tables for the branch (`SELECT ... FROM dining_tables WHERE branch_id = :b AND is_active = true AND capacity >= :party_size AND status != 'OUT_OF_SERVICE' ORDER BY capacity ASC, code ASC FOR UPDATE`).
2. Exclude any table with:
   - An existing `PENDING`, `CONFIRMED`, or `CHECKED_IN` reservation whose `[start_time, end_time + cleaning_buffer]` overlaps `[req_start, req_end + cleaning_buffer]`.
   - An active `DiningSession` when `req_start` is within current dining overlap horizon.
3. Select the **smallest suitable available table** (`MIN(capacity)`).
4. Create reservation atomically inside the transaction.
