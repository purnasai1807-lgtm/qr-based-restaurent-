"use client";

import React, { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { apiRequest } from "@dineos/api-client";
import { formatMinorCurrency, TABLE_STATUS_META } from "@dineos/ui";
import { BellRing, Check, CheckCircle2, CreditCard, Loader2, Sparkles, Utensils } from "lucide-react";
import { API_V1, getWsBaseUrl } from "@/lib/config";
import { useAuth } from "@/lib/auth-context";
import { useRealtimeSocket } from "@/lib/use-websocket";
import { TopNav } from "@/components/TopNav";

const WAITER_PAYMENT_METHODS = [
  { id: "ONLINE", label: "Online" },
  { id: "CASH", label: "Cash" },
  { id: "UPI", label: "UPI" },
  { id: "CARD", label: "Card" },
] as const;

export default function WaiterPage() {
  const { accessToken, loading, user } = useAuth();
  const router = useRouter();
  const [branches, setBranches] = useState<any[]>([]);
  const [branchId, setBranchId] = useState("");
  const [data, setData] = useState<any>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  const currency = user?.restaurant?.currency || "INR";

  const loadDashboard = useCallback(async () => {
    if (!accessToken || !branchId) return;
    const res = await apiRequest<any>(API_V1, `/waiter/dashboard?branch_id=${branchId}`, { token: accessToken });
    setData(res);
  }, [accessToken, branchId]);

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
    loadDashboard();
  }, [loadDashboard]);

  const wsUrl =
    accessToken && branchId ? `${getWsBaseUrl()}/ws/branch/${branchId}?token=${accessToken}&channel=waiter` : null;
  const { connected } = useRealtimeSocket(wsUrl, () => loadDashboard());

  useEffect(() => {
    if (!branchId || connected) return;
    const id = setInterval(() => loadDashboard(), 5000);
    return () => clearInterval(id);
  }, [branchId, connected, loadDashboard]);

  const run = async (id: string, path: string, body?: unknown, successMsg?: string) => {
    if (!accessToken) return;
    setBusyId(id);
    setErr(null);
    setMsg(null);
    try {
      await apiRequest(API_V1, path, { method: "POST", token: accessToken, body });
      await loadDashboard();
      if (successMsg) setMsg(successMsg);
    } catch (e: any) {
      setErr(e?.detail || e?.message || "Action failed.");
    } finally {
      setBusyId(null);
    }
  };

  if (loading || !data) {
    return (
      <div className="min-h-screen bg-slate-50">
        <TopNav />
        <div className="py-24 flex items-center justify-center text-slate-500">
          <Loader2 className="w-6 h-6 animate-spin mr-2" /> Loading waiter console...
        </div>
      </div>
    );
  }

  const orderedSessions = (data.active_sessions || []).filter((s: any) => s.order_count > 0);

  return (
    <div className="min-h-screen bg-slate-50">
      <TopNav />
      <main className="max-w-7xl mx-auto px-4 sm:px-6 py-6 space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="text-2xl font-bold text-slate-900">Waiter &amp; Floor Operations</h1>
            <p className="text-xs text-slate-500 mt-0.5">
              {connected ? "🟢 Live updates active" : "Refreshing floor"} · Deliver ready dishes, collect payment (Online / Cash / UPI / Card), and confirm table cleaning.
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

        {/* Waiter Payment Collection — shown ONLY after ordering */}
        <section className="bg-white rounded-2xl border border-slate-200 p-5 shadow-sm space-y-3">
          <h2 className="font-bold text-slate-900 flex items-center gap-2">
            <CreditCard className="w-4 h-4 text-teal-700" /> Table Payments After Ordering ({orderedSessions.length})
          </h2>
          {orderedSessions.length === 0 ? (
            <p className="text-sm text-slate-500 py-4">
              Payment buttons appear here automatically once a table places an order.
            </p>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {orderedSessions.map((s: any) => {
                const paid = s.bill?.status === "PAID";
                const displayAmount = s.bill ? s.bill.total_minor : s.orders_total_minor;
                return (
                  <div key={s.id} className="p-4 rounded-xl border border-slate-200 bg-slate-50/70 space-y-3">
                    <div className="flex items-center justify-between gap-2">
                      <div>
                        <div className="font-bold text-slate-900">
                          {s.table_code} ({s.table_name}) · {s.order_count} order(s)
                        </div>
                        <div className="text-xs text-slate-600">
                          {s.guest_name || "Walk-in Guest"} · Total:{" "}
                          <strong>{formatMinorCurrency(displayAmount, currency)}</strong>
                        </div>
                      </div>
                      <span
                        className={`px-2.5 py-1 rounded-full text-xs font-bold ${
                          paid ? "bg-emerald-100 text-emerald-800" : "bg-amber-100 text-amber-800"
                        }`}
                      >
                        {paid ? "PAID (Receipt Live)" : s.status}
                      </span>
                    </div>

                    {!paid ? (
                      <div className="grid grid-cols-4 gap-2">
                        {WAITER_PAYMENT_METHODS.map((pm) => (
                          <button
                            key={pm.id}
                            disabled={busyId === `${s.id}:${pm.id}`}
                            onClick={() =>
                              run(
                                `${s.id}:${pm.id}`,
                                `/waiter/sessions/${s.id}/collect-payment`,
                                { method: pm.id },
                                `${s.table_code} marked PAID via ${pm.label}. Receipt is now visible to the customer.`
                              )
                            }
                            className="py-2 rounded-xl bg-teal-700 hover:bg-teal-800 disabled:opacity-60 text-white text-xs font-bold transition"
                          >
                            {pm.label}
                          </button>
                        ))}
                      </div>
                    ) : (
                      <button
                        disabled={busyId === `close:${s.id}`}
                        onClick={() =>
                          run(
                            `close:${s.id}`,
                            `/sessions/${s.id}/close`,
                            {},
                            `Session closed. ${s.table_code} moved to Cleaning Queue.`
                          )
                        }
                        className="w-full py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold"
                      >
                        Close Session → Move Table to Cleaning
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </section>

        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          {/* Ready Orders */}
          <section className="bg-white rounded-2xl border border-slate-200 p-5 shadow-sm space-y-3">
            <h2 className="font-bold text-slate-900 flex items-center gap-2">
              <Utensils className="w-4 h-4 text-purple-600" /> Ready to Serve ({data.ready_orders.length})
            </h2>
            {data.ready_orders.length === 0 ? (
              <p className="text-sm text-slate-500 py-6 text-center">No orders waiting for pickup.</p>
            ) : (
              data.ready_orders.map((ord: any) => (
                <div key={ord.id} className="p-3.5 rounded-xl bg-purple-50 border border-purple-200 flex items-center justify-between">
                  <div>
                    <div className="font-bold text-slate-900">{ord.table_code}</div>
                    <div className="text-xs text-slate-600">Order {ord.order_number}</div>
                  </div>
                  <button
                    disabled={busyId === ord.id}
                    onClick={() => run(ord.id, `/waiter/orders/${ord.id}/serve`, undefined, `Order ${ord.order_number} served.`)}
                    className="px-3.5 py-2 rounded-xl bg-purple-700 hover:bg-purple-800 text-white text-xs font-bold"
                  >
                    Mark Served
                  </button>
                </div>
              ))
            )}
          </section>

          {/* Guest Service Requests */}
          <section className="bg-white rounded-2xl border border-slate-200 p-5 shadow-sm space-y-3">
            <h2 className="font-bold text-slate-900 flex items-center gap-2">
              <BellRing className="w-4 h-4 text-rose-600" /> Guest Requests ({data.service_requests.length})
            </h2>
            {data.service_requests.length === 0 ? (
              <p className="text-sm text-slate-500 py-6 text-center">No open guest requests.</p>
            ) : (
              data.service_requests.map((sr: any) => (
                <div key={sr.id} className="p-3.5 rounded-xl bg-rose-50 border border-rose-200 space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="font-bold text-slate-900">{sr.table_code}</span>
                    <span className="text-xs font-semibold text-rose-700">{sr.request_type.replaceAll("_", " ")}</span>
                  </div>
                  {sr.note && <p className="text-xs text-slate-600">{sr.note}</p>}
                  <div className="flex gap-2">
                    {sr.status === "OPEN" && (
                      <button
                        disabled={busyId === sr.id}
                        onClick={() => run(sr.id, `/waiter/service-requests/${sr.id}/acknowledge`)}
                        className="flex-1 py-1.5 rounded-lg bg-white border border-rose-300 text-rose-800 text-xs font-semibold"
                      >
                        Acknowledge
                      </button>
                    )}
                    <button
                      disabled={busyId === sr.id}
                      onClick={() => run(sr.id, `/waiter/service-requests/${sr.id}/resolve`)}
                      className="flex-1 py-1.5 rounded-lg bg-emerald-600 text-white text-xs font-semibold inline-flex items-center justify-center gap-1"
                    >
                      <Check className="w-3.5 h-3.5" /> Resolve
                    </button>
                  </div>
                </div>
              ))
            )}
          </section>

          {/* Tables Needing Cleaning */}
          <section className="bg-white rounded-2xl border border-slate-200 p-5 shadow-sm space-y-3">
            <h2 className="font-bold text-slate-900 flex items-center gap-2">
              <Sparkles className="w-4 h-4 text-teal-600" /> Cleaning Queue ({data.cleaning_tables.length})
            </h2>
            {data.cleaning_tables.length === 0 ? (
              <p className="text-sm text-slate-500 py-6 text-center">All tables are clean.</p>
            ) : (
              data.cleaning_tables.map((tbl: any) => (
                <div key={tbl.id} className="p-3.5 rounded-xl bg-slate-100 border border-slate-300 flex items-center justify-between">
                  <div>
                    <div className="font-bold text-slate-900">{tbl.code}</div>
                    <div className="text-xs text-slate-600">{tbl.name}</div>
                  </div>
                  <button
                    disabled={busyId === tbl.id}
                    onClick={() =>
                      run(tbl.id, `/waiter/tables/${tbl.id}/confirm-cleaned`, undefined, `${tbl.code} is now AVAILABLE.`)
                    }
                    className="px-3.5 py-2 rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-xs font-bold inline-flex items-center gap-1"
                  >
                    <CheckCircle2 className="w-3.5 h-3.5" /> Confirm Cleaned
                  </button>
                </div>
              ))
            )}
          </section>
        </div>

        {/* All Floor Tables */}
        <section className="bg-white rounded-2xl border border-slate-200 p-5 shadow-sm">
          <h2 className="font-bold text-slate-900 mb-4">Floor Tables Overview ({data.tables.length})</h2>
          <div className="grid grid-cols-2 sm:grid-cols-4 md:grid-cols-6 gap-3">
            {data.tables.map((t: any) => {
              const meta = TABLE_STATUS_META[t.status] || TABLE_STATUS_META.AVAILABLE;
              return (
                <div key={t.id} className={`p-3 rounded-xl border ${meta.bg}`}>
                  <div className="flex items-center justify-between">
                    <span className="font-bold text-slate-900 text-sm">{t.code}</span>
                    <span className={`w-2.5 h-2.5 rounded-full ${meta.dot}`} />
                  </div>
                  <div className="text-xs text-slate-500 mt-0.5">{t.capacity} seats</div>
                  <div className={`text-[11px] font-semibold mt-2 ${meta.text}`}>{meta.label}</div>
                </div>
              );
            })}
          </div>
        </section>
      </main>
    </div>
  );
}
