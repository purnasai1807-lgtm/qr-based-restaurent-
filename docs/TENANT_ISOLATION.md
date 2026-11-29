# Multi-Tenant Isolation Architecture — DineOS

## 1. Isolation Strategy

DineOS implements **Shared-Database, Shared-Schema with Strict Application + Constraint-Level Tenant Partitioning**, designed to migrate cleanly to PostgreSQL Row-Level Security (RLS) as an additive defense-in-depth layer.

### Mandatory Invariants
1. Every tenant-owned table includes a non-null `tenant_id UUID NOT NULL REFERENCES tenants(id)` column with an index on `tenant_id`.
2. Every authenticated staff API request resolves `current_tenant_id` from the verified user's active role assignments in PostgreSQL — **never** blindly trusting a `tenant_id` query/body/header sent by the client.
3. Every database query in every service explicitly filters `.where(Model.tenant_id == ctx.tenant_id)`.
4. Branch-scoped roles (`BRANCH_MANAGER`, `CASHIER`, `WAITER`, `KITCHEN_STAFF`, `FLOOR_MANAGER`, etc.) additionally enforce `branch_id IN ctx.allowed_branch_ids` (and `floor_id` for floor-scoped staff).
5. Cross-tenant IDs passed into any endpoint (e.g., Restaurant B user requesting Restaurant A's `order_id`, `bill_id`, `table_id`, `reservation_id`, `ingredient_id`, or `branch_id`) return `404 Not Found` (preventing cross-tenant resource enumeration) or `403 Forbidden`.
6. Public QR endpoints resolve `tenant_id` strictly from the opaque `qr_codes.token` lookup and scope all subsequent menu, session, order, and bill operations strictly to that resolved `(tenant_id, branch_id, table_id)`.
7. WebSocket rooms are namespaced strictly as `tenant:{tenant_id}:branch:{branch_id}:{channel}` (e.g., `kds`, `waiter`, `pos`, `session:{session_id}`) and authenticated on handshake before joining.

## 2. Automated Tenant Isolation Verification Matrix

Our automated test suite (`tests/backend/test_tenant_isolation.py`) creates **Tenant A (Restaurant A)** and **Tenant B (Restaurant B)** and asserts isolation across every domain module:
- Branches, Floors, Tables, QR codes
- Reservations & Dining Sessions
- Menu Categories & Items
- Orders & Kitchen Display Tickets
- Waiter Service Requests
- Bills, Payments & Refunds
- Inventory, Ingredients, Suppliers & Purchase Orders
- Employees & Customers
- Analytics & Reports
- Audit Logs & Subscriptions
