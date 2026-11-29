"use client";

import React, { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { apiRequest } from "@dineos/api-client";
import { ChefHat, Clock, CheckCircle2, Flame, Loader2, RefreshCw } from "lucide-react";
import { API_V1, getWsBaseUrl } from "@/lib/config";
import { useAuth } from "@/lib/auth-context";
import { useRealtimeSocket } from "@/lib/use-websocket";
import { TopNav } from "@/components/TopNav";

export default function KdsPage() {
  const { accessToken, loading } = useAuth();
  const router = useRouter();
  const [branches, setBranches] = useState<any[]>([]);
  const [branchId, setBranchId] = useState<string>("");
  const [station, setStation] = useState<string>("");
  const [tickets, setTickets] = useState<any[]>([]);
  const [busyId, setBusyId] = useState<string | null>(null);

  const loadTickets = useCallback(async () => {
    if (!accessToken || !branchId) return;
    const qs = station ? `?branch_id=${branchId}&station=${encodeURIComponent(station)}` : `?branch_id=${branchId}`;
    const data = await apiRequest<any[]>(API_V1, `/kitchen/queue${qs}`, { token: accessToken });
    setTickets(data);
  }, [accessToken, branchId, station]);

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
    loadTickets();
    const timer = setInterval(loadTickets, 15000);
    return () => clearInterval(timer);
  }, [loadTickets]);

  const wsUrl =
    accessToken && branchId ? `${getWsBaseUrl()}/ws/branch/${branchId}?token=${accessToken}&channel=kds` : null;
  const { connected } = useRealtimeSocket(wsUrl, () => {
    loadTickets();
  });

  const advanceOrder = async (orderId: string, nextStatus: string) => {
    if (!accessToken) return;
    setBusyId(orderId);
    try {
      await apiRequest(API_V1, `/kitchen/orders/${orderId}/status`, {
        method: "POST",
        token: accessToken,
        body: { status: nextStatus },
      });
      await loadTickets();
    } finally {
      setBusyId(null);
    }
  };

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-950 text-white">
        <Loader2 className="w-6 h-6 animate-spin mr-2" /> Loading Kitchen Display...
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100">
      <TopNav />
      <main className="max-w-7xl mx-auto px-4 sm:px-6 py-6">
        <div className="flex flex-wrap items-center justify-between gap-4 mb-6">
          <div className="flex items-center gap-3">
            <div className="w-11 h-11 rounded-2xl bg-amber-500 text-slate-950 flex items-center justify-center">
              <ChefHat className="w-6 h-6" />
            </div>
            <div>
              <h1 className="text-2xl font-extrabold text-white">Kitchen Display System</h1>
              <p className="text-xs text-slate-400 flex items-center gap-2">
                <span className={`w-2 h-2 rounded-full ${connected ? "bg-emerald-400" : "bg-amber-400"}`} />
                {connected ? "Live WebSocket Connected" : "Auto-refreshing every 15s"} · {tickets.length} active ticket(s)
              </p>
            </div>
          </div>

          <div className="flex items-center gap-3">
            <select
              value={branchId}
              onChange={(e) => setBranchId(e.target.value)}
              className="px-3 py-2 rounded-xl bg-slate-800 border border-slate-700 text-sm text-white"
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
              placeholder="Station (All / MAIN / GRILL)"
              className="px-3 py-2 rounded-xl bg-slate-800 border border-slate-700 text-sm text-white w-48"
            />
            <button
              onClick={loadTickets}
              className="p-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700"
              aria-label="Refresh kitchen queue"
            >
              <RefreshCw className="w-4 h-4" />
            </button>
          </div>
        </div>

        {tickets.length === 0 ? (
          <div className="rounded-3xl border border-slate-800 bg-slate-900/60 py-24 text-center">
            <CheckCircle2 className="w-12 h-12 text-emerald-400 mx-auto mb-3" />
            <h2 className="text-lg font-bold text-white">All Caught Up!</h2>
            <p className="text-sm text-slate-400 mt-1">New incoming orders will appear here automatically.</p>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {tickets.map((ticket) => {
              const mins = Math.floor((ticket.elapsed_seconds || 0) / 60);
              const urgent = mins >= 15;
              return (
                <div
                  key={ticket.id}
                  className={`rounded-2xl border-2 p-5 flex flex-col justify-between bg-slate-900 ${
                    ticket.status === "READY"
                      ? "border-emerald-500"
                      : urgent
                      ? "border-rose-500"
                      : ticket.status === "PREPARING"
                      ? "border-amber-500"
                      : "border-sky-500"
                  }`}
                >
                  <div>
                    <div className="flex items-start justify-between gap-2 pb-3 border-b border-slate-800">
                      <div>
                        <div className="text-xl font-black text-white">{ticket.table_code}</div>
                        <div className="text-xs text-slate-400">
                          {ticket.order_number} · {ticket.order_type}
                        </div>
                      </div>
                      <div className="text-right">
                        <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-bold bg-slate-800 text-amber-300">
                          <Clock className="w-3.5 h-3.5" /> {mins}m
                        </span>
                        <div className="text-[11px] font-bold uppercase mt-1 text-slate-300">{ticket.status}</div>
                      </div>
                    </div>

                    {ticket.special_instructions && (
                      <div className="mt-3 p-2.5 rounded-xl bg-amber-500/15 border border-amber-500/40 text-amber-200 text-xs font-medium">
                        Note: {ticket.special_instructions}
                      </div>
                    )}

                    <ul className="mt-4 space-y-2.5">
                      {ticket.items.map((it: any) => (
                        <li key={it.id} className="flex items-start justify-between gap-2 text-sm">
                          <div>
                            <span className="inline-block w-7 font-extrabold text-amber-400">{it.quantity}×</span>
                            <span className="font-semibold text-white">{it.item_name}</span>
                            {it.variant_name && <span className="text-xs text-slate-400 ml-1">({it.variant_name})</span>}
                            {it.special_instructions && (
                              <div className="ml-7 text-xs text-amber-300 italic">{it.special_instructions}</div>
                            )}
                          </div>
                          <span className="text-[11px] uppercase px-2 py-0.5 rounded bg-slate-800 text-slate-300">
                            {it.prep_status}
                          </span>
                        </li>
                      ))}
                    </ul>
                  </div>

                  <div className="mt-6 pt-3 border-t border-slate-800 flex gap-2">
                    {ticket.status === "PLACED" && (
                      <button
                        disabled={busyId === ticket.id}
                        onClick={() => advanceOrder(ticket.id, "ACCEPTED")}
                        className="flex-1 py-3 rounded-xl bg-sky-600 hover:bg-sky-500 text-white font-bold text-sm"
                      >
                        Accept Order
                      </button>
                    )}
                    {(ticket.status === "PLACED" || ticket.status === "ACCEPTED") && (
                      <button
                        disabled={busyId === ticket.id}
                        onClick={() => advanceOrder(ticket.id, "PREPARING")}
                        className="flex-1 py-3 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold text-sm inline-flex items-center justify-center gap-1"
                      >
                        <Flame className="w-4 h-4" /> Start Cooking
                      </button>
                    )}
                    {(ticket.status === "ACCEPTED" || ticket.status === "PREPARING") && (
                      <button
                        disabled={busyId === ticket.id}
                        onClick={() => advanceOrder(ticket.id, "READY")}
                        className="flex-1 py-3 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-bold text-sm inline-flex items-center justify-center gap-1"
                      >
                        <CheckCircle2 className="w-4 h-4" /> Mark Ready
                      </button>
                    )}
                    {ticket.status === "READY" && (
                      <div className="w-full py-2.5 text-center rounded-xl bg-emerald-500/20 text-emerald-300 text-xs font-bold">
                        Waiting for Waiter Pickup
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
