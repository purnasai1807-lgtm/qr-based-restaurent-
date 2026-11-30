"use client";

import React, { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { apiRequest } from "@dineos/api-client";
import { formatMinorCurrency } from "@dineos/ui";
import {
  Building2,
  CreditCard,
  LifeBuoy,
  Loader2,
  Plus,
  ScrollText,
  ShieldCheck,
  X,
} from "lucide-react";
import { API_V1 } from "@/lib/config";
import { useAuth, type SessionUser } from "@/lib/auth-context";
import { TopNav } from "@/components/TopNav";
import { PageSkeleton } from "@/components/Skeletons";

export default function SaasAdminPage() {
  const { accessToken, loading, hasPermission, setAuthSession } = useAuth();
  const router = useRouter();
  const [bootstrapStatus, setBootstrapStatus] = useState<{ super_admin_exists: boolean; bootstrap_enabled: boolean } | null>(null);
  const [bsName, setBsName] = useState("");
  const [bsEmail, setBsEmail] = useState("");
  const [bsPassword, setBsPassword] = useState("");
  const [bsSecret, setBsSecret] = useState("");
  const [bsSubmitting, setBsSubmitting] = useState(false);

  const [dashboard, setDashboard] = useState<any>(null);
  const [tenants, setTenants] = useState<any[]>([]);
  const [plans, setPlans] = useState<any[]>([]);
  const [tickets, setTickets] = useState<any[]>([]);
  const [logs, setLogs] = useState<any[]>([]);
  const [selectedPlanByTenant, setSelectedPlanByTenant] = useState<Record<string, string>>({});
  const [resolutionNotes, setResolutionNotes] = useState<Record<string, string>>({});

  // Create plan form
  const [planCode, setPlanCode] = useState("");
  const [planName, setPlanName] = useState("");
  const [planPriceRupees, setPlanPriceRupees] = useState("");
  const [planBranches, setPlanBranches] = useState("5");
  const [planTables, setPlanTables] = useState("100");
  const [planEmployees, setPlanEmployees] = useState("50");

  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  const loadAll = useCallback(async () => {
    if (!accessToken) return;
    try {
      if (hasPermission("saas:dashboard")) {
        const [d, t, l] = await Promise.all([
          apiRequest<any>(API_V1, "/saas/dashboard", { token: accessToken }),
          apiRequest<any[]>(API_V1, "/saas/tenants", { token: accessToken }),
          apiRequest<any[]>(API_V1, "/saas/audit-logs?limit=40", { token: accessToken }),
        ]);
        setDashboard(d);
        setTenants(t);
        setLogs(l);
      }
      if (hasPermission("saas:plans:manage")) {
        const p = await apiRequest<any[]>(API_V1, "/saas/plans", { token: accessToken });
        setPlans(p);
      }
      if (hasPermission("saas:support:manage")) {
        const tk = await apiRequest<any[]>(API_V1, "/saas/support-tickets", { token: accessToken });
        setTickets(tk);
      }
    } catch (e: any) {
      setErr(e?.detail || "Failed to load SaaS admin console.");
    }
  }, [accessToken, hasPermission]);

  useEffect(() => {
    apiRequest<{ super_admin_exists: boolean; bootstrap_enabled: boolean }>(API_V1, "/saas/bootstrap-status")
      .then((res) => setBootstrapStatus(res))
      .catch(() => setBootstrapStatus({ super_admin_exists: true, bootstrap_enabled: false }));
  }, []);

  useEffect(() => {
    if (!loading && !accessToken && bootstrapStatus && !bootstrapStatus.bootstrap_enabled) {
      router.push("/login");
    } else if (accessToken) {
      loadAll();
    }
  }, [loading, accessToken, bootstrapStatus, router, loadAll]);

  const handleBootstrap = async (e: React.FormEvent) => {
    e.preventDefault();
    setErr(null);
    setBsSubmitting(true);
    try {
      const resp = await fetch(`${API_V1}/saas/bootstrap-super-admin`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Bootstrap-Secret": bsSecret.trim(),
        },
        body: JSON.stringify({
          full_name: bsName.trim(),
          email: bsEmail.trim(),
          password: bsPassword,
        }),
      });
      const data = await resp.json().catch(() => ({}));
      if (!resp.ok) {
        throw new Error(data.detail || "Bootstrap failed.");
      }
      setAuthSession(data.access_token, data.refresh_token, data.user as SessionUser);
      setBootstrapStatus({ super_admin_exists: true, bootstrap_enabled: false });
      setMsg("Founder Super Admin account created and permanently locked against re-bootstrap.");
    } catch (e: any) {
      setErr(e?.message || "Failed to create Super Admin.");
    } finally {
      setBsSubmitting(false);
    }
  };

  const run = async (fn: () => Promise<void>, okMsg: string) => {
    setBusy(true);
    setErr(null);
    setMsg(null);
    try {
      await fn();
      await loadAll();
      setMsg(okMsg);
    } catch (e: any) {
      setErr(e?.detail || e?.message || "Platform action failed.");
    } finally {
      setBusy(false);
    }
  };

  const hasAdminAccess = hasPermission("saas:dashboard") || hasPermission("saas:support:manage");

  if (loading || !bootstrapStatus) {
    return (
      <div className="min-h-screen bg-[#faf9f6]">
        <TopNav />
        <PageSkeleton cards={4} />
      </div>
    );
  }

  if (!hasAdminAccess && bootstrapStatus.bootstrap_enabled) {
    return (
      <div className="min-h-screen bg-[#faf9f6]">
        <TopNav />
        <main className="max-w-md mx-auto px-4 py-12">
          <div className="bg-white rounded-3xl border border-stone-200 p-8 shadow-xl shadow-stone-900/5 space-y-5">
            <div className="text-center space-y-2">
              <div className="w-12 h-12 rounded-2xl bg-slate-900 text-amber-400 flex items-center justify-center mx-auto">
                <ShieldCheck className="w-6 h-6" />
              </div>
              <h1 className="text-xl font-extrabold text-slate-900">One-Time Founder Super Admin Setup</h1>
              <p className="text-xs text-slate-500">
                No Platform Super Admin exists yet. Enter your Vercel <code>SUPER_ADMIN_BOOTSTRAP_SECRET</code> and
                chosen founder credentials to claim this console. Once created, setup permanently locks.
              </p>
            </div>

            {err && (
              <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs font-medium">
                {err}
              </div>
            )}

            <form onSubmit={handleBootstrap} className="space-y-3.5">
              <div>
                <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-600 mb-1">
                  Founder Full Name
                </label>
                <input
                  required
                  minLength={2}
                  value={bsName}
                  onChange={(e) => setBsName(e.target.value)}
                  placeholder="Enter your name"
                  className="w-full px-3.5 py-2.5 rounded-xl border border-stone-300 text-sm"
                />
              </div>
              <div>
                <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-600 mb-1">
                  Founder Email (dedicated admin email)
                </label>
                <input
                  required
                  type="email"
                  value={bsEmail}
                  onChange={(e) => setBsEmail(e.target.value)}
                  placeholder="founder@yourdomain.com"
                  className="w-full px-3.5 py-2.5 rounded-xl border border-stone-300 text-sm"
                />
              </div>
              <div>
                <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-600 mb-1">
                  Super Admin Password (10+ characters)
                </label>
                <input
                  required
                  minLength={10}
                  type="password"
                  value={bsPassword}
                  onChange={(e) => setBsPassword(e.target.value)}
                  placeholder="Strong passphrase"
                  className="w-full px-3.5 py-2.5 rounded-xl border border-stone-300 text-sm"
                />
              </div>
              <div>
                <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-600 mb-1">
                  Bootstrap Secret (from Vercel Env Vars)
                </label>
                <input
                  required
                  type="password"
                  value={bsSecret}
                  onChange={(e) => setBsSecret(e.target.value)}
                  placeholder="Paste SUPER_ADMIN_BOOTSTRAP_SECRET"
                  className="w-full px-3.5 py-2.5 rounded-xl border border-stone-300 text-sm font-mono"
                />
              </div>
              <button
                type="submit"
                disabled={bsSubmitting}
                className="w-full py-3 rounded-2xl bg-slate-900 hover:bg-slate-800 disabled:opacity-60 text-white font-extrabold text-sm flex items-center justify-center gap-2"
              >
                {bsSubmitting && <Loader2 className="w-4 h-4 animate-spin" />}
                Create Founder Super Admin
              </button>
            </form>
          </div>
        </main>
      </div>
    );
  }

  if (!hasAdminAccess) {
    return (
      <div className="min-h-screen bg-[#faf9f6]">
        <TopNav />
        <main className="max-w-md mx-auto px-4 py-16">
          <div className="bg-white rounded-3xl border border-slate-200 p-8 text-center shadow-xs space-y-4">
            <ShieldCheck className="w-10 h-10 text-slate-400 mx-auto" />
            <h1 className="text-xl font-extrabold text-slate-900">Platform Admin Access Required</h1>
            <p className="text-sm text-slate-600">
              This console is restricted to DineOS Super Admin and Support Admin accounts.
            </p>
            <button
              onClick={() => router.push("/dashboard")}
              className="w-full py-2.5 rounded-xl bg-teal-700 text-white text-sm font-bold"
            >
              Return to Restaurant Dashboard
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
        <div className="flex items-center gap-3.5">
          <div className="w-11 h-11 rounded-2xl bg-slate-900 text-white flex items-center justify-center shadow-sm">
            <ShieldCheck className="w-5 h-5" />
          </div>
          <div>
            <h1 className="text-2xl font-extrabold text-slate-900 tracking-tight">DineOS SaaS Platform Console</h1>
            <p className="text-xs text-slate-500">
              Manage restaurant tenants, subscription tiers, support escalations, and immutable compliance audit logs.
            </p>
          </div>
        </div>

        {msg && (
          <div className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-sm font-medium flex items-center justify-between">
            <span>{msg}</span>
            <button onClick={() => setMsg(null)}><X className="w-4 h-4" /></button>
          </div>
        )}
        {err && (
          <div className="p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-sm font-medium flex items-center justify-between">
            <span>{err}</span>
            <button onClick={() => setErr(null)}><X className="w-4 h-4" /></button>
          </div>
        )}

        {dashboard && (
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-xs">
              <div className="text-[11px] uppercase tracking-wider text-slate-500 font-bold">Total Restaurants</div>
              <div className="text-2xl font-extrabold font-mono text-slate-900 mt-1">{dashboard.total_restaurants}</div>
              <div className="text-xs text-slate-500 mt-1">
                {dashboard.active_restaurants} active · {dashboard.suspended_restaurants} suspended
              </div>
            </div>
            <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-xs">
              <div className="text-[11px] uppercase tracking-wider text-slate-500 font-bold">Branches / Tables</div>
              <div className="text-2xl font-extrabold font-mono text-slate-900 mt-1">
                {dashboard.total_branches} / {dashboard.total_tables}
              </div>
            </div>
            <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-xs">
              <div className="text-[11px] uppercase tracking-wider text-slate-500 font-bold">Processed GMV</div>
              <div className="text-2xl font-extrabold font-mono text-slate-900 mt-1">
                {formatMinorCurrency(dashboard.platform_processed_payment_volume_minor, "INR")}
              </div>
            </div>
            <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-xs">
              <div className="text-[11px] uppercase tracking-wider text-slate-500 font-bold">Open Support Tickets</div>
              <div className="text-2xl font-extrabold font-mono text-slate-900 mt-1">{dashboard.open_support_tickets}</div>
            </div>
          </div>
        )}

        {/* Tenants & Plan Assignment */}
        {tenants.length > 0 && (
          <section className="bg-white rounded-2xl border border-slate-200 p-5 shadow-xs space-y-4">
            <h2 className="font-bold text-slate-900 flex items-center gap-2">
              <Building2 className="w-4 h-4 text-teal-700" /> Restaurant Tenants ({tenants.length})
            </h2>
            <div className="divide-y divide-slate-100">
              {tenants.map((t) => (
                <div key={t.id} className="py-3.5 flex flex-wrap items-center justify-between gap-3 text-sm">
                  <div>
                    <div className="font-bold text-slate-900">{t.name}</div>
                    <div className="text-xs text-slate-500 mt-0.5">
                      Slug: <span className="font-mono">{t.slug}</span> · Plan: <strong>{t.plan_name || "Trial"}</strong> ·
                      Status: <strong>{t.status}</strong> · Onboarding: {t.onboarding_completed ? "Live" : "In Progress"}
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    {hasPermission("saas:subscriptions:manage") && plans.length > 0 && (
                      <div className="flex items-center gap-1.5">
                        <select
                          value={selectedPlanByTenant[t.id] || plans[0]?.code || ""}
                          onChange={(e) => setSelectedPlanByTenant((m) => ({ ...m, [t.id]: e.target.value }))}
                          className="px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white text-xs font-semibold"
                        >
                          {plans.map((p) => (
                            <option key={p.id} value={p.code}>
                              {p.name} ({formatMinorCurrency(p.monthly_price_minor, p.currency)}/mo)
                            </option>
                          ))}
                        </select>
                        <button
                          disabled={busy}
                          onClick={() => {
                            const code = selectedPlanByTenant[t.id] || plans[0]?.code;
                            if (!code) return;
                            run(
                              () =>
                                apiRequest(API_V1, `/saas/tenants/${t.id}/subscription`, {
                                  method: "POST",
                                  token: accessToken,
                                  body: { plan_code: code, status: "ACTIVE", duration_days: 30 },
                                }),
                              `Assigned ${code} subscription to ${t.name}.`
                            );
                          }}
                          className="px-3 py-1.5 rounded-lg bg-teal-700 text-white text-xs font-bold"
                        >
                          Assign Plan
                        </button>
                      </div>
                    )}
                    {t.status !== "SUSPENDED" ? (
                      <button
                        disabled={busy}
                        onClick={() =>
                          run(
                            () =>
                              apiRequest(API_V1, `/saas/tenants/${t.id}/status`, {
                                method: "PATCH",
                                token: accessToken,
                                body: { status: "SUSPENDED", reason: "Super Admin suspension" },
                              }),
                            `${t.name} suspended.`
                          )
                        }
                        className="px-3 py-1.5 rounded-lg border border-rose-300 text-rose-700 hover:bg-rose-50 text-xs font-semibold"
                      >
                        Suspend
                      </button>
                    ) : (
                      <button
                        disabled={busy}
                        onClick={() =>
                          run(
                            () =>
                              apiRequest(API_V1, `/saas/tenants/${t.id}/status`, {
                                method: "PATCH",
                                token: accessToken,
                                body: { status: "ACTIVE", reason: "Super Admin reactivation" },
                              }),
                            `${t.name} reactivated.`
                          )
                        }
                        className="px-3 py-1.5 rounded-lg bg-emerald-600 text-white text-xs font-bold"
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

        {/* Subscription Plans Catalog */}
        {hasPermission("saas:plans:manage") && (
          <section className="bg-white rounded-2xl border border-slate-200 p-5 shadow-xs space-y-4">
            <h2 className="font-bold text-slate-900 flex items-center gap-2">
              <CreditCard className="w-4 h-4 text-teal-700" /> Subscription Plans ({plans.length})
            </h2>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              {plans.map((p) => (
                <div key={p.id} className="p-4 rounded-xl bg-slate-50 border border-slate-200">
                  <div className="flex items-center justify-between">
                    <span className="font-bold text-slate-900">{p.name}</span>
                    <span className="text-[10px] font-mono font-bold px-2 py-0.5 rounded bg-slate-200 text-slate-700">
                      {p.code}
                    </span>
                  </div>
                  <div className="text-lg font-extrabold font-mono text-teal-800 mt-1">
                    {formatMinorCurrency(p.monthly_price_minor, p.currency)}/mo
                  </div>
                  <div className="text-xs text-slate-500 mt-2">
                    Up to {p.max_branches} branches · {p.max_tables} tables · {p.max_employees} staff
                  </div>
                </div>
              ))}
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                run(async () => {
                  await apiRequest(API_V1, "/saas/plans", {
                    method: "POST",
                    token: accessToken,
                    body: {
                      code: planCode.trim().toUpperCase(),
                      name: planName.trim(),
                      monthly_price_minor: Math.round(parseFloat(planPriceRupees || "0") * 100),
                      currency: "INR",
                      max_branches: parseInt(planBranches, 10) || 1,
                      max_tables: parseInt(planTables, 10) || 25,
                      max_employees: parseInt(planEmployees, 10) || 15,
                    },
                  });
                  setPlanCode("");
                  setPlanName("");
                  setPlanPriceRupees("");
                }, "Subscription plan created.");
              }}
              className="grid grid-cols-2 sm:grid-cols-7 gap-2 pt-2 border-t border-slate-100"
            >
              <input required value={planCode} onChange={(e) => setPlanCode(e.target.value.toUpperCase())} placeholder="Code" className="px-3 py-2 rounded-xl border border-slate-300 text-xs font-mono" />
              <input required value={planName} onChange={(e) => setPlanName(e.target.value)} placeholder="Plan Name" className="px-3 py-2 rounded-xl border border-slate-300 text-xs" />
              <input required type="number" min="0" step="1" value={planPriceRupees} onChange={(e) => setPlanPriceRupees(e.target.value)} placeholder="Price ₹/mo" className="px-3 py-2 rounded-xl border border-slate-300 text-xs font-mono" />
              <input required type="number" min="1" value={planBranches} onChange={(e) => setPlanBranches(e.target.value)} placeholder="Max Branches" className="px-3 py-2 rounded-xl border border-slate-300 text-xs font-mono" />
              <input required type="number" min="1" value={planTables} onChange={(e) => setPlanTables(e.target.value)} placeholder="Max Tables" className="px-3 py-2 rounded-xl border border-slate-300 text-xs font-mono" />
              <input required type="number" min="1" value={planEmployees} onChange={(e) => setPlanEmployees(e.target.value)} placeholder="Max Staff" className="px-3 py-2 rounded-xl border border-slate-300 text-xs font-mono" />
              <button disabled={busy} className="px-3 py-2 rounded-xl bg-slate-900 text-white text-xs font-bold inline-flex items-center justify-center gap-1">
                <Plus className="w-3.5 h-3.5" /> Add Plan
              </button>
            </form>
          </section>
        )}

        {/* Support Tickets */}
        <section className="bg-white rounded-2xl border border-slate-200 p-5 shadow-xs space-y-3">
          <h2 className="font-bold text-slate-900 flex items-center gap-2">
            <LifeBuoy className="w-4 h-4 text-teal-700" /> Support Tickets ({tickets.length})
          </h2>
          {tickets.length === 0 ? (
            <p className="text-sm text-slate-500 py-6 text-center">No support tickets logged.</p>
          ) : (
            <div className="divide-y divide-slate-100 text-sm">
              {tickets.map((tk) => (
                <div key={tk.id} className="py-3.5 flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <div className="font-bold text-slate-900">{tk.subject}</div>
                    {tk.description && <p className="text-xs text-slate-600 mt-0.5">{tk.description}</p>}
                    <div className="text-xs text-slate-500 mt-1">
                      {tk.tenant_name} · Priority: <strong>{tk.priority}</strong> · Status: <strong>{tk.status}</strong>
                    </div>
                  </div>
                  {tk.status !== "RESOLVED" && (
                    <div className="flex items-center gap-2">
                      <input
                        value={resolutionNotes[tk.id] || ""}
                        onChange={(e) => setResolutionNotes((m) => ({ ...m, [tk.id]: e.target.value }))}
                        placeholder="Resolution note..."
                        className="px-3 py-1.5 rounded-lg border border-slate-300 text-xs w-48"
                      />
                      <button
                        disabled={busy}
                        onClick={() =>
                          run(
                            () =>
                              apiRequest(API_V1, `/saas/support-tickets/${tk.id}`, {
                                method: "PATCH",
                                token: accessToken,
                                body: {
                                  status: "RESOLVED",
                                  resolution_note: resolutionNotes[tk.id] || "Resolved by DineOS Support",
                                },
                              }),
                            "Ticket marked resolved."
                          )
                        }
                        className="px-3 py-1.5 rounded-lg bg-teal-700 text-white text-xs font-bold"
                      >
                        Resolve
                      </button>
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </section>

        {/* Audit Trail */}
        {logs.length > 0 && (
          <section className="bg-white rounded-2xl border border-slate-200 p-5 shadow-xs space-y-3">
            <h2 className="font-bold text-slate-900 flex items-center gap-2">
              <ScrollText className="w-4 h-4 text-slate-600" /> Platform Immutable Audit Trail ({logs.length})
            </h2>
            <div className="space-y-1.5 text-xs font-mono text-slate-600 max-h-72 overflow-y-auto">
              {logs.map((l) => (
                <div key={l.id} className="p-2.5 rounded-xl bg-slate-50 border border-slate-100 flex flex-wrap justify-between gap-2">
                  <span>
                    <strong className="text-slate-900">{l.action}</strong> ({l.entity_type}) by{" "}
                    <span className="text-teal-700">{l.actor_role}</span>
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
