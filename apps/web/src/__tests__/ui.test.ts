import { describe, expect, it } from "vitest";
import { formatMinorCurrency, TABLE_STATUS_META } from "@dineos/ui";
import { generateIdempotencyKey } from "@dineos/api-client";
import { t } from "../lib/i18n";

describe("DineOS Frontend Utilities", () => {
  it("formats INR minor units accurately without floating-point drift", () => {
    expect(formatMinorCurrency(25050, "INR")).toContain("250.50");
    expect(formatMinorCurrency(0, "INR")).toContain("0.00");
    expect(formatMinorCurrency(100000, "INR")).toContain("1,000.00");
  });

  it("defines visual metadata for all 12 table states", () => {
    const required = [
      "AVAILABLE",
      "RESERVED",
      "RESERVED_CHECKED_IN",
      "OCCUPIED",
      "ORDERING",
      "FOOD_PREPARATION",
      "AWAITING_SERVICE",
      "SERVED",
      "BILL_REQUESTED",
      "PAYMENT_PENDING",
      "CLEANING",
      "OUT_OF_SERVICE",
    ];
    for (const st of required) {
      expect(TABLE_STATUS_META[st]).toBeDefined();
      expect(TABLE_STATUS_META[st].label.length).toBeGreaterThan(0);
    }
  });

  it("generates unique idempotency keys", () => {
    const a = generateIdempotencyKey();
    const b = generateIdempotencyKey();
    expect(a).not.toEqual(b);
  });

  it("resolves English and Hindi translations cleanly", () => {
    expect(t("browse_menu", "en")).toBe("Menu");
    expect(t("browse_menu", "hi")).toBe("मेनू");
  });
});
