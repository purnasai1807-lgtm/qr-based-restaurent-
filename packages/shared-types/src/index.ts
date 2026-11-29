export type UserRole =
  | "SAAS_SUPER_ADMIN"
  | "SAAS_SUPPORT_ADMIN"
  | "RESTAURANT_OWNER"
  | "RESTAURANT_ADMIN"
  | "BRANCH_MANAGER"
  | "FLOOR_MANAGER"
  | "CASHIER"
  | "KITCHEN_MANAGER"
  | "KITCHEN_STAFF"
  | "WAITER"
  | "INVENTORY_MANAGER"
  | "CUSTOMER";

export type TableStatus =
  | "AVAILABLE"
  | "RESERVED"
  | "RESERVED_CHECKED_IN"
  | "OCCUPIED"
  | "ORDERING"
  | "FOOD_PREPARATION"
  | "AWAITING_SERVICE"
  | "SERVED"
  | "BILL_REQUESTED"
  | "PAYMENT_PENDING"
  | "CLEANING"
  | "OUT_OF_SERVICE";

export type OrderType = "DINE_IN" | "TAKEAWAY" | "PICKUP" | "DELIVERY";

export type OrderStatus =
  | "PLACED"
  | "ACCEPTED"
  | "PREPARING"
  | "READY"
  | "SERVED"
  | "COMPLETED"
  | "CANCELLED"
  | "REJECTED";

export type DietaryType = "VEG" | "NON_VEG" | "EGGETARIAN" | "VEGAN";

export type PaymentMethod = "ONLINE" | "UPI" | "CARD" | "NETBANKING" | "WALLET" | "CASH";
export type PaymentStatus = "CREATED" | "PENDING" | "CAPTURED" | "FAILED" | "REFUNDED" | "PARTIALLY_REFUNDED";

export interface RoleAssignment {
  role: UserRole;
  tenant_id: string | null;
  branch_id: string | null;
  floor_id: string | null;
}

export interface AuthUser {
  id: string;
  email: string;
  full_name: string;
  phone: string | null;
  tenant_id: string | null;
  roles: RoleAssignment[];
  permissions: string[];
}
