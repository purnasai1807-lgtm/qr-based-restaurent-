import React from "react";

export function formatMinorCurrency(amountMinor: number, currency = "INR"): string {
  const major = amountMinor / 100;
  try {
    return new Intl.NumberFormat(currency === "INR" ? "en-IN" : "en-US", {
      style: "currency",
      currency,
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    }).format(major);
  } catch {
    return `${currency} ${major.toFixed(2)}`;
  }
}

export const TABLE_STATUS_META: Record<
  string,
  { label: string; bg: string; text: string; dot: string }
> = {
  AVAILABLE: { label: "Available", bg: "bg-emerald-50 border-emerald-200", text: "text-emerald-800", dot: "bg-emerald-500" },
  RESERVED: { label: "Reserved", bg: "bg-amber-50 border-amber-200", text: "text-amber-800", dot: "bg-amber-500" },
  RESERVED_CHECKED_IN: { label: "Checked In", bg: "bg-yellow-50 border-yellow-200", text: "text-yellow-800", dot: "bg-yellow-500" },
  OCCUPIED: { label: "Occupied", bg: "bg-sky-50 border-sky-200", text: "text-sky-800", dot: "bg-sky-500" },
  ORDERING: { label: "Ordering", bg: "bg-blue-50 border-blue-200", text: "text-blue-800", dot: "bg-blue-500" },
  FOOD_PREPARATION: { label: "Preparing", bg: "bg-orange-50 border-orange-200", text: "text-orange-800", dot: "bg-orange-500" },
  AWAITING_SERVICE: { label: "Ready to Serve", bg: "bg-purple-50 border-purple-200", text: "text-purple-800", dot: "bg-purple-500" },
  SERVED: { label: "Served", bg: "bg-indigo-50 border-indigo-200", text: "text-indigo-800", dot: "bg-indigo-500" },
  BILL_REQUESTED: { label: "Bill Requested", bg: "bg-rose-50 border-rose-200", text: "text-rose-800", dot: "bg-rose-500" },
  PAYMENT_PENDING: { label: "Payment Pending", bg: "bg-pink-50 border-pink-200", text: "text-pink-800", dot: "bg-pink-500" },
  CLEANING: { label: "Needs Cleaning", bg: "bg-slate-100 border-slate-300", text: "text-slate-700", dot: "bg-slate-500" },
  OUT_OF_SERVICE: { label: "Out of Service", bg: "bg-zinc-200 border-zinc-300", text: "text-zinc-600", dot: "bg-zinc-500" },
};
