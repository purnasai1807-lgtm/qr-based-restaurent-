from __future__ import annotations

from fastapi import HTTPException, status

from app.models.enums import TableStatus

# Strictly controlled table status transition matrix.
# Crucially: PAYMENT_PENDING / BILL_REQUESTED / SERVED NEVER jump directly to AVAILABLE.
# A table must transition through CLEANING and be confirmed cleaned by authorized staff.
ALLOWED_TABLE_TRANSITIONS: dict[str, set[str]] = {
    TableStatus.AVAILABLE.value: {
        TableStatus.RESERVED.value,
        TableStatus.OCCUPIED.value,
        TableStatus.CLEANING.value,
        TableStatus.OUT_OF_SERVICE.value,
    },
    TableStatus.RESERVED.value: {
        TableStatus.RESERVED_CHECKED_IN.value,
        TableStatus.AVAILABLE.value,  # only on reservation cancel / no-show
        TableStatus.OUT_OF_SERVICE.value,
    },
    TableStatus.RESERVED_CHECKED_IN.value: {
        TableStatus.OCCUPIED.value,
        TableStatus.ORDERING.value,
        TableStatus.CLEANING.value,
    },
    TableStatus.OCCUPIED.value: {
        TableStatus.ORDERING.value,
        TableStatus.FOOD_PREPARATION.value,
        TableStatus.BILL_REQUESTED.value,
        TableStatus.CLEANING.value,
    },
    TableStatus.ORDERING.value: {
        TableStatus.FOOD_PREPARATION.value,
        TableStatus.BILL_REQUESTED.value,
        TableStatus.CLEANING.value,
    },
    TableStatus.FOOD_PREPARATION.value: {
        TableStatus.AWAITING_SERVICE.value,
        TableStatus.SERVED.value,
        TableStatus.BILL_REQUESTED.value,
        TableStatus.CLEANING.value,
    },
    TableStatus.AWAITING_SERVICE.value: {
        TableStatus.SERVED.value,
        TableStatus.FOOD_PREPARATION.value,
        TableStatus.BILL_REQUESTED.value,
        TableStatus.CLEANING.value,
    },
    TableStatus.SERVED.value: {
        TableStatus.ORDERING.value,
        TableStatus.FOOD_PREPARATION.value,
        TableStatus.BILL_REQUESTED.value,
        TableStatus.PAYMENT_PENDING.value,
        TableStatus.CLEANING.value,
    },
    TableStatus.BILL_REQUESTED.value: {
        TableStatus.PAYMENT_PENDING.value,
        TableStatus.ORDERING.value,
        TableStatus.FOOD_PREPARATION.value,
        TableStatus.CLEANING.value,
    },
    TableStatus.PAYMENT_PENDING.value: {
        TableStatus.CLEANING.value,
    },
    TableStatus.CLEANING.value: {
        TableStatus.AVAILABLE.value,
        TableStatus.OUT_OF_SERVICE.value,
    },
    TableStatus.OUT_OF_SERVICE.value: {
        TableStatus.AVAILABLE.value,
        TableStatus.CLEANING.value,
    },
}


def validate_table_transition(current_status: str, target_status: str) -> None:
    if current_status == target_status:
        return
    allowed = ALLOWED_TABLE_TRANSITIONS.get(current_status, set())
    if target_status not in allowed:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"Invalid table status transition from {current_status} to {target_status}.",
        )
