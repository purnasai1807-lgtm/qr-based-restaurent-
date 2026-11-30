"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { apiRequest } from "@dineos/api-client";
import { formatMinorCurrency, TABLE_STATUS_META } from "@dineos/ui";
import {
  Banknote,
  BellRing,
  Check,
  CheckCircle2,
  CreditCard,
  Globe,
  Loader2,
  RefreshCw,
  Smartphone,
  Sparkles,
  UserPlus,
  Users,
  Utensils,
  X,
} from "lucide-react";
import { API_V1, getWsBaseUrl } from "@/lib/config";
import { useAuth } from "@/lib/auth-context";
import { useRealtimeSocket } from "@/lib/use-websocket";
import { TopNav } from "@/components/TopNav";
import { PageSkeleton } from "@/components/Skeletons";

const WAITER_PAYMENT_METHODS = [
  { id: "ONLINE", label: "Online", icon: Globe },
  { id: "CASH", label: "Cash", icon: Banknote },
  { id: "UPI", label: "UPI", icon: Smartphone },
  { id: "CARD", label: "Card", icon: CreditCard },
] as const;

export default function WaiterPage() {
  const { accessToken, loading, user } = useAuth();
  const router = useRouter();
  const [branches, setBranches] = useState<any[]>([]);
  const [branchesLoaded, setBranchesLoaded] = useState(false);
  const [branchId, setBranchId] = useState("");
  const [data, setData] = useState<any>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [tableFilter, setTableFilter] = useState<string>("ALL");

  // Seat walk-in modal
  const [seatTable, setSeatTable] = useState<any>(null);
  const [walkinName, setWalkinName] = useState("");
  const [walkinCount, setWalkinCount] = useState(2);

  const currency = user?.restaurant?.currency || "INR";

  const loadDashboard = useCallback(async () => {
    if (!accessToken || !branchId) return;
    try {
      const res = await apiRequest<any>(API_V1, `/waiter/dashboard?branch_id=${branchId}`, { token: accessToken });
      setData(res);
      setErr(null);
    } catch (e: any) {
      setErr(e?.detail || e?.message || "Failed to load floor dashboard.");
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
      const res = await apiRequest<any>(API_V1, path, { method: "POST", token: accessToken, body });
      await loadDashboard();
      if (successMsg) setMsg(successMsg);
      return res;
    } catch (e: any) {
      setErr(e?.detail || e?.message || "Action failed.");
      return null;
    } finally {
      setBusyId(null);
    }
  };

  const handleSeatWalkin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!seatTable) return;
    const res = await run(
      `seat:${seatTable.id}`,
      `/waiter/tables/${seatTable.id}/seat-walkin`,
      { guest_name: walkinName.trim() || undefined, guest_count: walkinCount }
    );
    if (res) {
      setMsg(
        `${seatTable.code} seated for ${walkinCount} guest(s). Share 6-digit Table PIN ${res.join_pin} if guests scan the table QR.`
      );
      setSeatTable(null);
      setWalkinName("");
      setWalkinCount(2);
    }
  };

  const orderedSessions = useMemo(
    () => (data?.active_sessions || []).filter((s: any) => s.order_count > 0),
    [data]
  );

  const filteredTables = useMemo(() => {
    const all = data?.tables || [];
    if (tableFilter === "ALL") return all;
    if (tableFilter === "ACTIVE") {
      return all.filter((t: any) =>
        ["OCCUPIED", "ORDERING", "FOOD_PREPARATION", "AWAITING_SERVICE", "SERVED", "BILL_REQUESTED", "PAYMENT_PENDING", "RESERVED_CHECKED_IN"].includes(
          t.status
        )
      );
    }
    return all.filter((t: any) => t.status === tableFilter);
  }, [data, tableFilter]);

  if (loading || (!branchesLoaded && !err) || (branches.length > 0 && !data && !err)) {
    return (
      <div className="min-h-screen bg-[#faf9f6]">
        <TopNav />
        <PageSkeleton cards={4} />
      </div>
    );
  }

  if (branchesLoaded && branches.length === 0) {
    return (
      <div className="min-h-screen bg-slate-50">
        <TopNav />
        <main className="max-w-md mx-auto px-4 py-16">
          <div className="bg-white rounded-3xl border border-slate-200 p-8 text-center shadow-xs space-y-4">
            <h1 className="text-xl font-extrabold text-slate-900">No Branch Configured Yet</h1>
            <p className="text-sm text-slate-600">
              Create your first branch, floors, and tables in the Setup Wizard to start live floor operations.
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

  if (!data) {
    return (
      <div className="min-h-screen bg-slate-50">
        <TopNav />
        <main className="max-w-md mx-auto px-4 py-16">
          <div className="bg-white rounded-3xl border border-slate-200 p-8 text-center shadow-xs space-y-4">
            <h1 className="text-xl font-extrabold text-slate-900">Unable to Load Floor Console</h1>
            <p className="text-sm text-rose-700 bg-rose-50 border border-rose-200 rounded-xl p-3">{err}</p>
            <button
              onClick={() => loadDashboard()}
              className="w-full py-2.5 rounded-xl bg-teal-700 text-white text-sm font-bold"
            >
              Retry
            </button>
          </div>
        </main>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#faf9f6]">
      <TopNav />
      <main className="max-w-7xl mx-auto px-4 sm:px-6 py-6 space-y-6">
        {/* Header */}
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="text-2xl font-extrabold text-slate-900 tracking-tight">Waiter &amp; Floor Operations</h1>
            <p className="text-xs text-slate-500 mt-1 flex items-center gap-2">
              <span className={`w-2 h-2 rounded-full ${connected ? "bg-emerald-500 animate-pulse" : "bg-amber-400"}`} />
              {connected ? "Live updates active" : "Refreshing every 5s"} · Serve dishes, collect Online / Cash / UPI / Card payments after ordering, and confirm table cleaning.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <select
              value={branchId}
              onChange={(e) => setBranchId(e.target.value)}
              className="px-3.5 py-2 rounded-xl border border-slate-300 bg-white text-sm font-semibold text-slate-800 shadow-xs"
            >
              {branches.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name}
                </option>
              ))}
            </select>
            <button
              onClick={loadDashboard}
              className="p-2.5 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-slate-600"
              aria-label="Refresh floor"
            >
              <RefreshCw className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Live Floor Summary Pills */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-xs">
            <div className="text-xs font-medium text-slate-500">Active Sessions</div>
            <div className="text-2xl font-extrabold text-slate-900 mt-0.5 font-mono">
              {(data.active_sessions || []).length}
            </div>
          </div>
          <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-xs">
            <div className="text-xs font-medium text-slate-500">Ready on Pass</div>
            <div className={`text-2xl font-extrabold mt-0.5 font-mono ${data.ready_orders.length ? "text-purple-700" : "text-slate-900"}`}>
              {data.ready_orders.length}
            </div>
          </div>
          <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-xs">
            <div className="text-xs font-medium text-slate-500">Open Guest Calls</div>
            <div className={`text-2xl font-extrabold mt-0.5 font-mono ${data.service_requests.length ? "text-rose-600" : "text-slate-900"}`}>
              {data.service_requests.length}
            </div>
          </div>
          <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-xs">
            <div className="text-xs font-medium text-slate-500">Cleaning Queue</div>
            <div className={`text-2xl font-extrabold mt-0.5 font-mono ${data.cleaning_tables.length ? "text-amber-600" : "text-slate-900"}`}>
              {data.cleaning_tables.length}
            </div>
          </div>
        </div>

        {msg && (
          <div className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-sm font-medium flex items-center justify-between gap-2">
            <span>{msg}</span>
            <button onClick={() => setMsg(null)} className="text-emerald-600 hover:text-emerald-800">
              <X className="w-4 h-4" />
            </button>
          </div>
        )}
        {err && (
          <div className="p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-sm font-medium flex items-center justify-between gap-2">
            <span>{err}</span>
            <button onClick={() => setErr(null)} className="text-rose-500 hover:text-rose-700">
              <X className="w-4 h-4" />
            </button>
          </div>
        )}

        {/* Waiter Payment Collection — strictly shown ONLY after ordering */}
        <section className="bg-white rounded-2xl border border-slate-200 p-5 shadow-xs space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="font-bold text-slate-900 flex items-center gap-2">
              <CreditCard className="w-4 h-4 text-teal-700" /> Table Payments After Ordering ({orderedSessions.length})
            </h2>
            <span className="text-xs text-slate-500">
              Receipt unlocks on the customer&apos;s phone immediately once payment is recorded here.
            </span>
          </div>
          {orderedSessions.length === 0 ? (
            <div className="rounded-xl bg-slate-50 border border-dashed border-slate-200 py-8 text-center text-sm text-slate-500">
              Payment buttons (Online / Cash / UPI / Card) appear here automatically once a seated table places an order.
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {orderedSessions.map((s: any) => {
                const paid = s.bill?.status === "PAID";
                const displayAmount = s.bill ? s.bill.total_minor : s.orders_total_minor;
                return (
                  <div
                    key={s.id}
                    className={`p-4 rounded-2xl border space-y-3 transition ${
                      paid
                        ? "border-emerald-200 bg-emerald-50/40"
                        : s.status === "BILL_REQUESTED"
                        ? "border-amber-300 bg-amber-50/50"
                        : "border-slate-200 bg-slate-50/60"
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="font-extrabold text-slate-900 text-base flex items-center gap-2">
                          <span>{s.table_code}</span>
                          <span className="text-xs font-medium text-slate-500">({s.table_name})</span>
                          <span className="text-xs font-semibold text-teal-700 bg-teal-50 px-2 py-0.5 rounded-full">
                            {s.order_count} order{s.order_count === 1 ? "" : "s"}
                          </span>
                        </div>
                        <div className="text-xs text-slate-600 mt-1 flex flex-wrap items-center gap-x-3 gap-y-1">
                          <span>{s.guest_name || "Walk-in Guest"} ({s.guest_count} guests)</span>
                          {s.join_pin && (
                            <span>
                              PIN: <strong className="font-mono text-slate-800">{s.join_pin}</strong>
                            </span>
                          )}
                        </div>
                      </div>
                      <div className="text-right">
                        <div className="text-lg font-black font-mono text-slate-900">
                          {formatMinorCurrency(displayAmount, currency)}
                        </div>
                        <span
                          className={`inline-block mt-0.5 px-2.5 py-0.5 rounded-full text-[11px] font-bold ${
                            paid
                              ? "bg-emerald-100 text-emerald-800"
                              : s.status === "BILL_REQUESTED"
                              ? "bg-amber-200 text-amber-900"
                              : "bg-slate-200 text-slate-700"
                          }`}
                        >
                          {paid ? "PAID · Receipt Live" : s.status.replaceAll("_", " ")}
                        </span>
                      </div>
                    </div>

                    {!paid ? (
                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-1">
                        {WAITER_PAYMENT_METHODS.map((pm) => {
                          const Icon = pm.icon;
                          return (
                            <button
                              key={pm.id}
                              disabled={busyId === `${s.id}:${pm.id}`}
                              onClick={() =>
                                run(
                                  `${s.id}:${pm.id}`,
                                  `/waiter/sessions/${s.id}/collect-payment`,
                                  { method: pm.id },
                                  `${s.table_code} marked PAID via ${pm.label}. Receipt is now live on the customer's phone.`
                                )
                              }
                              className="py-2.5 px-2 rounded-xl bg-teal-700 hover:bg-teal-800 disabled:opacity-60 text-white text-xs font-extrabold transition shadow-xs inline-flex items-center justify-center gap-1.5"
                            >
                              <Icon className="w-3.5 h-3.5" />
                              {busyId === `${s.id}:${pm.id}` ? "..." : pm.label}
                            </button>
                          );
                        })}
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
                        className="w-full py-2.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold transition"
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

        {/* Three Live Action Columns */}
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          {/* Ready Orders with Itemized Dishes */}
          <section className="bg-white rounded-2xl border border-slate-200 p-5 shadow-xs space-y-3">
            <h2 className="font-bold text-slate-900 flex items-center gap-2">
              <Utensils className="w-4 h-4 text-purple-600" /> Ready to Serve ({data.ready_orders.length})
            </h2>
            {data.ready_orders.length === 0 ? (
              <p className="text-sm text-slate-500 py-8 text-center">No dishes waiting at the kitchen pass.</p>
            ) : (
              data.ready_orders.map((ord: any) => (
                <div key={ord.id} className="p-4 rounded-xl bg-purple-50/80 border border-purple-200 space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <div>
                      <div className="font-extrabold text-slate-900 text-base">{ord.table_code}</div>
                      <div className="text-[11px] text-slate-600 font-mono">{ord.order_number}</div>
                    </div>
                    <button
                      disabled={busyId === ord.id}
                      onClick={() =>
                        run(ord.id, `/waiter/orders/${ord.id}/serve`, undefined, `Order ${ord.order_number} delivered to ${ord.table_code}.`)
                      }
                      className="px-3.5 py-2 rounded-xl bg-purple-700 hover:bg-purple-800 text-white text-xs font-bold shadow-xs"
                    >
                      Mark Served
                    </button>
                  </div>
                  {Array.isArray(ord.items) && ord.items.length > 0 && (
                    <ul className="pt-2 border-t border-purple-200/70 space-y-1">
                      {ord.items.map((it: any) => (
                        <li key={it.id} className="text-xs text-slate-800 flex items-center gap-1.5">
                          <span className="font-mono font-bold text-purple-800">{it.quantity}×</span>
                          <span className="font-medium">{it.item_name}</span>
                          {it.variant_name && <span className="text-slate-500">({it.variant_name})</span>}
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              ))
            )}
          </section>

          {/* Guest Service Requests */}
          <section className="bg-white rounded-2xl border border-slate-200 p-5 shadow-xs space-y-3">
            <h2 className="font-bold text-slate-900 flex items-center gap-2">
              <BellRing className="w-4 h-4 text-rose-600" /> Guest Requests ({data.service_requests.length})
            </h2>
            {data.service_requests.length === 0 ? (
              <p className="text-sm text-slate-500 py-8 text-center">No open guest requests.</p>
            ) : (
              data.service_requests.map((sr: any) => (
                <div key={sr.id} className="p-4 rounded-xl bg-rose-50/80 border border-rose-200 space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-extrabold text-slate-900">{sr.table_code}</span>
                    <span className="px-2 py-0.5 rounded-full bg-rose-100 text-rose-800 text-[11px] font-bold">
                      {sr.request_type.replaceAll("_", " ")}
                    </span>
                  </div>
                  {sr.note && <p className="text-xs text-slate-700 bg-white/80 rounded-lg p-2">{sr.note}</p>}
                  <div className="flex gap-2">
                    {sr.status === "OPEN" && (
                      <button
                        disabled={busyId === sr.id}
                        onClick={() => run(sr.id, `/waiter/service-requests/${sr.id}/acknowledge`)}
                        className="flex-1 py-2 rounded-xl bg-white border border-rose-300 text-rose-800 text-xs font-bold hover:bg-rose-50"
                      >
                        Acknowledge
                      </button>
                    )}
                    <button
                      disabled={busyId === sr.id}
                      onClick={() => run(sr.id, `/waiter/service-requests/${sr.id}/resolve`, undefined, `Request for ${sr.table_code} resolved.`)}
                      className="flex-1 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold inline-flex items-center justify-center gap-1"
                    >
                      <Check className="w-3.5 h-3.5" /> Resolve
                    </button>
                  </div>
                </div>
              ))
            )}
          </section>

          {/* Tables Needing Cleaning */}
          <section className="bg-white rounded-2xl border border-slate-200 p-5 shadow-xs space-y-3">
            <h2 className="font-bold text-slate-900 flex items-center gap-2">
              <Sparkles className="w-4 h-4 text-teal-600" /> Cleaning Queue ({data.cleaning_tables.length})
            </h2>
            {data.cleaning_tables.length === 0 ? (
              <p className="text-sm text-slate-500 py-8 text-center">All tables are sanitized &amp; ready.</p>
            ) : (
              data.cleaning_tables.map((tbl: any) => (
                <div
                  key={tbl.id}
                  className="p-4 rounded-xl bg-slate-100 border border-slate-300 flex items-center justify-between gap-2"
                >
                  <div>
                    <div className="font-extrabold text-slate-900">{tbl.code}</div>
                    <div className="text-xs text-slate-600">{tbl.name}</div>
                  </div>
                  <button
                    disabled={busyId === tbl.id}
                    onClick={() =>
                      run(
                        tbl.id,
                        `/waiter/tables/${tbl.id}/confirm-cleaned`,
                        undefined,
                        `${tbl.code} confirmed clean and returned to AVAILABLE.`
                      )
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

        {/* All Floor Tables with Filter & Walk-in Seating */}
        <section className="bg-white rounded-2xl border border-slate-200 p-5 shadow-xs space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="font-bold text-slate-900">Floor Tables Overview ({data.tables.length})</h2>
              <p className="text-xs text-slate-500">Tap any Available table to seat walk-in guests immediately.</p>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {[
                { id: "ALL", label: "All" },
                { id: "AVAILABLE", label: "Available" },
                { id: "ACTIVE", label: "Active" },
                { id: "CLEANING", label: "Cleaning" },
                { id: "RESERVED", label: "Reserved" },
              ].map((f) => (
                <button
                  key={f.id}
                  onClick={() => setTableFilter(f.id)}
                  className={`px-3 py-1.5 rounded-xl text-xs font-semibold transition ${
                    tableFilter === f.id
                      ? "bg-slate-900 text-white"
                      : "bg-slate-100 text-slate-600 hover:bg-slate-200"
                  }`}
                >
                  {f.label}
                </button>
              ))}
            </div>
          </div>

          {filteredTables.length === 0 ? (
            <p className="text-sm text-slate-500 py-8 text-center">No tables in this state right now.</p>
          ) : (
            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-5 lg:grid-cols-6 gap-3">
              {filteredTables.map((t: any) => {
                const meta = TABLE_STATUS_META[t.status] || TABLE_STATUS_META.AVAILABLE;
                const isAvailable = t.status === "AVAILABLE";
                return (
                  <div
                    key={t.id}
                    onClick={() => {
                      if (isAvailable) {
                        setSeatTable(t);
                        setWalkinCount(Math.min(2, t.capacity || 2));
                        setWalkinName("");
                      }
                    }}
                    className={`p-3.5 rounded-2xl border transition ${meta.bg} ${
                      isAvailable ? "cursor-pointer hover:ring-2 hover:ring-teal-500/50" : ""
                    }`}
                  >
                    <div className="flex items-center justify-between">
                      <span className="font-extrabold text-slate-900 text-sm">{t.code}</span>
                      <span className={`w-2.5 h-2.5 rounded-full ${meta.dot}`} />
                    </div>
                    <div className="text-xs text-slate-500 mt-0.5 flex items-center gap-1">
                      <Users className="w-3 h-3" /> {t.capacity} seats
                    </div>
                    <div className={`text-[11px] font-bold mt-2 ${meta.text}`}>{meta.label}</div>
                    {isAvailable && (
                      <div className="mt-2 pt-2 border-t border-slate-200/70 text-[11px] font-semibold text-teal-700 flex items-center gap-1">
                        <UserPlus className="w-3 h-3" /> Seat Walk-in
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </section>
      </main>

      {/* Seat Walk-in Modal */}
      {seatTable && (
        <div className="fixed inset-0 z-50 bg-slate-950/50 backdrop-blur-xs flex items-center justify-center p-4">
          <form
            onSubmit={handleSeatWalkin}
            className="bg-white rounded-3xl max-w-md w-full p-6 shadow-2xl border border-slate-200 space-y-4"
          >
            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-lg font-extrabold text-slate-900">Seat Walk-in at {seatTable.code}</h3>
                <p className="text-xs text-slate-500">{seatTable.name} · Up to {seatTable.capacity} guests</p>
              </div>
              <button
                type="button"
                onClick={() => setSeatTable(null)}
                className="p-2 rounded-xl text-slate-400 hover:bg-slate-100"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Guest Name (Optional)</label>
              <input
                value={walkinName}
                onChange={(e) => setWalkinName(e.target.value)}
                placeholder="Enter guest name"
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Number of Guests</label>
              <input
                type="number"
                min={1}
                max={Math.max(20, seatTable.capacity)}
                value={walkinCount}
                onChange={(e) => setWalkinCount(Number(e.target.value) || 1)}
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm"
              />
            </div>

            <div className="flex gap-2 pt-2">
              <button
                type="button"
                onClick={() => setSeatTable(null)}
                className="flex-1 py-2.5 rounded-xl border border-slate-300 text-slate-700 text-sm font-semibold"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={busyId === `seat:${seatTable.id}`}
                className="flex-1 py-2.5 rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-sm font-bold"
              >
                {busyId === `seat:${seatTable.id}` ? "Seating..." : "Start Table Session"}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
