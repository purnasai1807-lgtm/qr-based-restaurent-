from __future__ import annotations

import pytest
from fastapi import HTTPException

from app.core.security import (
    compute_razorpay_payment_signature,
    compute_razorpay_webhook_signature,
    hash_password,
    verify_password,
    verify_razorpay_payment_signature,
    verify_razorpay_webhook_signature,
)
from app.modules.billing.calculator import calculate_bill_totals, split_amount_equally
from app.modules.hierarchy.state_machine import validate_table_transition


def test_password_hashing_and_verification():
    h = hash_password("MySecurePass#123")
    assert h != "MySecurePass#123"
    assert verify_password("MySecurePass#123", h) is True
    assert verify_password("wrong", h) is False


def test_integer_money_tax_exclusive_and_cgst_sgst_conservation():
    # ₹333.33 subtotal (33333 paise), 5% GST exclusive (500 bps)
    calc = calculate_bill_totals(
        subtotal_minor=33333,
        discount_minor=0,
        service_charge_bps=0,
        tax_rate_bps=500,
        tax_inclusive=False,
        gstin="36AABCS1429B1Z5",
    )
    assert calc.tax_minor == 1667  # round-half-up of 1666.65
    assert calc.total_minor == 35000
    assert calc.tax_breakdown["cgst_minor"] + calc.tax_breakdown["sgst_minor"] == calc.tax_minor


def test_integer_money_tax_inclusive_extraction():
    # ₹1050.00 inclusive of 5% GST -> tax must be exactly ₹50.00 (5000 paise), total unchanged
    calc = calculate_bill_totals(
        subtotal_minor=105000,
        discount_minor=0,
        service_charge_bps=0,
        tax_rate_bps=500,
        tax_inclusive=True,
    )
    assert calc.tax_minor == 5000
    assert calc.total_minor == 105000


def test_equal_bill_split_conserves_every_paise():
    shares = split_amount_equally(10000, 3)  # ₹100.00 split 3 ways
    assert shares == [3334, 3333, 3333]
    assert sum(shares) == 10000


def test_table_state_machine_forbids_payment_to_available_shortcut():
    with pytest.raises(HTTPException) as exc:
        validate_table_transition("PAYMENT_PENDING", "AVAILABLE")
    assert exc.value.status_code == 409

    # Valid path: PAYMENT_PENDING -> CLEANING -> AVAILABLE
    validate_table_transition("PAYMENT_PENDING", "CLEANING")
    validate_table_transition("CLEANING", "AVAILABLE")


def test_razorpay_hmac_signature_verification():
    sig = compute_razorpay_payment_signature("order_test_123", "pay_test_456", "sec")
    assert verify_razorpay_payment_signature("order_test_123", "pay_test_456", sig, "sec") is True
    assert verify_razorpay_payment_signature("order_test_123", "pay_test_456", "tampered", "sec") is False

    body = b'{"event":"payment.captured"}'
    wh_sig = compute_razorpay_webhook_signature(body, "wh_sec")
    assert verify_razorpay_webhook_signature(body, wh_sig, "wh_sec") is True
    assert verify_razorpay_webhook_signature(body, "bad", "wh_sec") is False


def test_cloud_postgres_url_normalization():
    from app.core.config import normalize_database_url

    raw = "postgres://user:pass@ep-cool-pooler.us-east-2.aws.neon.tech/neondb?sslmode=require&pgbouncer=true&supa=base-pooler.x"
    clean = normalize_database_url(raw)
    assert clean.startswith("postgresql+psycopg://")
    assert "sslmode=require" in clean
    assert "pgbouncer=" not in clean
    assert "supa=" not in clean
