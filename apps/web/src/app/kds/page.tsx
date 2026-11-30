"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { apiRequest } from "@dineos/api-client";
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  ChefHat,
  Clock,
  Flame,
  Loader2,
  RefreshCw,
  Volume2,
  VolumeX,
  XCircle,
} from "lucide-react";
import { API_V1, getWsBaseUrl } from "@/lib/config";
import { useAuth } from "@/lib/auth-context";
import { useRealtimeSocket } from "@/lib/use-websocket";
import { TopNav } from "@/components/TopNav";

function formatElapsed(placedAt: string | undefined, fallbackSeconds: number, nowMs: number): {
  totalSeconds: number;
  label: string;
} {
  let secs = fallbackSeconds || 0;
  if (placedAt) {
    const parsed = Date.parse(placedAt.endsWith("Z") || placedAt.includes("+") ? placedAt : `${placedAt}Z`);
    if (!Number.isNaN(parsed)) {
      secs = Math.max(0, Math.floor((nowMs - parsed) / 1000));
    }
  }
  const mins = Math.floor(secs / 60);
  const rem = secs % 60;
  return {
    totalSeconds: secs,
    label: `${mins}:${String(rem).padStart(2, "0")}`,
  };
}

export default function KdsPage() {
  const { accessToken, loading, hasPermission } = useAuth();
  const router = useRouter();
  const [branches, setBranches] = useState<any[]>([]);
  const [branchesLoaded, setBranchesLoaded] = useState(false);
  const [branchId, setBranchId] = useState<string>("");
  const [station, setStation] = useState<string>("");
  const [statusFilter, setStatusFilter] = useState<string>("ALL");
  const [tickets, setTickets] = useState<any[]>([]);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [rejectingId, setRejectingId] = useState<string | null>(null);
  const [rejectReason, setRejectReason] = useState<string>("");
  const [err, setErr] = useState<string | null>(null);
  const [nowMs, setNowMs] = useState<number>(() => Date.now());
  const [soundEnabled, setSoundEnabled] = useState<boolean>(true);
  const seenTicketIdsRef = useRef<Set<string>>(new Set());

  const playKitchenBell = useCallback(() => {
    if (!soundEnabled || typeof window === "undefined") return;
    try {
      const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
      if (!AudioCtx) return;
      const ctx = new AudioCtx();
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "triangle";
      osc.frequency.setValueAtTime(880, ctx.currentTime);
      osc.frequency.exponentialRampToValueAtTime(1320, ctx.currentTime + 0.12);
      gain.gain.setValueAtTime(0.18, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.45);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start();
      osc.stop(ctx.currentTime + 0.45);
    } catch {
      // Ignore autoplay restrictions before first user interaction
    }
  }, [soundEnabled]);

  const canUpdate = hasPermission("kitchen:update");

  useEffect(() => {
    const id = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);

  const loadTickets = useCallback(async () => {
    if (!accessToken || !branchId) return;
    try {
      const qs = station
        ? `?branch_id=${branchId}&station=${encodeURIComponent(station)}`
        : `?branch_id=${branchId}`;
      const data = await apiRequest<any[]>(API_V1, `/kitchen/queue${qs}`, { token: accessToken });
      if (seenTicketIdsRef.current.size > 0) {
        const hasNew = data.some((t) => !seenTicketIdsRef.current.has(t.id) && t.status === "PLACED");
        if (hasNew) playKitchenBell();
      }
      seenTicketIdsRef.current = new Set(data.map((t) => t.id));
      setTickets(data);
      setErr(null);
    } catch (e: any) {
      setErr(e?.detail || e?.message || "Failed to load kitchen queue.");
    }
  }, [accessToken, branchId, station, playKitchenBell]);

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
    loadTickets();
    const timer = setInterval(loadTickets, 5000);
    return () => clearInterval(timer);
  }, [loadTickets]);

  const wsUrl =
    accessToken && branchId ? `${getWsBaseUrl()}/ws/branch/${branchId}?token=${accessToken}&channel=kds` : null;
  const { connected } = useRealtimeSocket(wsUrl, () => {
    loadTickets();
  });

  const advanceOrder = async (orderId: string, nextStatus: string, reason?: string) => {
    if (!accessToken) return;
    setBusyId(orderId);
    setErr(null);
    try {
      await apiRequest(API_V1, `/kitchen/orders/${orderId}/status`, {
        method: "POST",
        token: accessToken,
        body: reason ? { status: nextStatus, reason } : { status: nextStatus },
      });
      setRejectingId(null);
      setRejectReason("");
      await loadTickets();
    } catch (e: any) {
      setErr(e?.detail || e?.message || "Failed to update order status.");
    } finally {
      setBusyId(null);
    }
  };

  const toggleItemPrep = async (item: any) => {
    if (!accessToken || !canUpdate) return;
    const nextMap: Record<string, string> = {
      PENDING: "PREPARING",
      PREPARING: "READY",
      READY: "PREPARING",
    };
    const nextPrep = nextMap[item.prep_status];
    if (!nextPrep) return;
    setBusyId(`item:${item.id}`);
    setErr(null);
    try {
      await apiRequest(API_V1, `/kitchen/order-items/${item.id}/status`, {
        method: "POST",
        token: accessToken,
        body: { prep_status: nextPrep },
      });
      await loadTickets();
    } catch (e: any) {
      setErr(e?.detail || e?.message || "Failed to update item status.");
    } finally {
      setBusyId(null);
    }
  };

  const stations = useMemo(() => {
    const set = new Set<string>();
    for (const t of tickets) {
      for (const it of t.items || []) {
        if (it.kitchen_station) set.add(it.kitchen_station.toUpperCase());
      }
    }
    return Array.from(set).sort();
  }, [tickets]);

  const counts = useMemo(() => {
    let incoming = 0;
    let preparing = 0;
    let ready = 0;
    for (const t of tickets) {
      if (t.status === "PLACED" || t.status === "ACCEPTED") incoming++;
      else if (t.status === "PREPARING") preparing++;
      else if (t.status === "READY") ready++;
    }
    return { incoming, preparing, ready };
  }, [tickets]);

  const visibleTickets = useMemo(() => {
    if (statusFilter === "ALL") return tickets;
    if (statusFilter === "INCOMING") return tickets.filter((t) => t.status === "PLACED" || t.status === "ACCEPTED");
    return tickets.filter((t) => t.status === statusFilter);
  }, [tickets, statusFilter]);

  if (loading || (!branchesLoaded && !err)) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-950 text-white">
        <Loader2 className="w-6 h-6 animate-spin mr-2 text-amber-400" /> Loading Kitchen Display...
      </div>
    );
  }

  if (branchesLoaded && branches.length === 0) {
    return (
      <div className="min-h-screen bg-slate-950 text-slate-100">
        <TopNav />
        <main className="max-w-md mx-auto px-4 py-16">
          <div className="bg-slate-900 rounded-3xl border border-slate-800 p-8 text-center space-y-4">
            <ChefHat className="w-10 h-10 text-amber-400 mx-auto" />
            <h1 className="text-xl font-extrabold text-white">No Branch Configured Yet</h1>
            <p className="text-sm text-slate-400">
              Create your first branch, tables, and menu in the Setup Wizard to start receiving live kitchen orders.
            </p>
            <button
              onClick={() => router.push("/onboarding")}
              className="w-full py-2.5 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 text-sm font-bold"
            >
              Open Setup Wizard
            </button>
          </div>
        </main>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100">
      <TopNav />
      <main className="max-w-7xl mx-auto px-4 sm:px-6 py-6 space-y-5">
        {/* Header */}
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3.5">
            <div className="w-12 h-12 rounded-2xl bg-gradient-to-br from-amber-400 to-orange-500 text-slate-950 flex items-center justify-center shadow-lg shadow-amber-500/20">
              <ChefHat className="w-6 h-6" />
            </div>
            <div>
              <h1 className="text-2xl font-extrabold text-white tracking-tight">Kitchen Display System</h1>
              <p className="text-xs text-slate-400 flex items-center gap-2 mt-0.5">
                <span className={`w-2 h-2 rounded-full ${connected ? "bg-emerald-400 animate-pulse" : "bg-amber-400"}`} />
                {connected ? "Live WebSocket Connected" : "Auto-refreshing every 5s"} · Tap individual dishes to bump items
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <select
              value={branchId}
              onChange={(e) => setBranchId(e.target.value)}
              className="px-3.5 py-2 rounded-xl bg-slate-900 border border-slate-700 text-sm text-white font-medium"
            >
              {branches.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name}
                </option>
              ))}
            </select>
            <input
              value={station}
              onChange={(e) => setStation(e.target.value)}
              placeholder="Filter station (MAIN, GRILL...)"
              className="px-3.5 py-2 rounded-xl bg-slate-900 border border-slate-700 text-sm text-white w-52 placeholder:text-slate-500"
            />
            <button
              type="button"
              onClick={() => setSoundEnabled((s) => !s)}
              className={`px-3 py-2 rounded-xl border text-xs font-bold inline-flex items-center gap-1.5 transition ${
                soundEnabled
                  ? "bg-amber-500/20 border-amber-500/40 text-amber-300"
                  : "bg-slate-900 border-slate-700 text-slate-400"
              }`}
              title="Toggle new-order kitchen bell chime"
            >
              {soundEnabled ? <Volume2 className="w-4 h-4" /> : <VolumeX className="w-4 h-4" />}
              {soundEnabled ? "Chime On" : "Muted"}
            </button>
            <button
              onClick={loadTickets}
              className="p-2.5 rounded-xl bg-slate-900 hover:bg-slate-800 border border-slate-700 text-slate-200 transition"
              aria-label="Refresh kitchen queue"
            >
              <RefreshCw className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Status Summary & Station Quick Chips */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap gap-2">
            {[
              { id: "ALL", label: `All Active (${tickets.length})`, active: "bg-white text-slate-950" },
              { id: "INCOMING", label: `Incoming (${counts.incoming})`, active: "bg-sky-500 text-white" },
              { id: "PREPARING", label: `Cooking (${counts.preparing})`, active: "bg-amber-500 text-slate-950" },
              { id: "READY", label: `Ready for Pass (${counts.ready})`, active: "bg-emerald-500 text-slate-950" },
            ].map((tab) => (
              <button
                key={tab.id}
                onClick={() => setStatusFilter(tab.id)}
                className={`px-3.5 py-1.5 rounded-xl text-xs font-bold transition ${
                  statusFilter === tab.id
                    ? tab.active
                    : "bg-slate-900 text-slate-300 border border-slate-800 hover:border-slate-700"
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          {stations.length > 0 && (
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                onClick={() => setStation("")}
                className={`px-2.5 py-1 rounded-lg text-[11px] font-bold ${
                  !station ? "bg-amber-500/20 text-amber-300 border border-amber-500/40" : "bg-slate-900 text-slate-400"
                }`}
              >
                All Stations
              </button>
              {stations.map((st) => (
                <button
                  key={st}
                  onClick={() => setStation(st === station ? "" : st)}
                  className={`px-2.5 py-1 rounded-lg text-[11px] font-bold ${
                    station.toUpperCase() === st
                      ? "bg-amber-500/20 text-amber-300 border border-amber-500/40"
                      : "bg-slate-900 text-slate-400 hover:text-white"
                  }`}
                >
                  {st}
                </button>
              ))}
            </div>
          )}
        </div>

        {err && (
          <div className="p-3.5 rounded-xl bg-rose-500/15 border border-rose-500/40 text-rose-200 text-sm flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0" /> {err}
          </div>
        )}

        {visibleTickets.length === 0 ? (
          <div className="rounded-3xl border border-slate-800 bg-slate-900/60 py-24 text-center">
            <CheckCircle2 className="w-12 h-12 text-emerald-400 mx-auto mb-3" />
            <h2 className="text-lg font-bold text-white">Kitchen Queue Clear</h2>
            <p className="text-sm text-slate-400 mt-1">
              {tickets.length === 0
                ? "New orders placed by diners will appear here instantaneously."
                : "No tickets match the selected status or station filter."}
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {visibleTickets.map((ticket) => {
              const elapsed = formatElapsed(ticket.placed_at, ticket.elapsed_seconds, nowMs);
              const urgent = elapsed.totalSeconds >= 900 && ticket.status !== "READY";
              const warning = elapsed.totalSeconds >= 600 && !urgent && ticket.status !== "READY";
              const isRejecting = rejectingId === ticket.id;

              return (
                <div
                  key={ticket.id}
                  className={`rounded-2xl border-2 p-5 flex flex-col justify-between bg-slate-900 transition shadow-lg ${
                    ticket.status === "READY"
                      ? "border-emerald-500/80 shadow-emerald-950/40"
                      : urgent
                      ? "border-rose-500 shadow-rose-950/50"
                      : ticket.status === "PREPARING"
                      ? "border-amber-500/80 shadow-amber-950/30"
                      : "border-sky-500/80 shadow-sky-950/30"
                  }`}
                >
                  <div>
                    <div className="flex items-start justify-between gap-2 pb-3 border-b border-slate-800">
                      <div>
                        <div className="flex items-center gap-2">
                          <span className="text-2xl font-black text-white tracking-tight">{ticket.table_code}</span>
                          {ticket.priority > 0 && (
                            <span className="px-2 py-0.5 rounded-md bg-rose-500/20 text-rose-300 text-[10px] font-bold uppercase">
                              RUSH
                            </span>
                          )}
                        </div>
                        <div className="text-xs text-slate-400 font-mono mt-0.5">
                          {ticket.order_number} · {ticket.order_type.replaceAll("_", " ")}
                        </div>
                      </div>
                      <div className="text-right">
                        <span
                          className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-mono font-bold ${
                            urgent
                              ? "bg-rose-500/25 text-rose-300 animate-pulse"
                              : warning
                              ? "bg-amber-500/25 text-amber-300"
                              : "bg-slate-800 text-slate-200"
                          }`}
                        >
                          <Clock className="w-3.5 h-3.5" /> {elapsed.label}
                        </span>
                        <div
                          className={`text-[11px] font-bold uppercase mt-1 tracking-wide ${
                            ticket.status === "READY"
                              ? "text-emerald-400"
                              : ticket.status === "PREPARING"
                              ? "text-amber-400"
                              : "text-sky-400"
                          }`}
                        >
                          {ticket.status}
                        </div>
                      </div>
                    </div>

                    {ticket.special_instructions && (
                      <div className="mt-3 p-2.5 rounded-xl bg-amber-500/15 border border-amber-500/40 text-amber-200 text-xs font-semibold">
                        Chef Note: {ticket.special_instructions}
                      </div>
                    )}

                    <ul className="mt-4 space-y-2">
                      {ticket.items.map((it: any) => {
                        const isReady = it.prep_status === "READY";
                        const isPreparing = it.prep_status === "PREPARING";
                        const itemBusy = busyId === `item:${it.id}`;
                        return (
                          <li key={it.id}>
                            <button
                              type="button"
                              disabled={!canUpdate || itemBusy || ticket.status === "READY"}
                              onClick={() => toggleItemPrep(it)}
                              className={`w-full text-left p-2.5 rounded-xl border transition flex items-start justify-between gap-2 ${
                                isReady
                                  ? "bg-emerald-500/10 border-emerald-500/30 opacity-80"
                                  : isPreparing
                                  ? "bg-amber-500/10 border-amber-500/30"
                                  : "bg-slate-800/70 border-slate-800 hover:border-slate-600"
                              }`}
                            >
                              <div className="min-w-0">
                                <div className="flex items-baseline gap-1.5 text-sm">
                                  <span className="font-black text-amber-400 font-mono">{it.quantity}×</span>
                                  <span className={`font-semibold ${isReady ? "line-through text-slate-400" : "text-white"}`}>
                                    {it.item_name}
                                  </span>
                                  {it.variant_name && (
                                    <span className="text-xs text-slate-400">({it.variant_name})</span>
                                  )}
                                </div>
                                {Array.isArray(it.addons) && it.addons.length > 0 && (
                                  <div className="text-[11px] text-slate-400 mt-0.5 pl-6">
                                    + {it.addons.map((a: any) => a.name).join(", ")}
                                  </div>
                                )}
                                {it.special_instructions && (
                                  <div className="pl-6 text-xs text-amber-300 italic mt-0.5">
                                    &ldquo;{it.special_instructions}&rdquo;
                                  </div>
                                )}
                              </div>
                              <div className="flex flex-col items-end gap-1 shrink-0">
                                <span
                                  className={`inline-flex items-center gap-1 text-[10px] font-bold uppercase px-2 py-0.5 rounded-md ${
                                    isReady
                                      ? "bg-emerald-500/20 text-emerald-300"
                                      : isPreparing
                                      ? "bg-amber-500/20 text-amber-300"
                                      : "bg-slate-700 text-slate-300"
                                  }`}
                                >
                                  {isReady && <Check className="w-3 h-3" />}
                                  {it.prep_status}
                                </span>
                                {it.kitchen_station && (
                                  <span className="text-[10px] font-mono text-slate-500">{it.kitchen_station}</span>
                                )}
                              </div>
                            </button>
                          </li>
                        );
                      })}
                    </ul>
                  </div>

                  {/* Ticket Actions */}
                  <div className="mt-5 pt-3 border-t border-slate-800 space-y-2">
                    {isRejecting ? (
                      <div className="space-y-2 bg-rose-950/40 border border-rose-500/40 rounded-xl p-3">
                        <div className="text-xs font-bold text-rose-200">Reject this order?</div>
                        <input
                          value={rejectReason}
                          onChange={(e) => setRejectReason(e.target.value)}
                          placeholder="Reason (e.g., Dish unavailable)"
                          className="w-full px-3 py-1.5 rounded-lg bg-slate-950 border border-slate-700 text-xs text-white"
                        />
                        <div className="flex gap-2">
                          <button
                            disabled={busyId === ticket.id}
                            onClick={() => advanceOrder(ticket.id, "REJECTED", rejectReason || "Rejected by kitchen")}
                            className="flex-1 py-2 rounded-lg bg-rose-600 hover:bg-rose-500 text-white text-xs font-bold"
                          >
                            Confirm Reject
                          </button>
                          <button
                            onClick={() => {
                              setRejectingId(null);
                              setRejectReason("");
                            }}
                            className="px-3 py-2 rounded-lg bg-slate-800 text-slate-300 text-xs font-semibold"
                          >
                            Cancel
                          </button>
                        </div>
                      </div>
                    ) : (
                      <div className="flex gap-2">
                        {ticket.status === "PLACED" && canUpdate && (
                          <button
                            disabled={busyId === ticket.id}
                            onClick={() => advanceOrder(ticket.id, "ACCEPTED")}
                            className="flex-1 py-3 rounded-xl bg-sky-600 hover:bg-sky-500 text-white font-bold text-sm transition"
                          >
                            Accept
                          </button>
                        )}
                        {(ticket.status === "PLACED" || ticket.status === "ACCEPTED") && canUpdate && (
                          <button
                            disabled={busyId === ticket.id}
                            onClick={() => advanceOrder(ticket.id, "PREPARING")}
                            className="flex-1 py-3 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold text-sm inline-flex items-center justify-center gap-1.5 transition"
                          >
                            <Flame className="w-4 h-4" /> Cook
                          </button>
                        )}
                        {(ticket.status === "ACCEPTED" || ticket.status === "PREPARING") && canUpdate && (
                          <button
                            disabled={busyId === ticket.id}
                            onClick={() => advanceOrder(ticket.id, "READY")}
                            className="flex-1 py-3 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-bold text-sm inline-flex items-center justify-center gap-1.5 transition"
                          >
                            <CheckCircle2 className="w-4 h-4" /> Mark Ready
                          </button>
                        )}
                        {(ticket.status === "PLACED" || ticket.status === "ACCEPTED") && canUpdate && (
                          <button
                            disabled={busyId === ticket.id}
                            onClick={() => setRejectingId(ticket.id)}
                            title="Reject order"
                            className="px-3 py-3 rounded-xl bg-slate-800 hover:bg-rose-600/80 text-slate-300 hover:text-white transition"
                          >
                            <XCircle className="w-4 h-4" />
                          </button>
                        )}
                        {ticket.status === "READY" && (
                          <div className="w-full py-2.5 text-center rounded-xl bg-emerald-500/15 border border-emerald-500/30 text-emerald-300 text-xs font-bold">
                            Ready on Pass · Waiting for Waiter Pickup
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </main>
    </div>
  );
}
