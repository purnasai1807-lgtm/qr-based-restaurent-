"use client";

import React, { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { apiRequest } from "@dineos/api-client";
import { formatMinorCurrency } from "@dineos/ui";
import { CreditCard, Loader2, Printer, Receipt, Wallet } from "lucide-react";
import { API_V1, getWsBaseUrl } from "@/lib/config";
import { useAuth } from "@/lib/auth-context";
import { useRealtimeSocket } from "@/lib/use-websocket";
import { TopNav } from "@/components/TopNav";

export default function PosPage() {
  const { accessToken, loading, user } = useAuth();
  const router = useRouter();
  const [branches, setBranches] = useState<any[]>([]);
  const [branchId, setBranchId] = useState("");
  const [sessions, setSessions] = useState<any[]>([]);
  const [bills, setBills] = useState<any[]>([]);
  const [shifts, setShifts] = useState<any[]>([]);
  const [selectedBill, setSelectedBill] = useState<any>(null);
  const [receipt, setReceipt] = useState<any>(null);
  const [payMethod, setPayMethod] = useState("CASH");
  const [openingCash, setOpeningCash] = useState("2000");
  const [closingCash, setClosingCash] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  const currency = user?.restaurant?.currency || "INR";

  const loadAll = useCallback(async () => {
    if (!accessToken || !branchId) return;
    const [s, b, sh] = await Promise.all([
      apiRequest<any[]>(API_V1, `/sessions?branch_id=${branchId}&active_only=true`, { token: accessToken }),
      apiRequest<any[]>(API_V1, `/billing/bills?branch_id=${branchId}`, { token: accessToken }),
      apiRequest<any[]>(API_V1, `/billing/cash-shifts?branch_id=${branchId}`, { token: accessToken }),
    ]);
    setSessions(s);
    setBills(b);
    setShifts(sh);
    if (selectedBill) {
      const updated = b.find((x) => x.id === selectedBill.id);
      if (updated) setSelectedBill(updated);
    }
  }, [accessToken, branchId, selectedBill]);

  useEffect(() => {
    if (!loading && !accessToken) {
      router.push("/login");
      return;
    }
    if (accessToken) {
      apiRequest<any[]>(API_V1, "/branches", { token: accessToken }).then((b) => {
        setBranches(b);
        if (b.length && !branchId) setBranchId(b[0].id);
      });
    }
  }, [loading, accessToken, router, branchId]);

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

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center text-slate-500">
        <Loader2 className="w-6 h-6 animate-spin mr-2" /> Loading POS...
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-slate-50">
      <TopNav />
      <main className="max-w-7xl mx-auto px-4 sm:px-6 py-6 space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="text-2xl font-bold text-slate-900">POS, Billing &amp; Cash Reconciliation</h1>
            <p className="text-sm text-slate-600">
              Generate session bills, record Cash/UPI/Card payments, close dining sessions to cleaning, and reconcile shifts.
            </p>
          </div>
          <select
            value={branchId}
            onChange={(e) => setBranchId(e.target.value)}
            className="px-3.5 py-2 rounded-xl border border-slate-300 bg-white text-sm font-medium"
          >
            {branches.map((b) => (
              <option key={b.id} value={b.id}>
                {b.name}
              </option>
            ))}
          </select>
        </div>

        {msg && <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-sm">{msg}</div>}
        {err && <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-sm">{err}</div>}

        {/* Cash Drawer Shift Bar */}
        <section className="bg-white rounded-2xl border border-slate-200 p-4 shadow-sm flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <Wallet className="w-5 h-5 text-teal-700" />
            <div>
              <div className="text-sm font-bold text-slate-900">
                {openShift ? "Cash Drawer Shift Open" : "No Open Cash Drawer Shift"}
              </div>
              <div className="text-xs text-slate-500">
                {openShift
                  ? `Opening: ${formatMinorCurrency(openShift.opening_cash_minor, currency)} · Expected Cash: ${formatMinorCurrency(openShift.expected_cash_minor, currency)}`
                  : "Open a shift to automatically track cash collections and end-of-shift reconciliation."}
              </div>
            </div>
          </div>
          {!openShift ? (
            <div className="flex items-center gap-2">
              <input
                type="number"
                value={openingCash}
                onChange={(e) => setOpeningCash(e.target.value)}
                placeholder="Opening ₹"
                className="w-28 px-3 py-1.5 rounded-lg border border-slate-300 text-sm"
              />
              <button
                disabled={busy}
                onClick={() =>
                  runAction(async () => {
                    await apiRequest(API_V1, "/billing/cash-shifts/open", {
                      method: "POST",
                      token: accessToken,
                      body: { branch_id: branchId, opening_cash_minor: Math.round(parseFloat(openingCash || "0") * 100) },
                    });
                  }, "Cash shift opened.")
                }
                className="px-4 py-2 rounded-xl bg-teal-700 text-white text-xs font-semibold"
              >
                Open Shift
              </button>
            </div>
          ) : (
            <div className="flex items-center gap-2">
              <input
                type="number"
                value={closingCash}
                onChange={(e) => setClosingCash(e.target.value)}
                placeholder="Actual cash ₹"
                className="w-32 px-3 py-1.5 rounded-lg border border-slate-300 text-sm"
              />
              <button
                disabled={busy || !closingCash}
                onClick={() =>
                  runAction(async () => {
                    await apiRequest(API_V1, `/billing/cash-shifts/${openShift.id}/close`, {
                      method: "POST",
                      token: accessToken,
                      body: { actual_cash_minor: Math.round(parseFloat(closingCash) * 100) },
                    });
                    setClosingCash("");
                  }, "Cash shift closed & reconciled.")
                }
                className="px-4 py-2 rounded-xl bg-slate-900 text-white text-xs font-semibold"
              >
                Close &amp; Reconcile
              </button>
            </div>
          )}
        </section>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          {/* Active Sessions */}
          <section className="bg-white rounded-2xl border border-slate-200 p-5 shadow-sm space-y-3">
            <h2 className="font-bold text-slate-900 flex items-center gap-2">
              <Receipt className="w-4 h-4 text-teal-700" /> Active Dining Sessions ({sessions.length})
            </h2>
            {sessions.length === 0 ? (
              <p className="text-sm text-slate-500 py-8 text-center">No active dining sessions right now.</p>
            ) : (
              sessions.map((s) => (
                <div key={s.id} className="p-4 rounded-xl border border-slate-200 flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <div className="font-bold text-slate-900">
                      {s.table_code} ({s.table_name}) · {s.guest_count} guests
                    </div>
                    <div className="text-xs text-slate-500">
                      PIN: <span className="font-mono font-semibold">{s.join_pin}</span> · Status: {s.status} · {s.duration_minutes} min
                    </div>
                    {s.bill && (
                      <div className="text-xs font-semibold text-teal-800 mt-1">
                        {s.bill.invoice_number}: {formatMinorCurrency(s.bill.total_minor, currency)} ({s.bill.status})
                      </div>
                    )}
                  </div>
                  <div className="flex gap-2">
                    <button
                      disabled={busy}
                      onClick={() =>
                        runAction(async () => {
                          const b = await apiRequest<any>(API_V1, `/billing/sessions/${s.id}/generate`, {
                            method: "POST",
                            token: accessToken,
                          });
                          setSelectedBill(b);
                        }, "Session bill generated.")
                      }
                      className="px-3 py-2 rounded-xl bg-teal-700 text-white text-xs font-semibold"
                    >
                      {s.bill ? "Refresh Bill" : "Generate Bill"}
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
                          }, "Session closed. Table moved to CLEANING for waiter verification.")
                        }
                        className="px-3 py-2 rounded-xl bg-slate-900 text-white text-xs font-semibold"
                      >
                        Close Session → Clean
                      </button>
                    )}
                  </div>
                </div>
              ))
            )}
          </section>

          {/* Bill Settlement & Receipt */}
          <section className="bg-white rounded-2xl border border-slate-200 p-5 shadow-sm space-y-4">
            <h2 className="font-bold text-slate-900 flex items-center gap-2">
              <CreditCard className="w-4 h-4 text-teal-700" /> Bills &amp; Settlement ({bills.length})
            </h2>
            <div className="space-y-2 max-h-60 overflow-y-auto pr-1">
              {bills.map((b) => (
                <button
                  key={b.id}
                  onClick={() => {
                    setSelectedBill(b);
                    setReceipt(null);
                  }}
                  className={`w-full text-left p-3 rounded-xl border flex items-center justify-between transition ${
                    selectedBill?.id === b.id ? "border-teal-600 bg-teal-50" : "border-slate-200 hover:bg-slate-50"
                  }`}
                >
                  <div>
                    <div className="font-bold text-sm text-slate-900">{b.invoice_number}</div>
                    <div className="text-xs text-slate-500">
                      Total {formatMinorCurrency(b.total_minor, currency)} · Paid {formatMinorCurrency(b.paid_minor, currency)}
                    </div>
                  </div>
                  <span
                    className={`px-2.5 py-1 rounded-full text-xs font-bold ${
                      b.status === "PAID" ? "bg-emerald-100 text-emerald-800" : "bg-amber-100 text-amber-800"
                    }`}
                  >
                    {b.status}
                  </span>
                </button>
              ))}
            </div>

            {selectedBill && (
              <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-3">
                <div className="flex items-center justify-between">
                  <div className="font-bold text-slate-900">{selectedBill.invoice_number}</div>
                  <button
                    onClick={async () => {
                      const r = await apiRequest<any>(API_V1, `/billing/bills/${selectedBill.id}/receipt`, { token: accessToken });
                      setReceipt(r);
                    }}
                    className="inline-flex items-center gap-1 text-xs font-semibold text-teal-700 hover:underline"
                  >
                    <Printer className="w-3.5 h-3.5" /> Receipt / ESC-POS
                  </button>
                </div>
                <div className="text-xs space-y-1 text-slate-600">
                  <div className="flex justify-between"><span>Subtotal</span><span>{formatMinorCurrency(selectedBill.subtotal_minor, currency)}</span></div>
                  <div className="flex justify-between"><span>Tax (GST)</span><span>{formatMinorCurrency(selectedBill.tax_minor, currency)}</span></div>
                  <div className="flex justify-between font-bold text-sm text-slate-900">
                    <span>Balance Due</span>
                    <span>{formatMinorCurrency(selectedBill.balance_minor, currency)}</span>
                  </div>
                </div>

                {selectedBill.balance_minor > 0 && (
                  <div className="flex items-center gap-2 pt-2">
                    <select
                      value={payMethod}
                      onChange={(e) => setPayMethod(e.target.value)}
                      className="px-3 py-2 rounded-xl border border-slate-300 bg-white text-xs font-semibold"
                    >
                      <option value="ONLINE">Online</option>
                      <option value="CASH">Cash</option>
                      <option value="UPI">UPI</option>
                      <option value="CARD">Card</option>
                    </select>
                    <button
                      disabled={busy}
                      onClick={() =>
                        runAction(async () => {
                          await apiRequest(API_V1, "/payments/offline", {
                            method: "POST",
                            token: accessToken,
                            body: {
                              bill_id: selectedBill.id,
                              amount_minor: selectedBill.balance_minor,
                              method: payMethod,
                            },
                          });
                        }, `Payment of ${formatMinorCurrency(selectedBill.balance_minor, currency)} recorded via ${payMethod}.`)
                      }
                      className="flex-1 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold"
                    >
                      Record Full Payment ({formatMinorCurrency(selectedBill.balance_minor, currency)})
                    </button>
                  </div>
                )}

                {receipt && (
                  <div className="mt-3">
                    <div className="text-[11px] text-slate-500 mb-1">
                      Thermal Printer ESC/POS Preview (Physical hardware test required before commercial rollout)
                    </div>
                    <pre className="p-3 rounded-xl bg-slate-900 text-emerald-300 text-[11px] font-mono overflow-x-auto">
                      {receipt.hardware_printer_payload?.text_preview}
                    </pre>
                  </div>
                )}
              </div>
            )}
          </section>
        </div>
      </main>
    </div>
  );
}
