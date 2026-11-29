# Database Schema Design — DineOS

All tables reside in PostgreSQL with UUID primary keys (`UUID`), UTC timestamps (`TIMESTAMPTZ`), explicit foreign keys, tenant scoping (`tenant_id`), and `BIGINT` minor currency units (`paise` for INR) for every monetary figure.

## 1. Entity Relationship Overview

```
tenants (1) ──< restaurants (1) ──< branches (1) ──< floors (1) ──< dining_tables (1)
   │                                    │                                  │
   ├──< users                           ├──< menu_items (overrides)        ├──< qr_codes (1 active)
   ├──< user_role_assignments           ├──< reservations                  ├──< dining_sessions (≤1 ACTIVE)
   ├──< subscriptions                   ├──< waitlist_entries              └──< service_requests
   ├──< menu_categories ──< menu_items  ├──< cash_register_shifts
   │                         ├──< menu_item_variants
   │                         ├──< menu_item_addons
   │                         └──< recipes ──> ingredients ──< stock_movements
   ├──< suppliers ──< purchase_orders ──< purchase_order_items
   ├──< customers ──< feedback / loyalty_transactions
   ├──< promotions
   ├──< support_tickets
   └──< audit_logs

dining_sessions (1) ──< orders (1) ──< order_items (price snapshots)
        │                  └──< kitchen_tickets
        └──(1)── bills (1) ──< bill_splits
                   └──< payments ──< refunds
```

## 2. Core Entities & Constraints

### Platform & Identity
- **`tenants`**: `id`, `name`, `slug` (UNIQUE), `status` (`ACTIVE`, `SUSPENDED`, `TRIAL`), `created_at`, `updated_at`.
- **`subscription_plans`**: `id`, `code` (UNIQUE), `name`, `monthly_price_minor`, `currency`, `max_branches`, `max_tables`, `max_employees`, `features_json`, `is_active`.
- **`tenant_subscriptions`**: `id`, `tenant_id` (FK), `plan_id` (FK), `status` (`TRIAL`, `ACTIVE`, `PAST_DUE`, `CANCELLED`), `trial_ends_at`, `current_period_start`, `current_period_end`, `auto_renew`.
- **`users`**: `id`, `tenant_id` (nullable for SaaS Super/Support admins), `email` (UNIQUE), `phone`, `full_name`, `password_hash`, `is_active`, `token_version` (incremented on session revoke), `last_login_at`, `created_at`.
- **`user_role_assignments`**: `id`, `user_id` (FK), `tenant_id` (FK, nullable for platform roles), `role` (enum of 12 roles), `branch_id` (nullable FK for branch/floor scoping), `floor_id` (nullable FK for floor scoping), `is_active`.
- **`staff_invitations`**: `id`, `tenant_id`, `email`, `full_name`, `role`, `branch_id`, `floor_id`, `token_hash` (UNIQUE), `expires_at`, `accepted_at`.
- **`employee_shifts`**: `id`, `tenant_id`, `branch_id`, `user_id`, `clock_in_at`, `clock_out_at`, `notes`.

### Restaurant Hierarchy & QR
- **`restaurants`**: `id`, `tenant_id` (UNIQUE FK), `name`, `legal_name`, `logo_url`, `brand_primary_color`, `brand_accent_color`, `contact_email`, `contact_phone`, `address`, `timezone`, `currency` (default `INR`), `language` (default `en`), `gstin`, `tax_inclusive` (bool), `default_tax_rate_bps` (basis points, e.g., 500 = 5.00%), `service_charge_bps`, `enabled_order_types` (JSONB), `enabled_payment_methods` (JSONB), `reservation_policy` (JSONB), `receipt_footer`, `loyalty_enabled`, `onboarding_step`, `onboarding_completed`, `is_active`.
- **`branches`**: `id`, `tenant_id`, `restaurant_id`, `name`, `code`, `address`, `phone`, `timezone`, `operating_hours` (JSONB), `delivery_fee_minor`, `is_active`, `is_accepting_orders`.
- **`floors`**: `id`, `tenant_id`, `branch_id`, `name`, `floor_number`, `sort_order`, `is_active`.
- **`dining_tables`**: `id`, `tenant_id`, `branch_id`, `floor_id`, `code`, `name`, `capacity`, `table_type` (`STANDARD`, `BOOTH`, `OUTDOOR`, `VIP`, `BAR`), `location_note`, `status` (12-state enum), `assigned_waiter_id` (FK users), `merged_into_table_id` (nullable self-FK), `is_active`, `version` (optimistic locking).
  - Unique constraint: `(floor_id, code)`.
- **`qr_codes`**: `id`, `tenant_id`, `branch_id`, `floor_id`, `table_id`, `token` (UNIQUE, 32-byte URL-safe opaque token), `is_active`, `revoked_at`, `revoked_reason`, `created_at`.
  - Partial unique index: `(table_id) WHERE is_active = true`.

### Reservations, Waitlist & Dining Sessions
- **`reservations`**: `id`, `tenant_id`, `branch_id`, `table_id`, `customer_id` (nullable), `guest_name`, `guest_phone`, `guest_email`, `party_size`, `reservation_code` (UNIQUE short reference), `check_in_token` (opaque verification token), `start_time`, `end_time`, `cleaning_buffer_minutes`, `status` (`PENDING`, `CONFIRMED`, `CHECKED_IN`, `COMPLETED`, `CANCELLED`, `NO_SHOW`), `special_requests`, `created_by_user_id`.
  - Index on `(table_id, start_time, end_time)` for fast overlap queries.
- **`dining_sessions`**: `id`, `tenant_id`, `branch_id`, `table_id`, `reservation_id` (nullable FK), `customer_id` (nullable FK), `session_token` (UNIQUE opaque customer session credential), `join_pin` (6-digit pin for multi-device join), `guest_count`, `status` (`ACTIVE`, `BILL_REQUESTED`, `PAYMENT_PENDING`, `CLOSED`, `ABANDONED`), `started_at`, `closed_at`, `closed_by_user_id`.
  - **Critical Partial Unique Index**: `uq_active_session_per_table ON dining_sessions (table_id) WHERE status IN ('ACTIVE', 'BILL_REQUESTED', 'PAYMENT_PENDING')`.
- **`waitlist_entries`**: `id`, `tenant_id`, `branch_id`, `guest_name`, `guest_phone`, `party_size`, `status` (`WAITING`, `NOTIFIED`, `SEATED`, `CANCELLED`, `NO_SHOW`), `estimated_wait_minutes` (nullable — computed from actual session durations or null if insufficient data), `seated_table_id`, `created_at`.

### Menu, Ordering, Kitchen & Waiter
- **`menu_categories`**: `id`, `tenant_id`, `branch_id` (nullable = restaurant-wide), `name`, `description`, `sort_order`, `schedule_json`, `is_active`.
- **`menu_items`**: `id`, `tenant_id`, `category_id`, `branch_id` (nullable), `name`, `description`, `image_url`, `base_price_minor`, `dietary_type` (`VEG`, `NON_VEG`, `EGGETARIAN`, `VEGAN`), `prep_time_minutes`, `kitchen_station`, `is_available`, `is_active`, `tax_rate_bps` (nullable override).
- **`menu_item_variants`**: `id`, `tenant_id`, `menu_item_id`, `name`, `price_delta_minor`, `is_default`, `is_available`.
- **`menu_item_addons`**: `id`, `tenant_id`, `menu_item_id`, `name`, `price_minor`, `is_available`.
- **`orders`**: `id`, `tenant_id`, `branch_id`, `dining_session_id` (nullable for takeaway/delivery), `table_id` (nullable), `customer_id` (nullable), `order_number` (readable per-branch sequential/code), `order_type` (`DINE_IN`, `TAKEAWAY`, `PICKUP`, `DELIVERY`), `status` (`PLACED`, `ACCEPTED`, `PREPARING`, `READY`, `SERVED`, `COMPLETED`, `CANCELLED`, `REJECTED`), `special_instructions`, `delivery_address`, `delivery_fee_minor`, `subtotal_minor`, `tax_minor`, `total_minor`, `placed_at`, `accepted_at`, `ready_at`, `served_at`, `cancelled_at`, `cancel_reason`.
- **`order_items`**: `id`, `tenant_id`, `order_id`, `menu_item_id`, `item_name_snapshot`, `unit_price_minor_snapshot`, `variant_name_snapshot`, `variant_price_delta_minor`, `addons_snapshot` (JSONB), `quantity`, `line_total_minor`, `special_instructions`, `kitchen_station`, `prep_status` (`PENDING`, `PREPARING`, `READY`, `SERVED`, `CANCELLED`).
- **`service_requests`**: `id`, `tenant_id`, `branch_id`, `floor_id`, `table_id`, `dining_session_id`, `request_type` (`CALL_WAITER`, `WATER`, `CUTLERY`, `CLEANING`, `BILL_REQUEST`, `OTHER`), `note`, `status` (`OPEN`, `ACKNOWLEDGED`, `RESOLVED`), `assigned_waiter_id`, `created_at`, `resolved_at`.

### Billing, POS & Payments
- **`bills`**: `id`, `tenant_id`, `branch_id`, `dining_session_id` (nullable UNIQUE for dine-in), `order_id` (nullable for standalone takeaway/delivery), `invoice_number` (UNIQUE per tenant), `currency`, `subtotal_minor`, `discount_minor`, `discount_reason`, `service_charge_minor`, `tax_minor`, `delivery_fee_minor`, `total_minor`, `paid_minor`, `tax_breakdown_json` (CGST/SGST or configured breakdown), `gstin_snapshot`, `status` (`OPEN`, `PARTIALLY_PAID`, `PAID`, `VOIDED`, `REFUNDED`), `created_at`, `closed_at`, `version`.
- **`bill_splits`**: `id`, `tenant_id`, `bill_id`, `label`, `amount_minor`, `status` (`PENDING`, `PAID`).
- **`payments`**: `id`, `tenant_id`, `branch_id`, `bill_id`, `bill_split_id` (nullable), `provider` (`RAZORPAY`, `CASH`, `CARD_TERMINAL`, `UPI_MANUAL`), `method` (`UPI`, `CARD`, `NETBANKING`, `WALLET`, `CASH`), `amount_minor`, `currency`, `status` (`CREATED`, `PENDING`, `CAPTURED`, `FAILED`, `REFUNDED`, `PARTIALLY_REFUNDED`), `provider_order_id`, `provider_payment_id` (UNIQUE nullable), `provider_signature`, `idempotency_key` (UNIQUE), `recorded_by_user_id`, `verified_at`, `failure_reason`, `raw_metadata`.
- **`refunds`**: `id`, `tenant_id`, `payment_id`, `bill_id`, `amount_minor`, `reason`, `status` (`PENDING`, `PROCESSED`, `FAILED`), `provider_refund_id`, `authorized_by_user_id`, `created_at`.
- **`cash_register_shifts`**: `id`, `tenant_id`, `branch_id`, `cashier_user_id`, `opening_cash_minor`, `expected_cash_minor`, `actual_cash_minor`, `discrepancy_minor`, `status` (`OPEN`, `CLOSED`), `opened_at`, `closed_at`, `notes`.

### Inventory & Procurement
- **`ingredients`**: `id`, `tenant_id`, `branch_id`, `name`, `sku`, `unit` (`g`, `kg`, `ml`, `l`, `pcs`), `current_stock` (`NUMERIC(14,3)`), `low_stock_threshold` (`NUMERIC(14,3)`), `unit_cost_minor`, `expiry_date`, `is_active`.
- **`recipes`**: `id`, `tenant_id`, `menu_item_id`, `ingredient_id`, `quantity_required` (`NUMERIC(14,3)`).
- **`stock_movements`**: `id`, `tenant_id`, `branch_id`, `ingredient_id`, `movement_type` (`PURCHASE`, `CONSUMPTION`, `ADJUSTMENT`, `WASTAGE`, `RETURN`), `quantity_delta` (`NUMERIC(14,3)`), `unit_cost_minor`, `reference_type`, `reference_id`, `reason`, `performed_by_user_id`, `created_at`.
- **`suppliers`**: `id`, `tenant_id`, `name`, `contact_name`, `phone`, `email`, `address`, `gstin`, `is_active`.
- **`purchase_orders`**: `id`, `tenant_id`, `branch_id`, `supplier_id`, `po_number`, `status` (`DRAFT`, `ORDERED`, `PARTIALLY_RECEIVED`, `RECEIVED`, `CANCELLED`), `total_minor`, `ordered_at`, `received_at`, `created_by_user_id`.
- **`purchase_order_items`**: `id`, `tenant_id`, `purchase_order_id`, `ingredient_id`, `quantity_ordered`, `quantity_received`, `unit_cost_minor`.

### Customers, Feedback, Loyalty, Support & System
- **`customers`**: `id`, `tenant_id`, `full_name`, `phone`, `email`, `consent_marketing`, `consent_profile`, `preferences_json`, `loyalty_points`, `is_deleted`, `created_at`.
- **`feedback`**: `id`, `tenant_id`, `branch_id`, `dining_session_id`, `order_id`, `customer_id`, `rating` (1–5), `comment`, `is_private`, `complaint_status` (`NONE`, `OPEN`, `IN_REVIEW`, `RESOLVED`), `created_at`.
- **`loyalty_transactions`**: `id`, `tenant_id`, `customer_id`, `bill_id`, `points_delta`, `reason`, `created_at`.
- **`promotions`**: `id`, `tenant_id`, `code`, `name`, `discount_type` (`PERCENT_BPS`, `FIXED_MINOR`), `discount_value`, `min_order_minor`, `max_discount_minor`, `starts_at`, `ends_at`, `is_active`.
- **`notifications`**: `id`, `tenant_id`, `branch_id`, `recipient_user_id`, `channel` (`IN_APP`, `EMAIL`, `SMS`, `WEBHOOK`), `event_type`, `title`, `body`, `payload_json`, `status` (`PENDING`, `SENT`, `FAILED`), `retry_count`, `read_at`, `created_at`.
- **`support_tickets`**: `id`, `tenant_id`, `created_by_user_id`, `assigned_to_user_id`, `subject`, `description`, `priority`, `status` (`OPEN`, `IN_PROGRESS`, `RESOLVED`, `CLOSED`), `created_at`.
- **`audit_logs`**: `id`, `tenant_id` (nullable for platform), `actor_user_id`, `actor_role`, `action`, `entity_type`, `entity_id`, `before_json`, `after_json`, `ip_address`, `user_agent`, `created_at` (append-only).
- **`idempotency_keys`**: `id`, `key` (UNIQUE), `tenant_id`, `scope`, `request_hash`, `response_status`, `response_body`, `created_at`, `expires_at`.
- **`webhook_events`**: `id`, `provider`, `event_id` (UNIQUE), `event_type`, `payload_json`, `signature_verified`, `processed_at`, `status`.
