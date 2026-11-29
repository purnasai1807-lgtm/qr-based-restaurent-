from __future__ import annotations

from dataclasses import dataclass
from typing import Any


def round_bps(amount_minor: int, bps: int) -> int:
    """Exact integer round-half-up calculation for basis points (100 bps = 1.00%)."""
    if amount_minor <= 0 or bps <= 0:
        return 0
    return (amount_minor * bps + 5000) // 10000


@dataclass(frozen=True)
class BillCalculation:
    subtotal_minor: int
    discount_minor: int
    service_charge_minor: int
    tax_minor: int
    delivery_fee_minor: int
    total_minor: int
    tax_breakdown: dict[str, Any]


def calculate_bill_totals(
    *,
    subtotal_minor: int,
    discount_minor: int,
    service_charge_bps: int,
    tax_rate_bps: int,
    tax_inclusive: bool,
    delivery_fee_minor: int = 0,
    gstin: str | None = None,
) -> BillCalculation:
    """
    Pure integer minor-unit financial calculation. Zero floating-point arithmetic.
    For India GST, splits total tax cleanly into CGST (50%) and SGST (50%) with exact paise conservation.
    """
    subtotal = max(0, int(subtotal_minor))
    discount = min(subtotal, max(0, int(discount_minor)))
    net_after_discount = subtotal - discount
    service_charge = round_bps(net_after_discount, service_charge_bps)
    taxable_base = net_after_discount + service_charge

    if tax_inclusive and tax_rate_bps > 0:
        tax_minor = (taxable_base * tax_rate_bps + ((10000 + tax_rate_bps) // 2)) // (10000 + tax_rate_bps)
        total_minor = taxable_base + max(0, int(delivery_fee_minor))
    else:
        tax_minor = round_bps(taxable_base, tax_rate_bps)
        total_minor = taxable_base + tax_minor + max(0, int(delivery_fee_minor))

    cgst_minor = tax_minor // 2
    sgst_minor = tax_minor - cgst_minor

    return BillCalculation(
        subtotal_minor=subtotal,
        discount_minor=discount,
        service_charge_minor=service_charge,
        tax_minor=tax_minor,
        delivery_fee_minor=max(0, int(delivery_fee_minor)),
        total_minor=total_minor,
        tax_breakdown={
            "tax_inclusive": tax_inclusive,
            "tax_rate_bps": tax_rate_bps,
            "tax_rate_percent": f"{tax_rate_bps / 100:.2f}%",
            "cgst_minor": cgst_minor,
            "sgst_minor": sgst_minor,
            "gstin": gstin,
        },
    )


def split_amount_equally(total_minor: int, parts: int) -> list[int]:
    if parts < 1:
        raise ValueError("parts must be >= 1")
    base = total_minor // parts
    rem = total_minor % parts
    return [base + (1 if i < rem else 0) for i in range(parts)]
