from __future__ import annotations

import base64
from typing import Any


def _fmt_money(minor: int, currency: str = "INR") -> str:
    symbol = "Rs." if currency == "INR" else f"{currency} "
    return f"{symbol}{minor // 100}.{minor % 100:02d}"


def build_thermal_receipt_payload(
    *,
    restaurant_name: str,
    branch_name: str,
    address: str | None,
    gstin: str | None,
    invoice_number: str,
    table_code: str | None,
    currency: str,
    items: list[dict[str, Any]],
    subtotal_minor: int,
    discount_minor: int,
    service_charge_minor: int,
    tax_minor: int,
    tax_breakdown: dict[str, Any],
    total_minor: int,
    paid_minor: int,
    footer: str,
) -> dict[str, Any]:
    """
    Hardware abstraction layer for 80mm / 58mm ESC/POS thermal receipt printers.
    Generates standard ESC/POS byte stream (base64) + plain text preview.
    Note: Physical printer compatibility must be verified on target hardware before commercial launch.
    """
    width = 42
    lines: list[str] = [
        restaurant_name.upper().center(width),
        branch_name.center(width),
    ]
    if address:
        lines.append(address[:width].center(width))
    if gstin:
        lines.append(f"GSTIN: {gstin}".center(width))
    lines.append("-" * width)
    lines.append(f"Invoice: {invoice_number}")
    if table_code:
        lines.append(f"Table:   {table_code}")
    lines.append("-" * width)
    lines.append(f"{'ITEM':<22}{'QTY':>4}{'AMOUNT':>16}")
    lines.append("-" * width)
    for it in items:
        name = str(it["item_name"])[:21]
        qty = str(it["quantity"])
        amt = _fmt_money(int(it["line_total_minor"]), currency)
        lines.append(f"{name:<22}{qty:>4}{amt:>16}")
    lines.append("-" * width)
    lines.append(f"{'Subtotal':<24}{_fmt_money(subtotal_minor, currency):>18}")
    if discount_minor > 0:
        lines.append(f"{'Discount':<24}{'-' + _fmt_money(discount_minor, currency):>18}")
    if service_charge_minor > 0:
        lines.append(f"{'Service Charge':<24}{_fmt_money(service_charge_minor, currency):>18}")
    cgst = int(tax_breakdown.get("cgst_minor", 0))
    sgst = int(tax_breakdown.get("sgst_minor", 0))
    if tax_minor > 0:
        lines.append(f"{'CGST':<24}{_fmt_money(cgst, currency):>18}")
        lines.append(f"{'SGST':<24}{_fmt_money(sgst, currency):>18}")
    lines.append("=" * width)
    lines.append(f"{'GRAND TOTAL':<24}{_fmt_money(total_minor, currency):>18}")
    lines.append(f"{'PAID':<24}{_fmt_money(paid_minor, currency):>18}")
    lines.append("=" * width)
    lines.append(footer[:width].center(width))

    text_preview = "\n".join(lines)
    # ESC @ (init), text, LF x 3, GS V 1 (partial cut)
    escpos_bytes = b"\x1b@" + text_preview.encode("ascii", errors="replace") + b"\n\n\n\x1dV\x01"
    return {
        "protocol": "ESC/POS",
        "paper_width_cols": width,
        "hardware_verified_on_physical_device": False,
        "text_preview": text_preview,
        "escpos_base64": base64.b64encode(escpos_bytes).decode("ascii"),
    }
