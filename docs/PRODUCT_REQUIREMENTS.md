# Product Requirements Document (PRD) — DineOS

## 1. Product Vision & Core Principle

**Simplicity First**: DineOS provides deep multi-tenant restaurant ERP/POS capabilities internally while exposing clean, uncluttered, role-focused interfaces externally.

### Three-Tier Complexity Model
- **Basic (Everyday Operations)**: QR scan & order, KDS ticket progression, waiter table/service alerts, cashier bill settlement, floor status board.
- **Advanced (Management & Growth)**: Multi-branch setup, reservations & waitlist, inventory/recipes/procurement, employee shifts, configurable GST & service charges, omnichannel delivery/takeaway, loyalty & promotions, analytics & CSV export.
- **System (Platform & Reliability)**: Multi-tenant isolation, RBAC enforcement, PostgreSQL row-level locking, idempotent webhook processing, Redis pub/sub & caching, structured logging, audit trails, encrypted backups, offline retry queues.

## 2. Target Personas & Roles (12 Roles)

| Scope | Role Code | Primary Purpose |
|---|---|---|
| SaaS Platform | `SAAS_SUPER_ADMIN` | Platform metrics, tenant lifecycle, subscription plans, audit logs, system health |
| SaaS Platform | `SAAS_SUPPORT_ADMIN` | Scoped support ticket handling & non-financial tenant diagnostics (no financial/PII dump) |
| Restaurant | `RESTAURANT_OWNER` | Full tenant control, onboarding, billing/subscriptions, cross-branch analytics, staff & settings |
| Restaurant | `RESTAURANT_ADMIN` | Restaurant-wide configuration, menu, branches, employees (excluding ownership transfer) |
| Branch | `BRANCH_MANAGER` | Full operational management for assigned branch(es), reservations, refunds, reports |
| Floor | `FLOOR_MANAGER` | Floor & table layout, table state overrides, waiter assignments, reservation check-ins |
| POS | `CASHIER` | Bill creation, splits, cash/card/UPI recording, cash drawer shifts, shift reconciliation |
| Kitchen | `KITCHEN_MANAGER` | All kitchen stations, ticket priority, item availability toggles, kitchen performance |
| Kitchen | `KITCHEN_STAFF` | View assigned kitchen queue, accept, prepare, mark items/orders ready, flag out-of-stock |
| Service | `WAITER` | Assigned tables, customer assistance requests, ready order delivery, cleaning confirmations |
| Back-of-House | `INVENTORY_MANAGER` | Ingredients, stock adjustments, suppliers, purchase orders, goods receipt, wastage |
| Guest | `CUSTOMER` | Guest or authenticated dining: QR scan, menu, cart, ordering, live status, bill & payment, feedback |

## 3. Functional Requirements by Release

### Release 1 — Core Restaurant Operations
- Guided multi-step Restaurant Onboarding Wizard (resumable progress)
- Multi-branch, multi-floor, multi-table hierarchy with bulk creation & bulk QR generation
- Cryptographically secure opaque QR tokens (printable sheet, revocable/replaceable, zero internal ID leakage)
- Controlled Table Status state machine (12 states)
- Reservation engine with smallest-suitable-table allocation, cleaning buffers, overlap prevention, check-in, no-show, and reserved-table QR protection
- Dining Sessions separated from tables & reservations; single active session guarantee; multi-device join via session PIN
- Mobile-first Customer QR Web App (guest-first, veg/non-veg filters, variants/add-ons, cart, special instructions, live tracking, waiter call, bill view, receipt)
- Order Management supporting multiple orders accumulating into one session bill
- Kitchen Display System (KDS) with real-time WebSocket updates and item-level readiness
- Waiter & Floor Management Console with visual floor plan and service request handling
- POS & Billing Engine using integer minor currency units (`paise`), historical price snapshots, configurable GST (inclusive/exclusive), service charges, authorized discounts/voids/refunds, split bills, and cash drawer shifts
- Razorpay Test-Mode Payment Integration with server-side signature verification, idempotent webhook processing, failed payment recovery, and offline cash recording

### Release 2 — Business Management
- Full Menu Management (categories, items, variants, add-ons, photos, prep time, branch overrides, scheduling)
- Inventory & Procurement (ingredients, stock movements, recipe-linked consumption where configured, low-stock alerts, suppliers, POs, goods receipt, wastage, valuation)
- Employee Management (invitations, role/branch/floor scopes, activation/deactivation, session revocation, shift logs)
- Customer CRM (consented profiles, order & reservation history, preferences)
- Real Database-Backed Analytics & Exportable Reports (plain-language KPI explanations, zero fabricated data, honest empty states)

### Release 3 — Advanced Capabilities
- Waitlist queue management with operational-data-derived estimates
- Configurable Feedback, Ratings, Complaints, Loyalty Points & Promotions/Coupons
- Configurable Omnichannel Order Types (Dine-in, Takeaway, Pickup, Delivery with address & fees)
- Hardware & Printing Abstraction Layer (thermal ESC/POS receipt templates, kitchen ticket formatting, cash drawer pulse interface — documented driver layer, never falsely claiming physical device verification)
- Offline & Network Resilience (client-side online/offline detection, safe idempotent retry queue for non-payment/non-availability-bypassing writes, explicit conflict alerts)

### Release 4 — SaaS Expansion
- SaaS Subscription Plans & Backend Limit Enforcement (max branches, tables, employees, feature flags)
- SaaS Super Admin Dashboard & Support Tickets
- Privacy & Compliance Workflows (data export, deletion/anonymization, consent tracking)

## 4. Non-Functional Requirements
- **Zero floating-point math for money**: All monetary columns stored as `BIGINT` minor units (e.g., INR paise).
- **Concurrency safety**: Database row locks (`SELECT ... FOR UPDATE`), partial unique indexes, optimistic version checks, and `Idempotency-Key` headers.
- **No fake analytics**: Every dashboard number comes strictly from SQL aggregations over real records.
- **Accessibility & i18n**: Semantic HTML, ARIA labels, keyboard navigation, ≥44px touch targets on mobile, centralized translation dictionary (English + Hindi starter support), configurable currency & timezone.
