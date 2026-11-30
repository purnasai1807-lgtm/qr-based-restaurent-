"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { apiRequest } from "@dineos/api-client";
import { formatMinorCurrency } from "@dineos/ui";
import {
  Ban,
  CreditCard,
  Loader2,
  Percent,
  Printer,
  Receipt,
  RefreshCw,
  RotateCcw,
  Split,
  Wallet,
  X,
} from "lucide-react";
import { API_V1, getWsBaseUrl } from "@/lib/config";
import { useAuth } from "@/lib/auth-context";
import { useRealtimeSocket } from "@/lib/use-websocket";
import { TopNav } from "@/components/TopNav";
import { PageSkeleton } from "@/components/Skeletons";

export default function PosPage() {
  const { accessToken, loading, user, hasPermission } = useAuth();
  const router = useRouter();
  const [branches, setBranches] = useState<any[]>([]);
  const [branchesLoaded, setBranchesLoaded] = useState(false);
  const [branchId, setBranchId] = useState("");
  const [sessions, setSessions] = useState<any[]>([]);
  const [bills, setBills] = useState<any[]>([]);
  const [shifts, setShifts] = useState<any[]>([]);
  const [billStatusFilter, setBillStatusFilter] = useState<string>("ALL");
  const [selectedBillId, setSelectedBillId] = useState<string | null>(null);
  const [receipt, setReceipt] = useState<any>(null);

  // Payment form
  const [payMethod, setPayMethod] = useState("CASH");
  const [payAmountRupees, setPayAmountRupees] = useState("");
  const [payReference, setPayReference] = useState("");

  // Cash shift inputs (cleanly empty — zero fake defaults)
  const [openingCash, setOpeningCash] = useState("");
  const [closingCash, setClosingCash] = useState("");
  const [shiftNotes, setShiftNotes] = useState("");

  // Discount / Split / Void / Refund controls
  const [showDiscount, setShowDiscount] = useState(false);
  const [discountAmountRupees, setDiscountAmountRupees] = useState("");
  const [promoCode, setPromoCode] = useState("");
  const [discountReason, setDiscountReason] = useState("");

  const [showSplit, setShowSplit] = useState(false);
  const [splitParts, setSplitParts] = useState(2);

  const [showVoid, setShowVoid] = useState(false);
  const [voidReason, setVoidReason] = useState("");

  const [refundPayment, setRefundPayment] = useState<any>(null);
  const [refundAmountRupees, setRefundAmountRupees] = useState("");
  const [refundReason, setRefundReason] = useState("");

  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  const currency = user?.restaurant?.currency || "INR";
  const canDiscount = hasPermission("billing:discount");
  const canVoid = hasPermission("billing:void");
  const canRefund = hasPermission("payments:refund");

  const loadAll = useCallback(async () => {
    if (!accessToken || !branchId) return;
    try {
      const [s, b, sh] = await Promise.all([
        apiRequest<any[]>(API_V1, `/sessions?branch_id=${branchId}&active_only=true`, { token: accessToken }),
        apiRequest<any[]>(API_V1, `/billing/bills?branch_id=${branchId}`, { token: accessToken }),
        apiRequest<any[]>(API_V1, `/billing/cash-shifts?branch_id=${branchId}`, { token: accessToken }).catch(() => []),
      ]);
      setSessions(s);
      setBills(b);
      setShifts(sh);
    } catch (e: any) {
      setErr(e?.detail || e?.message || "Failed to load POS data.");
    }
  }, [accessToken, branchId]);

  useEffect(() => {
    if (!loading && !accessToken) {
      router.push("/login");
      return;
    }
    if (accessToken) {
      apiRequest<any[]>(API_V1, "/branches", { token: accessToken })
        .then((b) => {
          setBranches(b);
          if (b.length) setBranchId((prev) => prev || b[0].id);
        })
        .catch((e: any) => setErr(e?.detail || e?.message || "Failed to load branches."))
        .finally(() => setBranchesLoaded(true));
    }
  }, [loading, accessToken, router]);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  const wsUrl = accessToken && branchId ? `${getWsBaseUrl()}/ws/branch/${branchId}?token=${accessToken}&channel=pos` : null;
  const { connected } = useRealtimeSocket(wsUrl, () => loadAll());

  useEffect(() => {
    if (!branchId || connected) return;
    const id = setInterval(() => loadAll(), 6000);
    return () => clearInterval(id);
  }, [branchId, connected, loadAll]);

  const selectedBill = useMemo(
    () => bills.find((b) => b.id === selectedBillId) || null,
    [bills, selectedBillId]
  );

  const filteredBills = useMemo(() => {
    if (billStatusFilter === "ALL") return bills;
    return bills.filter((b) => b.status === billStatusFilter);
  }, [bills, billStatusFilter]);

  const runAction = async (fn: () => Promise<void>, success: string) => {
    setBusy(true);
    setErr(null);
    setMsg(null);
    try {
      await fn();
      await loadAll();
      setMsg(success);
    } catch (e: any) {
      setErr(e?.detail || e?.message || "Action failed.");
    } finally {
      setBusy(false);
    }
  };

  const openShift = shifts.find((s) => s.status === "OPEN");

  if (loading || (!branchesLoaded && !err)) {
    return (
      <div className="min-h-screen bg-[#faf9f6]">
        <TopNav />
        <PageSkeleton cards={4} />
      </div>
    );
  }

  if (branchesLoaded && branches.length === 0) {
    return (
      <div className="min-h-screen bg-[#faf9f6]">
        <TopNav />
        <main className="max-w-md mx-auto px-4 py-16">
          <div className="bg-white rounded-3xl border border-stone-200 p-8 text-center shadow-xs space-y-4">
            <h1 className="text-xl font-extrabold text-slate-900">No Branch Configured Yet</h1>
            <p className="text-sm text-slate-600">
              Create your first branch, floors, and tables in the Setup Wizard to open POS billing and cash drawer shifts.
            </p>
            <button
              onClick={() => router.push("/onboarding")}
              className="w-full py-2.5 rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-sm font-bold"
            >
              Open Setup Wizard
            </button>
          </div>
        </main>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#faf9f6]">
      <div className="no-print">
        <TopNav />
      </div>
      <main className="max-w-7xl mx-auto px-4 sm:px-6 py-6 space-y-6">
        {/* Header */}
        <div className="flex flex-wrap items-center justify-between gap-4 no-print">
          <div>
            <h1 className="text-2xl font-extrabold text-slate-900 tracking-tight">POS, Billing &amp; Cash Reconciliation</h1>
            <p className="text-xs text-slate-500 mt-1 flex items-center gap-2">
              <span className={`w-2 h-2 rounded-full ${connected ? "bg-emerald-500 animate-pulse" : "bg-amber-400"}`} />
              Generate bills, apply discounts or splits, record payments, process refunds, and reconcile cash drawer shifts.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <select
              value={branchId}
              onChange={(e) => {
                setBranchId(e.target.value);
                setSelectedBillId(null);
                setReceipt(null);
              }}
              className="px-3.5 py-2 rounded-xl border border-slate-300 bg-white text-sm font-semibold text-slate-800"
            >
              {branches.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name}
                </option>
              ))}
            </select>
            <button
              onClick={loadAll}
              className="p-2.5 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-slate-600"
              aria-label="Refresh POS"
            >
              <RefreshCw className="w-4 h-4" />
            </button>
          </div>
        </div>

        {msg && (
          <div className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-sm font-medium flex items-center justify-between gap-2 no-print">
            <span>{msg}</span>
            <button onClick={() => setMsg(null)}><X className="w-4 h-4" /></button>
          </div>
        )}
        {err && (
          <div className="p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-sm font-medium flex items-center justify-between gap-2 no-print">
            <span>{err}</span>
            <button onClick={() => setErr(null)}><X className="w-4 h-4" /></button>
          </div>
        )}

        {/* Cash Drawer Shift Bar */}
        <section className="bg-white rounded-2xl border border-slate-200 p-5 shadow-xs flex flex-wrap items-center justify-between gap-4 no-print">
          <div className="flex items-center gap-3.5">
            <div className={`w-10 h-10 rounded-xl flex items-center justify-center ${openShift ? "bg-emerald-50 text-emerald-700" : "bg-slate-100 text-slate-600"}`}>
              <Wallet className="w-5 h-5" />
            </div>
            <div>
              <div className="text-sm font-bold text-slate-900">
                {openShift ? "Cash Drawer Shift Open" : "No Open Cash Drawer Shift"}
              </div>
              <div className="text-xs text-slate-500 mt-0.5">
                {openShift ? (
                  <>
                    Opening: <strong className="font-mono text-slate-800">{formatMinorCurrency(openShift.opening_cash_minor, currency)}</strong> · Expected Cash:{" "}
                    <strong className="font-mono text-teal-800">{formatMinorCurrency(openShift.expected_cash_minor, currency)}</strong>
                  </>
                ) : (
                  "Enter the actual opening float in your drawer to begin tracking cash collections."
                )}
              </div>
            </div>
          </div>

          {!openShift ? (
            <div className="flex flex-wrap items-center gap-2">
              <input
                type="number"
                min="0"
                step="0.01"
                value={openingCash}
                onChange={(e) => setOpeningCash(e.target.value)}
                placeholder="Opening float ₹"
                className="w-36 px-3 py-2 rounded-xl border border-slate-300 text-sm font-mono"
              />
              <button
                disabled={busy}
                onClick={() =>
                  runAction(async () => {
                    await apiRequest(API_V1, "/billing/cash-shifts/open", {
                      method: "POST",
                      token: accessToken,
                      body: {
                        branch_id: branchId,
                        opening_cash_minor: Math.round(parseFloat(openingCash || "0") * 100),
                      },
                    });
                    setOpeningCash("");
                  }, "Cash shift opened.")
                }
                className="px-4 py-2 rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-xs font-bold"
              >
                Open Shift
              </button>
            </div>
          ) : (
            <div className="flex flex-wrap items-center gap-2">
              <input
                type="number"
                min="0"
                step="0.01"
                value={closingCash}
                onChange={(e) => setClosingCash(e.target.value)}
                placeholder="Counted cash ₹"
                className="w-36 px-3 py-2 rounded-xl border border-slate-300 text-sm font-mono"
              />
              <input
                value={shiftNotes}
                onChange={(e) => setShiftNotes(e.target.value)}
                placeholder="Shift notes (optional)"
                className="w-44 px-3 py-2 rounded-xl border border-slate-300 text-sm"
              />
              <button
                disabled={busy || !closingCash}
                onClick={() =>
                  runAction(async () => {
                    await apiRequest(API_V1, `/billing/cash-shifts/${openShift.id}/close`, {
                      method: "POST",
                      token: accessToken,
                      body: {
                        actual_cash_minor: Math.round(parseFloat(closingCash) * 100),
                        notes: shiftNotes.trim() || undefined,
                      },
                    });
                    setClosingCash("");
                    setShiftNotes("");
                  }, "Cash shift closed & reconciled.")
                }
                className="px-4 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 disabled:opacity-50 text-white text-xs font-bold"
              >
                Close &amp; Reconcile
              </button>
            </div>
          )}
        </section>

        {/* Main POS Grid */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          {/* Active Sessions (5 cols) */}
          <section className="lg:col-span-5 bg-white rounded-2xl border border-slate-200 p-5 shadow-xs space-y-3 no-print">
            <h2 className="font-bold text-slate-900 flex items-center gap-2">
              <Receipt className="w-4 h-4 text-teal-700" /> Active Dining Sessions ({sessions.length})
            </h2>
            {sessions.length === 0 ? (
              <p className="text-sm text-slate-500 py-10 text-center">No active dining sessions right now.</p>
            ) : (
              <div className="space-y-2.5 max-h-[540px] overflow-y-auto pr-1">
                {sessions.map((s) => (
                  <div key={s.id} className="p-4 rounded-xl border border-slate-200 hover:border-slate-300 transition space-y-2.5">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="font-extrabold text-slate-900">
                          {s.table_code} <span className="text-xs font-medium text-slate-500">({s.table_name})</span>
                        </div>
                        <div className="text-xs text-slate-500 mt-0.5">
                          {s.guest_name || "Walk-in"} · {s.guest_count} guests · PIN <span className="font-mono font-bold text-slate-700">{s.join_pin}</span> · {s.duration_minutes}m
                        </div>
                      </div>
                      <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-slate-100 text-slate-700">
                        {s.status.replaceAll("_", " ")}
                      </span>
                    </div>

                    {s.bill && (
                      <div className="text-xs font-semibold text-teal-800 bg-teal-50/70 px-3 py-1.5 rounded-lg flex items-center justify-between">
                        <span className="font-mono">{s.bill.invoice_number}</span>
                        <span className="font-mono">
                          {formatMinorCurrency(s.bill.total_minor, currency)} ({s.bill.status})
                        </span>
                      </div>
                    )}

                    <div className="flex flex-wrap gap-2">
                      <button
                        disabled={busy}
                        onClick={() =>
                          runAction(async () => {
                            const b = await apiRequest<any>(API_V1, `/billing/sessions/${s.id}/generate`, {
                              method: "POST",
                              token: accessToken,
                            });
                            setSelectedBillId(b.id);
                            setReceipt(null);
                          }, `Bill ready for ${s.table_code}.`)
                        }
                        className="flex-1 px-3 py-2 rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-xs font-bold"
                      >
                        {s.bill ? "Refresh / View Bill" : "Generate Bill"}
                      </button>
                      {s.bill?.status === "PAID" && (
                        <button
                          disabled={busy}
                          onClick={() =>
                            runAction(async () => {
                              await apiRequest(API_V1, `/sessions/${s.id}/close`, {
                                method: "POST",
                                token: accessToken,
                                body: {},
                              });
                            }, `${s.table_code} closed and sent to Cleaning Queue.`)
                          }
                          className="flex-1 px-3 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold"
                        >
                          Close → Cleaning
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>

          {/* Bills & Full Settlement Desk (7 cols) */}
          <section className="lg:col-span-7 bg-white rounded-2xl border border-slate-200 p-5 shadow-xs space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2 no-print">
              <h2 className="font-bold text-slate-900 flex items-center gap-2">
                <CreditCard className="w-4 h-4 text-teal-700" /> Bills &amp; Settlement ({filteredBills.length})
              </h2>
              <div className="flex flex-wrap gap-1">
                {["ALL", "OPEN", "PARTIALLY_PAID", "PAID", "VOIDED", "REFUNDED"].map((st) => (
                  <button
                    key={st}
                    onClick={() => setBillStatusFilter(st)}
                    className={`px-2.5 py-1 rounded-lg text-[11px] font-bold transition ${
                      billStatusFilter === st
                        ? "bg-slate-900 text-white"
                        : "bg-slate-100 text-slate-600 hover:bg-slate-200"
                    }`}
                  >
                    {st === "PARTIALLY_PAID" ? "PARTIAL" : st}
                  </button>
                ))}
              </div>
            </div>

            {filteredBills.length === 0 ? (
              <p className="text-sm text-slate-500 py-8 text-center no-print">No bills match this filter.</p>
            ) : (
              <div className="space-y-2 max-h-56 overflow-y-auto pr-1 no-print">
                {filteredBills.map((b) => (
                  <button
                    key={b.id}
                    onClick={() => {
                      setSelectedBillId(b.id);
                      setReceipt(null);
                      setPayAmountRupees("");
                      setShowDiscount(false);
                      setShowSplit(false);
                      setShowVoid(false);
                    }}
                    className={`w-full text-left p-3.5 rounded-xl border flex items-center justify-between transition ${
                      selectedBill?.id === b.id
                        ? "border-teal-600 bg-teal-50/70 ring-1 ring-teal-600"
                        : "border-slate-200 hover:bg-slate-50"
                    }`}
                  >
                    <div>
                      <div className="font-bold text-sm text-slate-900 font-mono">{b.invoice_number}</div>
                      <div className="text-xs text-slate-500 mt-0.5">
                        Total <strong className="font-mono text-slate-800">{formatMinorCurrency(b.total_minor, currency)}</strong> · Paid{" "}
                        <span className="font-mono">{formatMinorCurrency(b.paid_minor, currency)}</span>
                        {b.discount_minor > 0 && (
                          <span className="ml-2 text-emerald-700 font-semibold">
                            (-{formatMinorCurrency(b.discount_minor, currency)})
                          </span>
                        )}
                      </div>
                    </div>
                    <span
                      className={`px-2.5 py-1 rounded-full text-[11px] font-bold ${
                        b.status === "PAID"
                          ? "bg-emerald-100 text-emerald-800"
                          : b.status === "VOIDED" || b.status === "REFUNDED"
                          ? "bg-slate-200 text-slate-700"
                          : "bg-amber-100 text-amber-800"
                      }`}
                    >
                      {b.status}
                    </span>
                  </button>
                ))}
              </div>
            )}

            {/* Selected Bill Detail */}
            {selectedBill && (
              <div className="p-5 rounded-2xl bg-slate-50 border border-slate-200 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2 no-print">
                  <div>
                    <div className="font-extrabold text-slate-900 font-mono text-base">{selectedBill.invoice_number}</div>
                    {selectedBill.gstin_snapshot && (
                      <div className="text-[11px] text-slate-500 font-mono">GSTIN: {selectedBill.gstin_snapshot}</div>
                    )}
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    {canDiscount && (selectedBill.status === "OPEN" || selectedBill.status === "PARTIALLY_PAID") && (
                      <button
                        onClick={() => setShowDiscount((v) => !v)}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-white border border-slate-300 text-xs font-semibold text-slate-700 hover:bg-slate-100"
                      >
                        <Percent className="w-3.5 h-3.5" /> Discount
                      </button>
                    )}
                    {selectedBill.status === "OPEN" && selectedBill.paid_minor === 0 && (
                      <button
                        onClick={() => setShowSplit((v) => !v)}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-white border border-slate-300 text-xs font-semibold text-slate-700 hover:bg-slate-100"
                      >
                        <Split className="w-3.5 h-3.5" /> Split
                      </button>
                    )}
                    {canVoid && selectedBill.status === "OPEN" && selectedBill.paid_minor === 0 && (
                      <button
                        onClick={() => setShowVoid((v) => !v)}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-white border border-rose-200 text-xs font-semibold text-rose-700 hover:bg-rose-50"
                      >
                        <Ban className="w-3.5 h-3.5" /> Void
                      </button>
                    )}
                    <button
                      onClick={async () => {
                        const r = await apiRequest<any>(API_V1, `/billing/bills/${selectedBill.id}/receipt`, {
                          token: accessToken,
                        });
                        setReceipt(r);
                      }}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-teal-700 text-white text-xs font-semibold hover:bg-teal-800"
                    >
                      <Printer className="w-3.5 h-3.5" /> Receipt
                    </button>
                  </div>
                </div>

                {/* Totals Breakdown */}
                <div className="text-xs space-y-1.5 text-slate-600 bg-white p-3.5 rounded-xl border border-slate-200 no-print">
                  <div className="flex justify-between">
                    <span>Subtotal</span>
                    <span className="font-mono">{formatMinorCurrency(selectedBill.subtotal_minor, currency)}</span>
                  </div>
                  {selectedBill.discount_minor > 0 && (
                    <div className="flex justify-between text-emerald-700 font-medium">
                      <span>
                        Discount {selectedBill.promotion_code ? `(${selectedBill.promotion_code})` : ""}{" "}
                        {selectedBill.discount_reason ? `· ${selectedBill.discount_reason}` : ""}
                      </span>
                      <span className="font-mono">-{formatMinorCurrency(selectedBill.discount_minor, currency)}</span>
                    </div>
                  )}
                  {selectedBill.service_charge_minor > 0 && (
                    <div className="flex justify-between">
                      <span>Service Charge</span>
                      <span className="font-mono">{formatMinorCurrency(selectedBill.service_charge_minor, currency)}</span>
                    </div>
                  )}
                  <div className="flex justify-between">
                    <span>
                      GST{" "}
                      {selectedBill.tax_breakdown?.cgst_minor
                        ? `(CGST ${formatMinorCurrency(selectedBill.tax_breakdown.cgst_minor, currency)} + SGST ${formatMinorCurrency(selectedBill.tax_breakdown.sgst_minor, currency)})`
                        : ""}
                    </span>
                    <span className="font-mono">{formatMinorCurrency(selectedBill.tax_minor, currency)}</span>
                  </div>
                  <div className="flex justify-between font-bold text-slate-900 pt-1.5 border-t border-slate-200 text-sm">
                    <span>Total</span>
                    <span className="font-mono">{formatMinorCurrency(selectedBill.total_minor, currency)}</span>
                  </div>
                  <div className="flex justify-between text-emerald-700">
                    <span>Paid</span>
                    <span className="font-mono">{formatMinorCurrency(selectedBill.paid_minor, currency)}</span>
                  </div>
                  <div className="flex justify-between font-extrabold text-slate-900 text-sm">
                    <span>Balance Due</span>
                    <span className="font-mono">{formatMinorCurrency(selectedBill.balance_minor, currency)}</span>
                  </div>
                </div>

                {/* Discount / Promo Panel */}
                {showDiscount && (
                  <div className="p-3.5 rounded-xl bg-white border border-teal-200 space-y-2.5 no-print">
                    <div className="text-xs font-bold text-slate-900">Apply Discount or Promotion Code</div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      <input
                        value={promoCode}
                        onChange={(e) => setPromoCode(e.target.value.toUpperCase())}
                        placeholder="Promo code (e.g., WELCOME10)"
                        className="px-3 py-2 rounded-lg border border-slate-300 text-xs font-mono"
                      />
                      <input
                        type="number"
                        min="0"
                        step="0.01"
                        value={discountAmountRupees}
                        onChange={(e) => setDiscountAmountRupees(e.target.value)}
                        placeholder="Or flat discount ₹"
                        disabled={Boolean(promoCode.trim())}
                        className="px-3 py-2 rounded-lg border border-slate-300 text-xs font-mono disabled:bg-slate-100"
                      />
                    </div>
                    <input
                      value={discountReason}
                      onChange={(e) => setDiscountReason(e.target.value)}
                      placeholder="Audit reason (required, e.g., Loyalty coupon / Manager comp)"
                      className="w-full px-3 py-2 rounded-lg border border-slate-300 text-xs"
                    />
                    <div className="flex justify-end gap-2">
                      <button
                        onClick={() => setShowDiscount(false)}
                        className="px-3 py-1.5 rounded-lg text-xs text-slate-600"
                      >
                        Cancel
                      </button>
                      <button
                        disabled={busy || discountReason.trim().length < 2 || (!promoCode.trim() && !discountAmountRupees)}
                        onClick={() =>
                          runAction(async () => {
                            await apiRequest(API_V1, `/billing/bills/${selectedBill.id}/discount`, {
                              method: "POST",
                              token: accessToken,
                              body: {
                                promotion_code: promoCode.trim() || undefined,
                                discount_minor: promoCode.trim()
                                  ? undefined
                                  : Math.round(parseFloat(discountAmountRupees || "0") * 100),
                                reason: discountReason.trim(),
                              },
                            });
                            setShowDiscount(false);
                            setPromoCode("");
                            setDiscountAmountRupees("");
                            setDiscountReason("");
                          }, "Discount applied to bill.")
                        }
                        className="px-4 py-1.5 rounded-lg bg-teal-700 text-white text-xs font-bold disabled:opacity-50"
                      >
                        Apply Discount
                      </button>
                    </div>
                  </div>
                )}

                {/* Split Bill Panel */}
                {showSplit && (
                  <div className="p-3.5 rounded-xl bg-white border border-slate-300 space-y-2.5 no-print">
                    <div className="text-xs font-bold text-slate-900">Split Bill Equally</div>
                    <div className="flex items-center gap-2">
                      {[2, 3, 4, 5, 6].map((n) => (
                        <button
                          key={n}
                          onClick={() => setSplitParts(n)}
                          className={`px-3 py-1.5 rounded-lg text-xs font-bold border ${
                            splitParts === n ? "bg-slate-900 text-white border-slate-900" : "bg-white text-slate-700 border-slate-300"
                          }`}
                        >
                          {n} Ways
                        </button>
                      ))}
                      <button
                        disabled={busy}
                        onClick={() =>
                          runAction(async () => {
                            await apiRequest(API_V1, `/billing/bills/${selectedBill.id}/split`, {
                              method: "POST",
                              token: accessToken,
                              body: { equal_parts: splitParts },
                            });
                            setShowSplit(false);
                          }, `Bill split equally into ${splitParts} shares.`)
                        }
                        className="ml-auto px-4 py-1.5 rounded-lg bg-teal-700 text-white text-xs font-bold"
                      >
                        Create Splits
                      </button>
                    </div>
                  </div>
                )}

                {/* Void Bill Panel */}
                {showVoid && (
                  <div className="p-3.5 rounded-xl bg-rose-50 border border-rose-200 space-y-2.5 no-print">
                    <div className="text-xs font-bold text-rose-800">Void Unpaid Bill (Audited)</div>
                    <input
                      value={voidReason}
                      onChange={(e) => setVoidReason(e.target.value)}
                      placeholder="Reason for voiding this bill (min 3 characters)"
                      className="w-full px-3 py-2 rounded-lg border border-rose-300 bg-white text-xs"
                    />
                    <div className="flex justify-end gap-2">
                      <button onClick={() => setShowVoid(false)} className="px-3 py-1.5 rounded-lg text-xs text-slate-600">
                        Cancel
                      </button>
                      <button
                        disabled={busy || voidReason.trim().length < 3}
                        onClick={() =>
                          runAction(async () => {
                            await apiRequest(API_V1, `/billing/bills/${selectedBill.id}/void`, {
                              method: "POST",
                              token: accessToken,
                              body: { reason: voidReason.trim() },
                            });
                            setShowVoid(false);
                            setVoidReason("");
                          }, "Bill voided.")
                        }
                        className="px-4 py-1.5 rounded-lg bg-rose-600 text-white text-xs font-bold disabled:opacity-50"
                      >
                        Confirm Void
                      </button>
                    </div>
                  </div>
                )}

                {/* Existing Bill Splits */}
                {Array.isArray(selectedBill.splits) && selectedBill.splits.length > 0 && (
                  <div className="space-y-1.5 no-print">
                    <div className="text-xs font-bold text-slate-700">Bill Splits</div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      {selectedBill.splits.map((sp: any) => (
                        <div
                          key={sp.id}
                          className="p-2.5 rounded-xl bg-white border border-slate-200 flex items-center justify-between gap-2"
                        >
                          <div>
                            <div className="text-xs font-bold text-slate-900">{sp.label}</div>
                            <div className="text-xs font-mono text-slate-600">
                              {formatMinorCurrency(sp.amount_minor, currency)}
                            </div>
                          </div>
                          {sp.status === "PAID" ? (
                            <span className="px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 text-[10px] font-bold">
                              PAID
                            </span>
                          ) : (
                            <button
                              disabled={busy}
                              onClick={() =>
                                runAction(async () => {
                                  await apiRequest(API_V1, "/payments/offline", {
                                    method: "POST",
                                    token: accessToken,
                                    body: {
                                      bill_id: selectedBill.id,
                                      bill_split_id: sp.id,
                                      amount_minor: sp.amount_minor,
                                      method: payMethod,
                                    },
                                  });
                                }, `${sp.label} paid via ${payMethod}.`)
                              }
                              className="px-2.5 py-1 rounded-lg bg-emerald-600 text-white text-[11px] font-bold"
                            >
                              Pay ({payMethod})
                            </button>
                          )}
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {/* Record Payment Form with Quick Method Tiles */}
                {selectedBill.balance_minor > 0 && selectedBill.status !== "VOIDED" && (
                  <div className="space-y-2.5 pt-1 no-print">
                    <div className="grid grid-cols-4 gap-1.5">
                      {(["CASH", "UPI", "CARD", "ONLINE"] as const).map((m) => (
                        <button
                          key={m}
                          type="button"
                          onClick={() => setPayMethod(m)}
                          className={`py-2 rounded-xl text-xs font-extrabold border transition ${
                            payMethod === m
                              ? "bg-teal-700 text-white border-teal-700 shadow-xs"
                              : "bg-white text-slate-700 border-stone-300 hover:bg-stone-50"
                          }`}
                        >
                          {m}
                        </button>
                      ))}
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      <input
                        type="number"
                        min="0"
                        step="0.01"
                        value={payAmountRupees}
                        onChange={(e) => setPayAmountRupees(e.target.value)}
                        placeholder={`Full (${(selectedBill.balance_minor / 100).toFixed(2)})`}
                        className="px-3 py-2 rounded-xl border border-stone-300 bg-white text-xs font-mono"
                      />
                      <input
                        value={payReference}
                        onChange={(e) => setPayReference(e.target.value)}
                        placeholder="Ref / UTR (optional)"
                        className="px-3 py-2 rounded-xl border border-stone-300 bg-white text-xs"
                      />
                    </div>
                    <button
                      disabled={busy}
                      onClick={() => {
                        const amountMinor = payAmountRupees
                          ? Math.round(parseFloat(payAmountRupees) * 100)
                          : selectedBill.balance_minor;
                        runAction(async () => {
                          await apiRequest(API_V1, "/payments/offline", {
                            method: "POST",
                            token: accessToken,
                            body: {
                              bill_id: selectedBill.id,
                              amount_minor: amountMinor,
                              method: payMethod,
                              reference: payReference.trim() || undefined,
                            },
                          });
                          setPayAmountRupees("");
                          setPayReference("");
                        }, `Payment of ${formatMinorCurrency(amountMinor, currency)} recorded via ${payMethod}.`);
                      }}
                      className="w-full py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold shadow-xs"
                    >
                      Record Payment (
                      {payAmountRupees
                        ? formatMinorCurrency(Math.round(parseFloat(payAmountRupees || "0") * 100), currency)
                        : formatMinorCurrency(selectedBill.balance_minor, currency)}
                      ) via {payMethod}
                    </button>
                  </div>
                )}

                {/* Captured Payments & Refund Controls */}
                {Array.isArray(selectedBill.payments) && selectedBill.payments.length > 0 && (
                  <div className="space-y-1.5 pt-2 border-t border-slate-200 no-print">
                    <div className="text-xs font-bold text-slate-700">Recorded Payments</div>
                    {selectedBill.payments.map((p: any) => (
                      <div
                        key={p.id}
                        className="p-2.5 rounded-xl bg-white border border-slate-200 flex items-center justify-between gap-2 text-xs"
                      >
                        <div>
                          <span className="font-bold text-slate-900">{p.method}</span>{" "}
                          <span className="font-mono text-slate-700">{formatMinorCurrency(p.amount_minor, currency)}</span>
                          <span className="ml-2 text-[10px] font-bold uppercase px-2 py-0.5 rounded bg-slate-100 text-slate-600">
                            {p.status}
                          </span>
                        </div>
                        {canRefund && (p.status === "CAPTURED" || p.status === "PARTIALLY_REFUNDED") && (
                          <button
                            onClick={() => {
                              setRefundPayment(p);
                              setRefundAmountRupees((p.amount_minor / 100).toFixed(2));
                              setRefundReason("");
                            }}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-rose-200 text-rose-700 hover:bg-rose-50 text-[11px] font-semibold"
                          >
                            <RotateCcw className="w-3 h-3" /> Refund
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                )}

                {/* Refund Form */}
                {refundPayment && (
                  <div className="p-3.5 rounded-xl bg-rose-50 border border-rose-200 space-y-2 no-print">
                    <div className="text-xs font-bold text-rose-800">
                      Refund {refundPayment.method} Payment ({formatMinorCurrency(refundPayment.amount_minor, currency)})
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      <input
                        type="number"
                        min="0.01"
                        step="0.01"
                        value={refundAmountRupees}
                        onChange={(e) => setRefundAmountRupees(e.target.value)}
                        placeholder="Refund amount ₹"
                        className="px-3 py-1.5 rounded-lg border border-rose-300 bg-white text-xs font-mono"
                      />
                      <input
                        value={refundReason}
                        onChange={(e) => setRefundReason(e.target.value)}
                        placeholder="Reason (required)"
                        className="px-3 py-1.5 rounded-lg border border-rose-300 bg-white text-xs"
                      />
                    </div>
                    <div className="flex justify-end gap-2">
                      <button onClick={() => setRefundPayment(null)} className="px-3 py-1.5 text-xs text-slate-600">
                        Cancel
                      </button>
                      <button
                        disabled={busy || !refundAmountRupees || refundReason.trim().length < 3}
                        onClick={() =>
                          runAction(async () => {
                            await apiRequest(API_V1, `/payments/${refundPayment.id}/refund`, {
                              method: "POST",
                              token: accessToken,
                              body: {
                                amount_minor: Math.round(parseFloat(refundAmountRupees) * 100),
                                reason: refundReason.trim(),
                              },
                            });
                            setRefundPayment(null);
                          }, "Refund processed and logged.")
                        }
                        className="px-4 py-1.5 rounded-lg bg-rose-600 text-white text-xs font-bold disabled:opacity-50"
                      >
                        Process Refund
                      </button>
                    </div>
                  </div>
                )}

                {/* Printable Receipt + ESC/POS Preview */}
                {receipt && (
                  <div className="mt-3 space-y-3">
                    <div className="flex items-center justify-between no-print">
                      <span className="text-xs font-bold text-slate-700">Customer Tax Invoice &amp; ESC/POS Preview</span>
                      <button
                        onClick={() => window.print()}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-900 text-white text-xs font-semibold hover:bg-slate-800"
                      >
                        <Printer className="w-3.5 h-3.5" /> Print Receipt
                      </button>
                    </div>
                    <pre className="p-4 rounded-xl bg-slate-950 text-emerald-300 text-xs font-mono overflow-x-auto leading-relaxed">
                      {receipt.hardware_printer_payload?.text_preview}
                    </pre>
                  </div>
                )}
              </div>
            )}
          </section>
        </div>

        {/* Cash Drawer Shift History Table */}
        <section className="bg-white rounded-2xl border border-slate-200 p-5 shadow-xs space-y-3 no-print">
          <h2 className="font-bold text-slate-900">Recent Cash Drawer Shifts ({shifts.length})</h2>
          {shifts.length === 0 ? (
            <p className="text-sm text-slate-500 py-6 text-center">No cash register shifts recorded yet.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-200 text-slate-500 uppercase">
                    <th className="py-2 pr-4">Opened</th>
                    <th className="py-2 pr-4">Status</th>
                    <th className="py-2 pr-4">Opening</th>
                    <th className="py-2 pr-4">Expected</th>
                    <th className="py-2 pr-4">Actual</th>
                    <th className="py-2 pr-4">Discrepancy</th>
                    <th className="py-2">Notes</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {shifts.map((sh) => (
                    <tr key={sh.id} className="hover:bg-slate-50">
                      <td className="py-2.5 pr-4 text-slate-600">
                        {sh.opened_at ? new Date(sh.opened_at).toLocaleString() : "—"}
                      </td>
                      <td className="py-2.5 pr-4">
                        <span
                          className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                            sh.status === "OPEN" ? "bg-emerald-100 text-emerald-800" : "bg-slate-100 text-slate-700"
                          }`}
                        >
                          {sh.status}
                        </span>
                      </td>
                      <td className="py-2.5 pr-4 font-mono">{formatMinorCurrency(sh.opening_cash_minor, currency)}</td>
                      <td className="py-2.5 pr-4 font-mono font-semibold">{formatMinorCurrency(sh.expected_cash_minor, currency)}</td>
                      <td className="py-2.5 pr-4 font-mono">
                        {sh.actual_cash_minor != null ? formatMinorCurrency(sh.actual_cash_minor, currency) : "—"}
                      </td>
                      <td
                        className={`py-2.5 pr-4 font-mono font-bold ${
                          sh.discrepancy_minor == null
                            ? "text-slate-400"
                            : sh.discrepancy_minor === 0
                            ? "text-emerald-700"
                            : "text-rose-600"
                        }`}
                      >
                        {sh.discrepancy_minor != null
                          ? `${sh.discrepancy_minor > 0 ? "+" : ""}${formatMinorCurrency(sh.discrepancy_minor, currency)}`
                          : "—"}
                      </td>
                      <td className="py-2.5 text-slate-500">{sh.notes || "—"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      </main>
    </div>
  );
}
