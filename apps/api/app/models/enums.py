from __future__ import annotations

import enum


class UserRole(str, enum.Enum):
    SAAS_SUPER_ADMIN = "SAAS_SUPER_ADMIN"
    SAAS_SUPPORT_ADMIN = "SAAS_SUPPORT_ADMIN"
    RESTAURANT_OWNER = "RESTAURANT_OWNER"
    RESTAURANT_ADMIN = "RESTAURANT_ADMIN"
    BRANCH_MANAGER = "BRANCH_MANAGER"
    FLOOR_MANAGER = "FLOOR_MANAGER"
    CASHIER = "CASHIER"
    KITCHEN_MANAGER = "KITCHEN_MANAGER"
    KITCHEN_STAFF = "KITCHEN_STAFF"
    WAITER = "WAITER"
    INVENTORY_MANAGER = "INVENTORY_MANAGER"
    CUSTOMER = "CUSTOMER"


class TenantStatus(str, enum.Enum):
    TRIAL = "TRIAL"
    ACTIVE = "ACTIVE"
    SUSPENDED = "SUSPENDED"


class SubscriptionStatus(str, enum.Enum):
    TRIAL = "TRIAL"
    ACTIVE = "ACTIVE"
    PAST_DUE = "PAST_DUE"
    CANCELLED = "CANCELLED"


class TableType(str, enum.Enum):
    STANDARD = "STANDARD"
    BOOTH = "BOOTH"
    OUTDOOR = "OUTDOOR"
    VIP = "VIP"
    BAR = "BAR"


class TableStatus(str, enum.Enum):
    AVAILABLE = "AVAILABLE"
    RESERVED = "RESERVED"
    RESERVED_CHECKED_IN = "RESERVED_CHECKED_IN"
    OCCUPIED = "OCCUPIED"
    ORDERING = "ORDERING"
    FOOD_PREPARATION = "FOOD_PREPARATION"
    AWAITING_SERVICE = "AWAITING_SERVICE"
    SERVED = "SERVED"
    BILL_REQUESTED = "BILL_REQUESTED"
    PAYMENT_PENDING = "PAYMENT_PENDING"
    CLEANING = "CLEANING"
    OUT_OF_SERVICE = "OUT_OF_SERVICE"


class ReservationStatus(str, enum.Enum):
    PENDING = "PENDING"
    CONFIRMED = "CONFIRMED"
    CHECKED_IN = "CHECKED_IN"
    COMPLETED = "COMPLETED"
    CANCELLED = "CANCELLED"
    NO_SHOW = "NO_SHOW"


class DiningSessionStatus(str, enum.Enum):
    ACTIVE = "ACTIVE"
    BILL_REQUESTED = "BILL_REQUESTED"
    PAYMENT_PENDING = "PAYMENT_PENDING"
    CLOSED = "CLOSED"
    ABANDONED = "ABANDONED"


class WaitlistStatus(str, enum.Enum):
    WAITING = "WAITING"
    NOTIFIED = "NOTIFIED"
    SEATED = "SEATED"
    CANCELLED = "CANCELLED"
    NO_SHOW = "NO_SHOW"


class DietaryType(str, enum.Enum):
    VEG = "VEG"
    NON_VEG = "NON_VEG"
    EGGETARIAN = "EGGETARIAN"
    VEGAN = "VEGAN"


class OrderType(str, enum.Enum):
    DINE_IN = "DINE_IN"
    TAKEAWAY = "TAKEAWAY"
    PICKUP = "PICKUP"
    DELIVERY = "DELIVERY"


class OrderStatus(str, enum.Enum):
    PLACED = "PLACED"
    ACCEPTED = "ACCEPTED"
    PREPARING = "PREPARING"
    READY = "READY"
    SERVED = "SERVED"
    COMPLETED = "COMPLETED"
    CANCELLED = "CANCELLED"
    REJECTED = "REJECTED"


class OrderItemPrepStatus(str, enum.Enum):
    PENDING = "PENDING"
    PREPARING = "PREPARING"
    READY = "READY"
    SERVED = "SERVED"
    CANCELLED = "CANCELLED"


class ServiceRequestType(str, enum.Enum):
    CALL_WAITER = "CALL_WAITER"
    WATER = "WATER"
    CUTLERY = "CUTLERY"
    CLEANING = "CLEANING"
    BILL_REQUEST = "BILL_REQUEST"
    OTHER = "OTHER"


class ServiceRequestStatus(str, enum.Enum):
    OPEN = "OPEN"
    ACKNOWLEDGED = "ACKNOWLEDGED"
    RESOLVED = "RESOLVED"


class BillStatus(str, enum.Enum):
    OPEN = "OPEN"
    PARTIALLY_PAID = "PARTIALLY_PAID"
    PAID = "PAID"
    VOIDED = "VOIDED"
    REFUNDED = "REFUNDED"


class PaymentProvider(str, enum.Enum):
    RAZORPAY = "RAZORPAY"
    CASH = "CASH"
    CARD_TERMINAL = "CARD_TERMINAL"
    UPI_MANUAL = "UPI_MANUAL"
    ONLINE_MANUAL = "ONLINE_MANUAL"


class PaymentMethod(str, enum.Enum):
    ONLINE = "ONLINE"
    UPI = "UPI"
    CARD = "CARD"
    NETBANKING = "NETBANKING"
    WALLET = "WALLET"
    CASH = "CASH"


class PaymentStatus(str, enum.Enum):
    CREATED = "CREATED"
    PENDING = "PENDING"
    CAPTURED = "CAPTURED"
    FAILED = "FAILED"
    REFUNDED = "REFUNDED"
    PARTIALLY_REFUNDED = "PARTIALLY_REFUNDED"


class RefundStatus(str, enum.Enum):
    PENDING = "PENDING"
    PROCESSED = "PROCESSED"
    FAILED = "FAILED"


class CashShiftStatus(str, enum.Enum):
    OPEN = "OPEN"
    CLOSED = "CLOSED"


class StockMovementType(str, enum.Enum):
    PURCHASE = "PURCHASE"
    CONSUMPTION = "CONSUMPTION"
    ADJUSTMENT = "ADJUSTMENT"
    WASTAGE = "WASTAGE"
    RETURN = "RETURN"


class PurchaseOrderStatus(str, enum.Enum):
    DRAFT = "DRAFT"
    ORDERED = "ORDERED"
    PARTIALLY_RECEIVED = "PARTIALLY_RECEIVED"
    RECEIVED = "RECEIVED"
    CANCELLED = "CANCELLED"


class ComplaintStatus(str, enum.Enum):
    NONE = "NONE"
    OPEN = "OPEN"
    IN_REVIEW = "IN_REVIEW"
    RESOLVED = "RESOLVED"


class SupportTicketStatus(str, enum.Enum):
    OPEN = "OPEN"
    IN_PROGRESS = "IN_PROGRESS"
    RESOLVED = "RESOLVED"
    CLOSED = "CLOSED"


class NotificationChannel(str, enum.Enum):
    IN_APP = "IN_APP"
    EMAIL = "EMAIL"
    SMS = "SMS"
    WEBHOOK = "WEBHOOK"


class NotificationStatus(str, enum.Enum):
    PENDING = "PENDING"
    SENT = "SENT"
    FAILED = "FAILED"
