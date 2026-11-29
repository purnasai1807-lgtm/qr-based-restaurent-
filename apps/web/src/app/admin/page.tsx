"use client";

import React, { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { apiRequest } from "@dineos/api-client";
import { formatMinorCurrency } from "@dineos/ui";
import { ShieldCheck, Loader2, Building2, LifeBuoy, ScrollText } from "lucide-react";
import { API_V1 } from "@/lib/config";
import { useAuth } from "@/lib/auth-context";
import { TopNav } from "@/components/TopNav";

export default function SaasAdminPage() {
  const { accessToken, loading, hasPermission } = useAuth();
  const router = useRouter();
  const [dashboard, setDashboard] = useState<any>(null);
  const [tenants, setTenants] = useState<any[]>([]);
  const [tickets, setTickets] = useState<any[]>([]);
  const [logs, setLogs] = useState<any[]>([]);
  const [msg, setMsg] = useState<string | null>(null);

  const loadAll = useCallback(async () => {
    if (!accessToken) return;
    if (hasPermission("saas:dashboard")) {
      const [d, t, l] = await Promise.all([
        apiRequest<any>(API_V1, "/saas/dashboard", { token: accessToken }),
        apiRequest<any[]>(API_V1, "/saas/tenants", { token: accessToken }),
        apiRequest<any[]>(API_V1, "/saas/audit-logs?limit=30", { token: accessToken }),
      ]);
      setDashboard(d);
      setTenants(t);
      setLogs(l);
    }
    if (hasPermission("saas:support:manage")) {
      const tk = await apiRequest<any[]>(API_V1, "/saas/support-tickets", { token: accessToken });
      setTickets(tk);
    }
  }, [accessToken, hasPermission]);

  useEffect(() => {
    if (!loading && !accessToken) {
      router.push("/login");
    } else if (accessToken) {
      loadAll();
    }
  }, [loading, accessToken, router, loadAll]);

  const toggleTenantStatus = async (tenantId: string, nextStatus: string) => {
    await apiRequest(API_V1, `/saas/tenants/${tenantId}/status`, {
      method: "PATCH",
      token: accessToken,
      body: { status: nextStatus, reason: "Super Admin lifecycle action" },
    });
    setMsg(`Tenant updated to ${nextStatus}.`);
    await loadAll();
  };

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center text-slate-500">
        <Loader2 className="w-6 h-6 animate-spin mr-2" /> Loading SaaS Console...
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-slate-50">
      <TopNav />
      <main className="max-w-7xl mx-auto px-4 sm:px-6 py-6 space-y-6">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-slate-900 text-white flex items-center justify-center">
            <ShieldCheck className="w-5 h-5" />
          </div>
          <div>
            <h1 className="text-2xl font-bold text-slate-900">DineOS SaaS Platform Console</h1>
            <p className="text-xs text-slate-500">All platform actions are logged to the immutable audit trail.</p>
          </div>
        </div>

        {msg && <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-sm">{msg}</div>}

        {dashboard && (
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-sm">
              <div className="text-xs uppercase text-slate-500 font-semibold">Total Restaurants</div>
              <div className="text-2xl font-extrabold text-slate-900 mt-1">{dashboard.total_restaurants}</div>
              <div className="text-xs text-slate-500 mt-1">{dashboard.active_restaurants} active · {dashboard.suspended_restaurants} suspended</div>
            </div>
            <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-sm">
              <div className="text-xs uppercase text-slate-500 font-semibold">Total Branches &amp; Tables</div>
              <div className="text-2xl font-extrabold text-slate-900 mt-1">{dashboard.total_branches} / {dashboard.total_tables}</div>
            </div>
            <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-sm">
              <div className="text-xs uppercase text-slate-500 font-semibold">Processed Payment Volume</div>
              <div className="text-2xl font-extrabold text-slate-900 mt-1">
                {formatMinorCurrency(dashboard.platform_processed_payment_volume_minor, "INR")}
              </div>
            </div>
            <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-sm">
              <div className="text-xs uppercase text-slate-500 font-semibold">Open Support Tickets</div>
              <div className="text-2xl font-extrabold text-slate-900 mt-1">{dashboard.open_support_tickets}</div>
            </div>
          </div>
        )}

        {tenants.length > 0 && (
          <section className="bg-white rounded-2xl border border-slate-200 p-5 shadow-sm">
            <h2 className="font-bold text-slate-900 flex items-center gap-2 mb-4">
              <Building2 className="w-4 h-4 text-teal-700" /> Restaurant Tenants ({tenants.length})
            </h2>
            <div className="divide-y divide-slate-100">
              {tenants.map((t) => (
                <div key={t.id} className="py-3 flex flex-wrap items-center justify-between gap-3 text-sm">
                  <div>
                    <div className="font-bold text-slate-900">{t.name}</div>
                    <div className="text-xs text-slate-500">
                      Slug: {t.slug} · Plan: {t.plan_name || "Trial"} · Status: <strong>{t.status}</strong>
                    </div>
                  </div>
                  <div className="flex gap-2">
                    {t.status !== "SUSPENDED" ? (
                      <button
                        onClick={() => toggleTenantStatus(t.id, "SUSPENDED")}
                        className="px-3 py-1.5 rounded-lg border border-rose-300 text-rose-700 text-xs font-semibold"
                      >
                        Suspend
                      </button>
                    ) : (
                      <button
                        onClick={() => toggleTenantStatus(t.id, "ACTIVE")}
                        className="px-3 py-1.5 rounded-lg bg-emerald-600 text-white text-xs font-semibold"
                      >
                        Reactivate
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </section>
        )}

        <section className="bg-white rounded-2xl border border-slate-200 p-5 shadow-sm">
          <h2 className="font-bold text-slate-900 flex items-center gap-2 mb-3">
            <LifeBuoy className="w-4 h-4 text-teal-700" /> Support Tickets ({tickets.length})
          </h2>
          {tickets.length === 0 ? (
            <p className="text-sm text-slate-500 py-6 text-center">No support tickets.</p>
          ) : (
            <div className="divide-y divide-slate-100 text-sm">
              {tickets.map((tk) => (
                <div key={tk.id} className="py-3 flex items-center justify-between gap-3">
                  <div>
                    <div className="font-semibold text-slate-900">{tk.subject}</div>
                    <div className="text-xs text-slate-500">{tk.tenant_name} · {tk.priority} · {tk.status}</div>
                  </div>
                  {tk.status !== "RESOLVED" && (
                    <button
                      onClick={async () => {
                        await apiRequest(API_V1, `/saas/support-tickets/${tk.id}`, {
                          method: "PATCH",
                          token: accessToken,
                          body: { status: "RESOLVED", resolution_note: "Resolved via support desk" },
                        });
                        await loadAll();
                      }}
                      className="px-3 py-1.5 rounded-lg bg-teal-700 text-white text-xs font-semibold"
                    >
                      Mark Resolved
                    </button>
                  )}
                </div>
              ))}
            </div>
          )}
        </section>

        {logs.length > 0 && (
          <section className="bg-white rounded-2xl border border-slate-200 p-5 shadow-sm">
            <h2 className="font-bold text-slate-900 flex items-center gap-2 mb-3">
              <ScrollText className="w-4 h-4 text-slate-600" /> Recent Audit Trail
            </h2>
            <div className="space-y-2 text-xs font-mono text-slate-600 max-h-64 overflow-y-auto">
              {logs.map((l) => (
                <div key={l.id} className="p-2 rounded bg-slate-50 border border-slate-100 flex justify-between gap-4">
                  <span>
                    <strong>{l.action}</strong> ({l.entity_type}) by {l.actor_role}
                  </span>
                  <span className="text-slate-400">{new Date(l.created_at).toLocaleString()}</span>
                </div>
              ))}
            </div>
          </section>
        )}
      </main>
    </div>
  );
}
