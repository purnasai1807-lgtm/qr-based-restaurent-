"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { apiRequest } from "@dineos/api-client";
import { formatMinorCurrency, TABLE_STATUS_META } from "@dineos/ui";
import {
  AlertTriangle,
  BarChart3,
  Boxes,
  Building2,
  CalendarClock,
  Camera,
  Check,
  Clock,
  Copy,
  Download,
  Heart,
  LayoutGrid,
  Link2,
  Loader2,
  Pencil,
  Plus,
  Power,
  QrCode,
  RefreshCw,
  Search,
  Settings,
  ShoppingBag,
  Star,
  Trash2,
  TrendingUp,
  UserPlus,
  Users,
  Utensils,
  X,
} from "lucide-react";
import { API_V1 } from "@/lib/config";
import { useAuth } from "@/lib/auth-context";
import { TopNav } from "@/components/TopNav";
import { PageSkeleton } from "@/components/Skeletons";
import { ScannableQrModal, resolveLiveQrBaseUrl } from "@/components/QrCodeModal";
import { InventoryTab } from "@/components/dashboard/InventoryTab";
import { CustomersTab } from "@/components/dashboard/CustomersTab";
import { SettingsTab } from "@/components/dashboard/SettingsTab";

type TabId =
  | "analytics"
  | "menu"
  | "floors"
  | "reservations"
  | "inventory"
  | "employees"
  | "customers"
  | "settings";

export default function DashboardPage() {
  const { accessToken, loading, hasPermission, user, refreshProfile } = useAuth();
  const router = useRouter();
  const [tab, setTab] = useState<TabId>("analytics");
  const [branches, setBranches] = useState<any[]>([]);
  const [branchesLoaded, setBranchesLoaded] = useState(false);
  const [branchId, setBranchId] = useState("");
  const [analyticsPeriod, setAnalyticsPeriod] = useState<"daily" | "weekly" | "monthly" | "all">("all");
  const [analytics, setAnalytics] = useState<any>(null);
  const [floorBoard, setFloorBoard] = useState<any>(null);
  const [reservations, setReservations] = useState<any[]>([]);
  const [waitlist, setWaitlist] = useState<any[]>([]);
  const [categories, setCategories] = useState<any[]>([]);
  const [menuItems, setMenuItems] = useState<any[]>([]);
  const [employees, setEmployees] = useState<any[]>([]);
  const [restaurant, setRestaurant] = useState<any>(null);
  const [qrBaseUrl, setQrBaseUrl] = useState("");
  const [activeQrModal, setActiveQrModal] = useState<{ code: string; name: string; floor: string; token: string } | null>(null);

  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  // Branch & Floor forms
  const [showNewBranch, setShowNewBranch] = useState(false);
  const [newBranchName, setNewBranchName] = useState("");
  const [newBranchCode, setNewBranchCode] = useState("");
  const [newBranchAddress, setNewBranchAddress] = useState("");
  const [newBranchPhone, setNewBranchPhone] = useState("");
  const [newFloorName, setNewFloorName] = useState("");
  const [bulkCount, setBulkCount] = useState("4");
  const [bulkCapacity, setBulkCapacity] = useState("4");

  // Reservations & Waitlist forms
  const [resGuest, setResGuest] = useState("");
  const [resPhone, setResPhone] = useState("");
  const [resParty, setResParty] = useState("2");
  const [resTime, setResTime] = useState("");
  const [wlName, setWlName] = useState("");
  const [wlPhone, setWlPhone] = useState("");
  const [wlParty, setWlParty] = useState("2");
  const [seatTableByWl, setSeatTableByWl] = useState<Record<string, string>>({});

  // Menu forms
  const [newCategoryName, setNewCategoryName] = useState("");
  const [menuCategoryFilter, setMenuCategoryFilter] = useState("ALL");
  const [menuSearch, setMenuSearch] = useState("");
  const [itemName, setItemName] = useState("");
  const [itemPrice, setItemPrice] = useState("");
  const [itemCatId, setItemCatId] = useState("");
  const [itemDiet, setItemDiet] = useState("VEG");
  const [itemPrepMins, setItemPrepMins] = useState("15");
  const [itemStation, setItemStation] = useState("MAIN");
  const [itemDesc, setItemDesc] = useState("");
  const [itemVariants, setItemVariants] = useState<Array<{ name: string; delta: string }>>([]);
  const [itemAddons, setItemAddons] = useState<Array<{ name: string; price: string }>>([]);
  const [editingItemId, setEditingItemId] = useState<string | null>(null);
  const [editItemName, setEditItemName] = useState("");
  const [editItemPrice, setEditItemPrice] = useState("");
  const [editItemDiet, setEditItemDiet] = useState("VEG");
  const [editItemDesc, setEditItemDesc] = useState("");

  // Employee & Shift forms
  const [empMode, setEmpMode] = useState<"invite" | "direct">("invite");
  const [empName, setEmpName] = useState("");
  const [empEmail, setEmpEmail] = useState("");
  const [empPass, setEmpPass] = useState("");
  const [empRole, setEmpRole] = useState("WAITER");
  const [latestInviteUrl, setLatestInviteUrl] = useState<string | null>(null);
  const [activeShiftId, setActiveShiftId] = useState<string | null>(null);

  const currency = restaurant?.currency || user?.restaurant?.currency || "INR";

  const handleChildFeedback = useCallback((nextMsg: string | null, nextErr: string | null) => {
    setMsg(nextMsg);
    setErr(nextErr);
  }, []);

  // Load branches ONCE per session (avoids redundant /branches & double tab fetches)
  const loadBranches = useCallback(async () => {
    if (!accessToken) return;
    try {
      const brs = await apiRequest<any[]>(API_V1, "/branches", { token: accessToken });
      setBranches(brs);
      if (brs.length) setBranchId((prev) => prev || brs[0].id);
    } catch (e: any) {
      setErr(e?.detail || "Failed to load branches.");
    } finally {
      setBranchesLoaded(true);
    }
  }, [accessToken]);

  useEffect(() => {
    if (!loading && !accessToken) {
      router.push("/login");
    } else if (accessToken) {
      loadBranches();
    }
  }, [loading, accessToken, router, loadBranches]);

  const loadTabData = useCallback(async () => {
    if (!accessToken || !branchesLoaded) return;
    const activeBranch = branchId;
    try {
      if (tab === "analytics" && hasPermission("analytics:read")) {
        const qs = new URLSearchParams({ period: analyticsPeriod });
        if (activeBranch) qs.set("branch_id", activeBranch);
        const a = await apiRequest<any>(API_V1, `/analytics/overview?${qs.toString()}`, { token: accessToken });
        setAnalytics(a);
      } else if (tab === "floors" && activeBranch && hasPermission("tables:read")) {
        const [fb, originInfo] = await Promise.all([
          apiRequest<any>(API_V1, `/branches/${activeBranch}/floor-board`, { token: accessToken }),
          apiRequest<{ public_app_url: string }>(API_V1, "/public/app-origin").catch(() => ({ public_app_url: "" })),
        ]);
        setFloorBoard(fb);
        setQrBaseUrl((prev) => prev || resolveLiveQrBaseUrl(originInfo.public_app_url));
      } else if (tab === "reservations" && activeBranch && hasPermission("reservations:read")) {
        const [rs, wl, fb] = await Promise.all([
          apiRequest<any[]>(API_V1, `/reservations?branch_id=${activeBranch}`, { token: accessToken }),
          hasPermission("waitlist:manage")
            ? apiRequest<any[]>(API_V1, `/waitlist?branch_id=${activeBranch}`, { token: accessToken })
            : Promise.resolve([]),
          hasPermission("tables:read")
            ? apiRequest<any>(API_V1, `/branches/${activeBranch}/floor-board`, { token: accessToken }).catch(() => null)
            : Promise.resolve(null),
        ]);
        setReservations(rs);
        setWaitlist(wl);
        if (fb) setFloorBoard(fb);
      } else if (tab === "menu" && hasPermission("menu:read")) {
        const [cats, items] = await Promise.all([
          apiRequest<any[]>(API_V1, "/menu/categories", { token: accessToken }),
          apiRequest<any[]>(API_V1, "/menu/items", { token: accessToken }),
        ]);
        setCategories(cats);
        setMenuItems(items);
        if (cats.length) setItemCatId((prev) => prev || cats[0].id);
      } else if (tab === "employees" && hasPermission("employees:read")) {
        const emps = await apiRequest<any[]>(API_V1, "/employees", { token: accessToken });
        setEmployees(emps);
      } else if (tab === "settings" && hasPermission("restaurant:read")) {
        const r = await apiRequest<any>(API_V1, "/restaurant", { token: accessToken });
        setRestaurant(r);
      }
    } catch (e: any) {
      setErr(e?.detail || "Failed to load data.");
    }
  }, [accessToken, branchesLoaded, branchId, tab, analyticsPeriod, hasPermission]);

  useEffect(() => {
    if (accessToken && branchesLoaded) {
      loadTabData();
    }
  }, [accessToken, branchesLoaded, loadTabData]);

  const run = async (fn: () => Promise<void>, success: string) => {
    setBusy(true);
    setErr(null);
    setMsg(null);
    try {
      await fn();
      await loadTabData();
      setMsg(success);
    } catch (e: any) {
      setErr(e?.detail || e?.message || "Action failed.");
    } finally {
      setBusy(false);
    }
  };

  const handleExportCsv = async () => {
    if (!accessToken) return;
    try {
      const res = await fetch(`${API_V1}/analytics/export.csv${branchId ? `?branch_id=${branchId}` : ""}`, {
        headers: { Authorization: `Bearer ${accessToken}` },
      });
      if (!res.ok) throw new Error("Failed to export sales CSV.");
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = "dineos_sales_report.csv";
      a.click();
      URL.revokeObjectURL(url);
      setMsg("Sales CSV exported.");
    } catch (e: any) {
      setErr(e?.message || "CSV export failed.");
    }
  };

  const handleDishPhotoUpload = async (itemId: string, itemLabel: string, file: File) => {
    if (!accessToken) return;
    setBusy(true);
    setErr(null);
    setMsg(null);
    try {
      const formData = new FormData();
      formData.append("file", file);
      const res = await fetch(`${API_V1}/menu/items/${itemId}/photo`, {
        method: "POST",
        headers: { Authorization: `Bearer ${accessToken}` },
        body: formData,
      });
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        throw new Error(body.detail || "Photo upload failed.");
      }
      await loadTabData();
      setMsg(`Photo uploaded for "${itemLabel}". Guests will see it live on the QR menu.`);
    } catch (e: any) {
      setErr(e?.message || "Photo upload failed.");
    } finally {
      setBusy(false);
    }
  };

  const copyText = async (text: string, label: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setMsg(`${label} copied to clipboard.`);
    } catch {
      setMsg(`${label}: ${text}`);
    }
  };

  const availableTables = useMemo(() => {
    const list: any[] = [];
    for (const f of floorBoard?.floors || []) {
      for (const t of f.tables || []) {
        if (t.status === "AVAILABLE") list.push(t);
      }
    }
    return list;
  }, [floorBoard]);

  const allTabs: Array<{ id: TabId; label: string; icon: any; show: boolean }> = [
    { id: "analytics", label: "Business Overview", icon: BarChart3, show: hasPermission("analytics:read") },
    { id: "menu", label: "Menu & Prices", icon: Utensils, show: hasPermission("menu:read") },
    { id: "floors", label: "Floors & QR Tables", icon: LayoutGrid, show: hasPermission("tables:read") },
    { id: "reservations", label: "Reservations & Waitlist", icon: CalendarClock, show: hasPermission("reservations:read") },
    { id: "inventory", label: "Inventory & Stock", icon: Boxes, show: hasPermission("inventory:read") },
    { id: "employees", label: "Team & Staff", icon: Users, show: hasPermission("employees:read") },
    {
      id: "customers",
      label: "Customers & Promos",
      icon: Heart,
      show: hasPermission("customers:read") || hasPermission("feedback:read") || hasPermission("promotions:manage"),
    },
    { id: "settings", label: "Settings, GST & Plan", icon: Settings, show: hasPermission("restaurant:write") },
  ];
  const tabs = allTabs.filter((t) => t.show);

  useEffect(() => {
    if (!loading && tabs.length > 0 && !tabs.some((t) => t.id === tab)) {
      setTab(tabs[0].id);
    }
  }, [loading, tabs, tab]);

  if (loading) {
    return (
      <div className="min-h-screen bg-[#faf9f6]">
        <TopNav />
        <PageSkeleton cards={4} />
      </div>
    );
  }

  const publicOrigin = typeof window !== "undefined" ? (qrBaseUrl || window.location.origin).replace(/\/$/, "") : "";
  const reservationShareUrl = branchId ? `${publicOrigin}/reserve/${branchId}` : "";

  return (
    <div className="min-h-screen bg-[#faf9f6]">
      <div className="no-print">
        <TopNav />
      </div>
      <div className="max-w-7xl mx-auto px-4 sm:px-6 py-6 flex flex-col lg:flex-row gap-6">
        {/* Role-scoped Sidebar */}
        <aside className="lg:w-64 shrink-0 space-y-3 no-print">
          {branches.length > 0 && (
            <div className="bg-white rounded-2xl border border-slate-200 p-3.5 shadow-xs space-y-2">
              <div className="flex items-center justify-between">
                <label className="text-[11px] font-bold uppercase tracking-wider text-slate-500">Active Branch</label>
                {hasPermission("branches:write") && (
                  <button
                    type="button"
                    onClick={() => {
                      setTab("floors");
                      setShowNewBranch(true);
                    }}
                    className="text-[11px] font-bold text-teal-700 hover:underline"
                  >
                    + New
                  </button>
                )}
              </div>
              <select
                value={branchId}
                onChange={(e) => setBranchId(e.target.value)}
                className="w-full px-3 py-2 rounded-xl border border-slate-200 text-sm font-semibold bg-slate-50 text-slate-900"
              >
                {branches.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name}
                  </option>
                ))}
              </select>
            </div>
          )}

          <nav className="bg-white rounded-2xl border border-slate-200 p-2 shadow-xs space-y-1">
            {tabs.map((item) => {
              const Icon = item.icon;
              const active = tab === item.id;
              return (
                <button
                  key={item.id}
                  onClick={() => {
                    setTab(item.id);
                    setMsg(null);
                    setErr(null);
                  }}
                  className={`w-full flex items-center gap-2.5 px-3 py-2.5 rounded-xl text-sm font-semibold transition ${
                    active ? "bg-teal-700 text-white shadow-xs" : "text-slate-700 hover:bg-slate-100"
                  }`}
                >
                  <Icon className="w-4 h-4 shrink-0" />
                  <span className="truncate">{item.label}</span>
                </button>
              );
            })}
          </nav>
        </aside>

        {/* Main Workspace */}
        <main className="flex-1 min-w-0 space-y-5">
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

          {/* ANALYTICS */}
          {tab === "analytics" && analytics && (
            <div className="space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h1 className="text-2xl font-extrabold text-slate-900 tracking-tight">Business Overview</h1>
                  <p className="text-xs text-slate-500 mt-0.5">
                    100% live operational numbers computed directly from your real bills, orders, tables, and stock.
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <div className="inline-flex rounded-xl bg-white border border-slate-200 p-1 shadow-xs">
                    {(
                      [
                        { id: "daily", label: "Today" },
                        { id: "weekly", label: "7 Days" },
                        { id: "monthly", label: "30 Days" },
                        { id: "all", label: "All Time" },
                      ] as const
                    ).map((p) => (
                      <button
                        key={p.id}
                        onClick={() => setAnalyticsPeriod(p.id)}
                        className={`px-3 py-1.5 rounded-lg text-xs font-bold transition ${
                          analyticsPeriod === p.id ? "bg-slate-900 text-white" : "text-slate-600 hover:text-slate-900"
                        }`}
                      >
                        {p.label}
                      </button>
                    ))}
                  </div>
                  <button
                    onClick={handleExportCsv}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-slate-300 bg-white text-xs font-bold text-slate-700 hover:bg-slate-50"
                  >
                    <Download className="w-3.5 h-3.5" /> Export CSV
                  </button>
                </div>
              </div>

              {/* Primary KPIs */}
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                <div className="bg-white rounded-3xl border border-stone-200/90 p-5 shadow-xs hover:shadow-md transition">
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] font-bold text-slate-500 uppercase tracking-wider">Settled Sales</span>
                    <span className="w-8 h-8 rounded-xl bg-teal-50 text-teal-700 flex items-center justify-center">
                      <TrendingUp className="w-4 h-4" />
                    </span>
                  </div>
                  <div className="text-2xl font-black font-mono text-slate-900 mt-2">
                    {formatMinorCurrency(analytics.kpis.total_sales_minor, currency)}
                  </div>
                  <p className="text-xs text-slate-500 mt-2 leading-relaxed">{analytics.kpis.total_sales_summary}</p>
                </div>
                <div className="bg-white rounded-3xl border border-stone-200/90 p-5 shadow-xs hover:shadow-md transition">
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] font-bold text-slate-500 uppercase tracking-wider">Orders &amp; Avg Spend</span>
                    <span className="w-8 h-8 rounded-xl bg-amber-50 text-amber-700 flex items-center justify-center">
                      <ShoppingBag className="w-4 h-4" />
                    </span>
                  </div>
                  <div className="text-2xl font-black font-mono text-slate-900 mt-2">
                    {analytics.kpis.total_orders}
                  </div>
                  <p className="text-xs text-slate-500 mt-2 leading-relaxed">{analytics.kpis.average_order_value_summary}</p>
                </div>
                <div className="bg-white rounded-3xl border border-stone-200/90 p-5 shadow-xs hover:shadow-md transition">
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] font-bold text-slate-500 uppercase tracking-wider">Table Utilization</span>
                    <span className="w-8 h-8 rounded-xl bg-sky-50 text-sky-700 flex items-center justify-center">
                      <LayoutGrid className="w-4 h-4" />
                    </span>
                  </div>
                  <div className="text-2xl font-black font-mono text-slate-900 mt-2">
                    {analytics.kpis.active_tables} / {analytics.kpis.total_tables}
                  </div>
                  <p className="text-xs text-slate-500 mt-2 leading-relaxed">
                    {analytics.kpis.table_utilization_percent}% of active tables currently seated.
                  </p>
                </div>
                <div className="bg-white rounded-3xl border border-stone-200/90 p-5 shadow-xs hover:shadow-md transition">
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] font-bold text-slate-500 uppercase tracking-wider">Avg Kitchen Speed</span>
                    <span className="w-8 h-8 rounded-xl bg-emerald-50 text-emerald-700 flex items-center justify-center">
                      <Clock className="w-4 h-4" />
                    </span>
                  </div>
                  <div className="text-2xl font-black font-mono text-slate-900 mt-2">
                    {analytics.kpis.average_prep_time_minutes !== null ? `${analytics.kpis.average_prep_time_minutes}m` : "—"}
                  </div>
                  <p className="text-xs text-slate-500 mt-2 leading-relaxed">{analytics.kpis.average_prep_time_summary}</p>
                </div>
              </div>

              {/* Operational Quality Row */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-xs flex items-center justify-between">
                  <div>
                    <div className="text-xs text-slate-500 font-medium">Payment Success Rate</div>
                    <div className="text-lg font-extrabold font-mono text-slate-900 mt-0.5">
                      {analytics.kpis.payment_success_rate_percent !== null
                        ? `${analytics.kpis.payment_success_rate_percent}%`
                        : "—"}
                    </div>
                  </div>
                  <span className="text-[11px] text-slate-400">Real captures</span>
                </div>
                <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-xs flex items-center justify-between">
                  <div>
                    <div className="text-xs text-slate-500 font-medium">Order Cancellation Rate</div>
                    <div className="text-lg font-extrabold font-mono text-slate-900 mt-0.5">
                      {analytics.kpis.cancellation_rate_percent}%
                    </div>
                  </div>
                  <span className="text-[11px] text-slate-400">Cancelled / rejected</span>
                </div>
                <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-xs flex items-center justify-between">
                  <div>
                    <div className="text-xs text-slate-500 font-medium">Guest Rating</div>
                    <div className="text-lg font-extrabold font-mono text-slate-900 mt-0.5 flex items-center gap-1.5">
                      {analytics.kpis.average_customer_rating !== null ? (
                        <>
                          <Star className="w-4 h-4 text-amber-500 fill-amber-400" />
                          {analytics.kpis.average_customer_rating} / 5
                        </>
                      ) : (
                        "—"
                      )}
                    </div>
                  </div>
                  <span className="text-[11px] text-slate-400">{analytics.kpis.feedback_count} review(s)</span>
                </div>
              </div>

              {/* Top Dishes & Revenue by Branch */}
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
                <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-xs space-y-3">
                  <h2 className="font-bold text-slate-900">Top-Selling Dishes</h2>
                  {analytics.top_selling_items.length === 0 ? (
                    <p className="text-sm text-slate-500 py-8 text-center">
                      No orders placed in this period. Top-selling dishes appear automatically once diners order.
                    </p>
                  ) : (
                    <div className="space-y-3">
                      {(() => {
                        const maxRev = Math.max(...analytics.top_selling_items.map((x: any) => x.revenue_minor), 1);
                        return analytics.top_selling_items.map((it: any) => (
                          <div key={it.item_name} className="space-y-1">
                            <div className="flex items-center justify-between text-xs">
                              <span className="font-bold text-slate-900">{it.item_name}</span>
                              <span className="text-slate-600 font-mono">
                                {it.quantity_sold} sold · <strong className="text-slate-900">{formatMinorCurrency(it.revenue_minor, currency)}</strong>
                              </span>
                            </div>
                            <div className="h-2 rounded-full bg-slate-100 overflow-hidden">
                              <div
                                className="h-full bg-teal-600 rounded-full"
                                style={{ width: `${Math.max(4, Math.round((it.revenue_minor / maxRev) * 100))}%` }}
                              />
                            </div>
                          </div>
                        ));
                      })()}
                    </div>
                  )}
                </div>

                <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-xs space-y-3">
                  <h2 className="font-bold text-slate-900">Revenue by Branch</h2>
                  {analytics.revenue_by_branch.length === 0 ? (
                    <p className="text-sm text-slate-500 py-8 text-center">Create a branch to track branch performance.</p>
                  ) : (
                    <div className="space-y-3">
                      {(() => {
                        const maxRev = Math.max(...analytics.revenue_by_branch.map((x: any) => x.revenue_minor), 1);
                        return analytics.revenue_by_branch.map((br: any) => (
                          <div key={br.branch_id} className="space-y-1">
                            <div className="flex items-center justify-between text-xs">
                              <span className="font-bold text-slate-900">{br.branch_name}</span>
                              <span className="text-slate-600 font-mono">
                                {br.orders_count} orders · <strong className="text-slate-900">{formatMinorCurrency(br.revenue_minor, currency)}</strong>
                              </span>
                            </div>
                            <div className="h-2 rounded-full bg-slate-100 overflow-hidden">
                              <div
                                className="h-full bg-amber-500 rounded-full"
                                style={{
                                  width: br.revenue_minor > 0 ? `${Math.max(4, Math.round((br.revenue_minor / maxRev) * 100))}%` : "0%",
                                }}
                              />
                            </div>
                          </div>
                        ));
                      })()}
                    </div>
                  )}
                </div>
              </div>

              {/* Real Low-Stock Alerts */}
              {analytics.low_stock_items?.length > 0 && (
                <div className="bg-rose-50/70 rounded-2xl border border-rose-200 p-4 space-y-2">
                  <div className="text-xs font-bold text-rose-800 flex items-center gap-1.5">
                    <AlertTriangle className="w-4 h-4" /> Low Stock Alerts ({analytics.low_stock_items.length})
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {analytics.low_stock_items.map((ls: any) => (
                      <span
                        key={ls.id}
                        className="px-3 py-1 rounded-xl bg-white border border-rose-200 text-xs text-rose-800 font-medium"
                      >
                        <strong>{ls.name}</strong>: {ls.current_stock} {ls.unit} left (min {ls.low_stock_threshold})
                      </span>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* MENU & PRICES */}
          {tab === "menu" && (
            <div className="space-y-5">
              <div>
                <h1 className="text-2xl font-extrabold text-slate-900 tracking-tight">
                  Menu &amp; Price Management ({menuItems.length} dishes)
                </h1>
                <p className="text-xs text-slate-500 mt-0.5">
                  Managers &amp; Admins can create categories, add dishes with prices, variants &amp; add-ons, upload photos, and toggle availability live.
                </p>
              </div>

              {hasPermission("menu:write") ? (
                <div className="space-y-4">
                  {/* Add Category */}
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      if (!newCategoryName.trim()) return;
                      run(async () => {
                        const created = await apiRequest<any>(API_V1, "/menu/categories", {
                          method: "POST",
                          token: accessToken,
                          body: { name: newCategoryName.trim(), sort_order: categories.length + 1 },
                        });
                        setItemCatId(created.id);
                        setNewCategoryName("");
                      }, "Menu category added.");
                    }}
                    className="bg-white rounded-2xl border border-slate-200 p-4 shadow-xs flex flex-wrap items-center gap-3"
                  >
                    <input
                      required
                      value={newCategoryName}
                      onChange={(e) => setNewCategoryName(e.target.value)}
                      placeholder="New category name (e.g. Starters, Main Course, Beverages)..."
                      className="flex-1 min-w-[220px] px-3 py-2 rounded-xl border border-slate-300 text-sm"
                    />
                    <button disabled={busy} className="px-4 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold inline-flex items-center gap-1.5">
                      <Plus className="w-4 h-4" /> Add Category
                    </button>
                  </form>

                  {/* Add Dish & Price Form with Optional Variants & Add-ons */}
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      const priceNum = parseFloat(itemPrice || "0");
                      if (Number.isNaN(priceNum) || priceNum < 0) {
                        setErr("Enter a valid dish price.");
                        return;
                      }
                      run(async () => {
                        let cid = itemCatId;
                        if (!cid) {
                          const c = await apiRequest<any>(API_V1, "/menu/categories", {
                            method: "POST",
                            token: accessToken,
                            body: { name: "Main Course" },
                          });
                          cid = c.id;
                          setItemCatId(cid);
                        }
                        await apiRequest(API_V1, "/menu/items", {
                          method: "POST",
                          token: accessToken,
                          body: {
                            category_id: cid,
                            name: itemName.trim(),
                            description: itemDesc.trim() || undefined,
                            base_price_minor: Math.round(priceNum * 100),
                            dietary_type: itemDiet,
                            prep_time_minutes: parseInt(itemPrepMins, 10) || 15,
                            kitchen_station: itemStation,
                            variants: itemVariants
                              .filter((v) => v.name.trim())
                              .map((v, idx) => ({
                                name: v.name.trim(),
                                price_delta_minor: Math.round(parseFloat(v.delta || "0") * 100),
                                is_default: idx === 0,
                              })),
                            addons: itemAddons
                              .filter((a) => a.name.trim())
                              .map((a) => ({
                                name: a.name.trim(),
                                price_minor: Math.round(parseFloat(a.price || "0") * 100),
                              })),
                          },
                        });
                        setItemName("");
                        setItemPrice("");
                        setItemDesc("");
                        setItemVariants([]);
                        setItemAddons([]);
                      }, "Dish and price added to the live QR menu!");
                    }}
                    className="bg-white rounded-2xl border border-slate-200 p-5 shadow-xs space-y-3"
                  >
                    <h2 className="font-bold text-sm text-slate-900">Add New Menu Item &amp; Price</h2>
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                      <select
                        value={itemCatId}
                        onChange={(e) => setItemCatId(e.target.value)}
                        aria-label="Category"
                        className="px-3 py-2 rounded-xl border border-slate-300 text-sm bg-white"
                      >
                        {categories.map((c) => (
                          <option key={c.id} value={c.id}>{c.name}</option>
                        ))}
                        {categories.length === 0 && <option value="">Main Course (auto-created)</option>}
                      </select>
                      <input
                        required
                        value={itemName}
                        onChange={(e) => setItemName(e.target.value)}
                        placeholder="Dish Name"
                        className="px-3 py-2 rounded-xl border border-slate-300 text-sm"
                      />
                      <input
                        required
                        type="number"
                        step="0.01"
                        min="0"
                        value={itemPrice}
                        onChange={(e) => setItemPrice(e.target.value)}
                        placeholder="Base price ₹"
                        className="px-3 py-2 rounded-xl border border-slate-300 text-sm font-mono"
                      />
                      <select
                        value={itemDiet}
                        onChange={(e) => setItemDiet(e.target.value)}
                        aria-label="Dietary Type"
                        className="px-3 py-2 rounded-xl border border-slate-300 text-sm bg-white"
                      >
                        <option value="VEG">Veg</option>
                        <option value="NON_VEG">Non-Veg</option>
                        <option value="EGGETARIAN">Eggetarian</option>
                        <option value="VEGAN">Vegan</option>
                      </select>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
                      <input
                        value={itemDesc}
                        onChange={(e) => setItemDesc(e.target.value)}
                        placeholder="Short description / allergens (optional)"
                        className="sm:col-span-2 px-3 py-2 rounded-xl border border-slate-300 text-sm"
                      />
                      <select
                        value={itemStation}
                        onChange={(e) => setItemStation(e.target.value)}
                        className="px-3 py-2 rounded-xl border border-slate-300 text-sm bg-white"
                      >
                        <option value="MAIN">Station: MAIN</option>
                        <option value="TANDOOR">Station: TANDOOR</option>
                        <option value="GRILL">Station: GRILL</option>
                        <option value="BAR">Station: BAR</option>
                        <option value="DESSERT">Station: DESSERT</option>
                      </select>
                      <input
                        type="number"
                        min="1"
                        max="180"
                        value={itemPrepMins}
                        onChange={(e) => setItemPrepMins(e.target.value)}
                        placeholder="Prep mins"
                        className="px-3 py-2 rounded-xl border border-slate-300 text-sm font-mono"
                      />
                    </div>

                    {/* Optional Variants & Add-ons */}
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                      <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 space-y-2">
                        <div className="flex items-center justify-between">
                          <span className="text-[11px] font-bold text-slate-600 uppercase">Portion Variants (Optional)</span>
                          <button
                            type="button"
                            onClick={() => setItemVariants((v) => [...v, { name: "", delta: "0" }])}
                            className="text-[11px] font-bold text-teal-700 hover:underline"
                          >
                            + Add Variant
                          </button>
                        </div>
                        {itemVariants.map((v, i) => (
                          <div key={i} className="flex gap-1.5">
                            <input
                              value={v.name}
                              onChange={(e) =>
                                setItemVariants((arr) => arr.map((x, idx) => (idx === i ? { ...x, name: e.target.value } : x)))
                              }
                              placeholder="e.g. Half / Full"
                              className="flex-1 px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white text-xs"
                            />
                            <input
                              type="number"
                              step="0.01"
                              value={v.delta}
                              onChange={(e) =>
                                setItemVariants((arr) => arr.map((x, idx) => (idx === i ? { ...x, delta: e.target.value } : x)))
                              }
                              placeholder="+₹ delta"
                              className="w-24 px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white text-xs font-mono"
                            />
                            <button
                              type="button"
                              onClick={() => setItemVariants((arr) => arr.filter((_, idx) => idx !== i))}
                              className="text-slate-400 hover:text-rose-600 px-1"
                            >
                              <X className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        ))}
                      </div>

                      <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 space-y-2">
                        <div className="flex items-center justify-between">
                          <span className="text-[11px] font-bold text-slate-600 uppercase">Paid Add-ons (Optional)</span>
                          <button
                            type="button"
                            onClick={() => setItemAddons((a) => [...a, { name: "", price: "0" }])}
                            className="text-[11px] font-bold text-teal-700 hover:underline"
                          >
                            + Add Add-on
                          </button>
                        </div>
                        {itemAddons.map((a, i) => (
                          <div key={i} className="flex gap-1.5">
                            <input
                              value={a.name}
                              onChange={(e) =>
                                setItemAddons((arr) => arr.map((x, idx) => (idx === i ? { ...x, name: e.target.value } : x)))
                              }
                              placeholder="e.g. Extra Cheese"
                              className="flex-1 px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white text-xs"
                            />
                            <input
                              type="number"
                              step="0.01"
                              min="0"
                              value={a.price}
                              onChange={(e) =>
                                setItemAddons((arr) => arr.map((x, idx) => (idx === i ? { ...x, price: e.target.value } : x)))
                              }
                              placeholder="₹ price"
                              className="w-24 px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white text-xs font-mono"
                            />
                            <button
                              type="button"
                              onClick={() => setItemAddons((arr) => arr.filter((_, idx) => idx !== i))}
                              className="text-slate-400 hover:text-rose-600 px-1"
                            >
                              <X className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        ))}
                      </div>
                    </div>

                    <button
                      disabled={busy}
                      className="px-5 py-2.5 rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-sm font-bold"
                    >
                      + Add Dish to Live Menu
                    </button>
                  </form>
                </div>
              ) : (
                <div className="p-3.5 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 text-xs">
                  View-only mode: only Restaurant Owners, Admins, and Managers can add or update menu items and prices.
                </div>
              )}

              {/* Category Filter Pills + Delete Category */}
              {categories.length > 0 && (
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setMenuCategoryFilter("ALL")}
                    className={`px-3 py-1.5 rounded-full text-xs font-bold border ${
                      menuCategoryFilter === "ALL" ? "bg-slate-900 text-white border-slate-900" : "bg-white text-slate-700 border-slate-200"
                    }`}
                  >
                    All ({menuItems.length})
                  </button>
                  {categories.map((c) => (
                    <div key={c.id} className="inline-flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => setMenuCategoryFilter(c.id)}
                        className={`px-3 py-1.5 rounded-full text-xs font-bold border ${
                          menuCategoryFilter === c.id ? "bg-slate-900 text-white border-slate-900" : "bg-white text-slate-700 border-slate-200"
                        }`}
                      >
                        {c.name} ({menuItems.filter((i) => i.category_id === c.id).length})
                      </button>
                      {hasPermission("menu:write") && menuCategoryFilter === c.id && (
                        <button
                          type="button"
                          title={`Delete category ${c.name}`}
                          onClick={() => {
                            if (!window.confirm(`Delete category "${c.name}"?`)) return;
                            run(async () => {
                              await apiRequest(API_V1, `/menu/categories/${c.id}`, { method: "DELETE", token: accessToken });
                              setMenuCategoryFilter("ALL");
                            }, `Category "${c.name}" removed.`);
                          }}
                          className="p-1.5 rounded-full bg-rose-50 text-rose-600 hover:bg-rose-100"
                        >
                          <Trash2 className="w-3 h-3" />
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              )}

              {/* Menu Search Bar */}
              <div className="flex items-center gap-2 bg-white rounded-2xl border border-stone-200 px-3.5 py-2.5 shadow-xs">
                <Search className="w-4 h-4 text-slate-400 shrink-0" />
                <input
                  value={menuSearch}
                  onChange={(e) => setMenuSearch(e.target.value)}
                  placeholder="Quick search dishes by name or description..."
                  className="flex-1 text-sm outline-none bg-transparent text-slate-800 placeholder:text-slate-400"
                />
                {menuSearch && (
                  <button type="button" onClick={() => setMenuSearch("")} className="text-slate-400 hover:text-slate-700">
                    <X className="w-4 h-4" />
                  </button>
                )}
              </div>

              {/* Menu Items List with Photo Upload & Inline Editor */}
              <div className="bg-white rounded-2xl border border-slate-200 divide-y divide-slate-100 shadow-xs">
                {menuItems.filter((it) => {
                  const matchCat = menuCategoryFilter === "ALL" || it.category_id === menuCategoryFilter;
                  const q = menuSearch.trim().toLowerCase();
                  const matchQ = !q || it.name.toLowerCase().includes(q) || (it.description || "").toLowerCase().includes(q);
                  return matchCat && matchQ;
                }).length === 0 ? (
                  <p className="p-10 text-center text-sm text-slate-500">No matching dishes found.</p>
                ) : (
                  menuItems
                    .filter((it) => {
                      const matchCat = menuCategoryFilter === "ALL" || it.category_id === menuCategoryFilter;
                      const q = menuSearch.trim().toLowerCase();
                      const matchQ = !q || it.name.toLowerCase().includes(q) || (it.description || "").toLowerCase().includes(q);
                      return matchCat && matchQ;
                    })
                    .map((it) => {
                      const catName = categories.find((c) => c.id === it.category_id)?.name || "";
                      const isEditing = editingItemId === it.id;
                      return (
                        <div key={it.id} className="p-4 space-y-3">
                          {isEditing ? (
                            <form
                              onSubmit={(e) => {
                                e.preventDefault();
                                run(async () => {
                                  await apiRequest(API_V1, `/menu/items/${it.id}`, {
                                    method: "PATCH",
                                    token: accessToken,
                                    body: {
                                      name: editItemName.trim(),
                                      base_price_minor: Math.round(parseFloat(editItemPrice || "0") * 100),
                                      dietary_type: editItemDiet,
                                      description: editItemDesc.trim() || null,
                                    },
                                  });
                                  setEditingItemId(null);
                                }, `Updated "${editItemName.trim()}" and price live.`);
                              }}
                              className="grid grid-cols-1 sm:grid-cols-5 gap-2 items-center"
                            >
                              <input required value={editItemName} onChange={(e) => setEditItemName(e.target.value)} className="px-3 py-1.5 rounded-lg border border-slate-300 text-sm" placeholder="Dish Name" />
                              <input required type="number" step="0.01" min="0" value={editItemPrice} onChange={(e) => setEditItemPrice(e.target.value)} className="px-3 py-1.5 rounded-lg border border-slate-300 text-sm font-mono" placeholder="Price (₹)" />
                              <select value={editItemDiet} onChange={(e) => setEditItemDiet(e.target.value)} className="px-3 py-1.5 rounded-lg border border-slate-300 text-sm bg-white">
                                <option value="VEG">Veg</option>
                                <option value="NON_VEG">Non-Veg</option>
                                <option value="EGGETARIAN">Eggetarian</option>
                                <option value="VEGAN">Vegan</option>
                              </select>
                              <input value={editItemDesc} onChange={(e) => setEditItemDesc(e.target.value)} className="px-3 py-1.5 rounded-lg border border-slate-300 text-sm" placeholder="Description" />
                              <div className="flex gap-1.5">
                                <button disabled={busy} className="flex-1 py-1.5 rounded-lg bg-teal-700 text-white text-xs font-bold">Save</button>
                                <button type="button" onClick={() => setEditingItemId(null)} className="px-2.5 py-1.5 rounded-lg border border-slate-300 text-xs font-semibold">Cancel</button>
                              </div>
                            </form>
                          ) : (
                            <div className="flex flex-wrap items-center justify-between gap-3">
                              <div className="flex items-center gap-3.5 min-w-0">
                                {it.image_url ? (
                                  <img
                                    src={it.image_url}
                                    alt={it.name}
                                    className="w-14 h-14 rounded-xl object-cover border border-slate-200 shrink-0"
                                  />
                                ) : (
                                  <div className="w-14 h-14 rounded-xl bg-slate-100 border border-dashed border-slate-300 flex items-center justify-center text-slate-400 shrink-0">
                                    <Utensils className="w-5 h-5" />
                                  </div>
                                )}
                                <div className="min-w-0">
                                  <div className="flex flex-wrap items-center gap-2">
                                    <span
                                      className={`w-2.5 h-2.5 rounded-full shrink-0 ${
                                        it.dietary_type === "NON_VEG" ? "bg-rose-600" : "bg-emerald-600"
                                      }`}
                                    />
                                    <span className="font-bold text-slate-900 text-sm">{it.name}</span>
                                    {catName && (
                                      <span className="text-[11px] px-2 py-0.5 rounded-full bg-slate-100 text-slate-600 font-medium">
                                        {catName}
                                      </span>
                                    )}
                                  </div>
                                  {it.description && <p className="text-xs text-slate-500 mt-0.5 line-clamp-1">{it.description}</p>}
                                  <div className="text-xs text-slate-600 mt-1 flex flex-wrap gap-x-2">
                                    <strong className="text-slate-900 text-sm font-mono">
                                      {formatMinorCurrency(it.base_price_minor, currency)}
                                    </strong>
                                    <span>· ~{it.prep_time_minutes}m · {it.kitchen_station}</span>
                                    {it.variants?.length > 0 && <span className="text-teal-700">· {it.variants.length} variant(s)</span>}
                                    {it.addons?.length > 0 && <span className="text-amber-700">· {it.addons.length} add-on(s)</span>}
                                  </div>
                                </div>
                              </div>

                              <div className="flex flex-wrap items-center gap-2">
                                {hasPermission("menu:write") && (
                                  <>
                                    <label className="px-2.5 py-1.5 rounded-lg border border-slate-300 hover:bg-slate-50 text-slate-700 text-xs font-semibold inline-flex items-center gap-1 cursor-pointer">
                                      <Camera className="w-3.5 h-3.5" /> Photo
                                      <input
                                        type="file"
                                        accept="image/png,image/jpeg,image/webp"
                                        className="hidden"
                                        onChange={(e) => {
                                          const f = e.target.files?.[0];
                                          if (f) handleDishPhotoUpload(it.id, it.name, f);
                                        }}
                                      />
                                    </label>
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setEditingItemId(it.id);
                                        setEditItemName(it.name);
                                        setEditItemPrice((it.base_price_minor / 100).toFixed(2));
                                        setEditItemDiet(it.dietary_type);
                                        setEditItemDesc(it.description || "");
                                      }}
                                      className="px-2.5 py-1.5 rounded-lg border border-slate-300 hover:bg-slate-50 text-slate-700 text-xs font-semibold inline-flex items-center gap-1"
                                    >
                                      <Pencil className="w-3.5 h-3.5" /> Edit
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => {
                                        if (!window.confirm(`Remove "${it.name}" from the menu?`)) return;
                                        run(
                                          () => apiRequest(API_V1, `/menu/items/${it.id}`, { method: "DELETE", token: accessToken }),
                                          `"${it.name}" removed from menu.`
                                        );
                                      }}
                                      className="p-1.5 rounded-lg border border-rose-200 hover:bg-rose-50 text-rose-600"
                                      title="Remove item"
                                    >
                                      <Trash2 className="w-3.5 h-3.5" />
                                    </button>
                                  </>
                                )}
                                <button
                                  type="button"
                                  onClick={() =>
                                    run(
                                      () =>
                                        apiRequest(API_V1, `/menu/items/${it.id}/availability`, {
                                          method: "PATCH",
                                          token: accessToken,
                                          body: { is_available: !it.is_available },
                                        }),
                                      `${it.name} marked ${it.is_available ? "out of stock" : "available"}.`
                                    )
                                  }
                                  className={`px-3 py-1.5 rounded-full text-xs font-bold ${
                                    it.is_available ? "bg-emerald-100 text-emerald-800" : "bg-rose-100 text-rose-800"
                                  }`}
                                >
                                  {it.is_available ? "Available" : "Out of Stock"}
                                </button>
                              </div>
                            </div>
                          )}
                        </div>
                      );
                    })
                )}
              </div>
            </div>
          )}

          {/* FLOORS & TABLES */}
          {tab === "floors" && (
            <div className="space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h1 className="text-2xl font-extrabold text-slate-900 tracking-tight">Floors, Tables &amp; Real Scannable QR Codes</h1>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Scan any table&apos;s QR with a real smartphone camera, regenerate compromised QR codes, or print tabletop stands.
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2 no-print">
                  {reservationShareUrl && (
                    <button
                      type="button"
                      onClick={() => copyText(reservationShareUrl, "Public Table Booking Link")}
                      className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-teal-200 bg-teal-50 text-teal-800 text-xs font-bold hover:bg-teal-100"
                    >
                      <Link2 className="w-3.5 h-3.5" /> Copy Booking Link
                    </button>
                  )}
                  <input
                    value={qrBaseUrl}
                    onChange={(e) => setQrBaseUrl(e.target.value)}
                    placeholder="https://your-domain.com"
                    className="px-3 py-2 rounded-xl border border-slate-300 text-xs font-mono bg-white w-56"
                    title="Public Base URL encoded into every table QR code"
                  />
                  <button
                    type="button"
                    onClick={() => window.print()}
                    className="px-3.5 py-2 rounded-xl border border-slate-300 bg-white text-slate-800 text-xs font-bold hover:bg-slate-50"
                  >
                    Print QR Sheet
                  </button>
                </div>
              </div>

              {/* Create New Branch Drawer */}
              {showNewBranch && hasPermission("branches:write") && (
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    run(async () => {
                      const created = await apiRequest<any>(API_V1, "/branches", {
                        method: "POST",
                        token: accessToken,
                        body: {
                          name: newBranchName.trim(),
                          code: newBranchCode.trim().toUpperCase(),
                          address: newBranchAddress.trim() || undefined,
                          phone: newBranchPhone.trim() || undefined,
                        },
                      });
                      setBranchId(created.id);
                      await loadBranches();
                      setNewBranchName("");
                      setNewBranchCode("");
                      setNewBranchAddress("");
                      setNewBranchPhone("");
                      setShowNewBranch(false);
                    }, "New branch created and selected.");
                  }}
                  className="bg-teal-50/70 rounded-2xl border border-teal-200 p-4 space-y-3 no-print"
                >
                  <div className="flex items-center justify-between">
                    <div className="text-sm font-bold text-slate-900 flex items-center gap-1.5">
                      <Building2 className="w-4 h-4 text-teal-700" /> Add New Restaurant Branch
                    </div>
                    <button type="button" onClick={() => setShowNewBranch(false)} className="text-xs text-slate-500">Close</button>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-4 gap-2.5">
                    <input required value={newBranchName} onChange={(e) => setNewBranchName(e.target.value)} placeholder="Branch Name (e.g. Indiranagar)" className="px-3 py-2 rounded-xl border border-slate-300 bg-white text-xs" />
                    <input required value={newBranchCode} onChange={(e) => setNewBranchCode(e.target.value.toUpperCase())} placeholder="Code (e.g. IND)" className="px-3 py-2 rounded-xl border border-slate-300 bg-white text-xs font-mono" />
                    <input value={newBranchAddress} onChange={(e) => setNewBranchAddress(e.target.value)} placeholder="Street address" className="px-3 py-2 rounded-xl border border-slate-300 bg-white text-xs" />
                    <input value={newBranchPhone} onChange={(e) => setNewBranchPhone(e.target.value)} placeholder="Branch phone" className="px-3 py-2 rounded-xl border border-slate-300 bg-white text-xs" />
                  </div>
                  <button disabled={busy} className="px-4 py-2 rounded-xl bg-teal-700 text-white text-xs font-bold">
                    Create Branch
                  </button>
                </form>
              )}

              {/* Add Floor + Bulk Tables */}
              {hasPermission("floors:write") && (
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    if (!branchId || !newFloorName.trim()) return;
                    run(async () => {
                      const floorNum = (floorBoard?.floors?.length || 0) + 1;
                      const fl = await apiRequest<any>(API_V1, `/branches/${branchId}/floors`, {
                        method: "POST",
                        token: accessToken,
                        body: { name: newFloorName.trim(), floor_number: floorNum },
                      });
                      await apiRequest(API_V1, `/floors/${fl.id}/tables/bulk`, {
                        method: "POST",
                        token: accessToken,
                        body: {
                          count: parseInt(bulkCount, 10) || 4,
                          prefix: `F${floorNum}T`,
                          capacity: parseInt(bulkCapacity, 10) || 4,
                        },
                      });
                      setNewFloorName("");
                    }, "Floor and scannable table QR codes created!");
                  }}
                  className="bg-white rounded-2xl border border-slate-200 p-4 shadow-xs flex flex-wrap items-center gap-2.5 no-print"
                >
                  <input required value={newFloorName} onChange={(e) => setNewFloorName(e.target.value)} placeholder="New floor name (e.g. Rooftop Terrace)" className="flex-1 min-w-[200px] px-3 py-2 rounded-xl border border-slate-300 text-sm" />
                  <input type="number" min="1" max="50" value={bulkCount} onChange={(e) => setBulkCount(e.target.value)} className="w-24 px-3 py-2 rounded-xl border border-slate-300 text-sm" title="Tables count" placeholder="Tables" />
                  <input type="number" min="1" max="20" value={bulkCapacity} onChange={(e) => setBulkCapacity(e.target.value)} className="w-24 px-3 py-2 rounded-xl border border-slate-300 text-sm" title="Seats per table" placeholder="Seats" />
                  <button disabled={busy} className="px-4 py-2 rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-xs font-bold inline-flex items-center gap-1">
                    <Plus className="w-4 h-4" /> Add Floor + Tables
                  </button>
                </form>
              )}

              {floorBoard?.floors?.map((f: any) => (
                <div key={f.id} className="bg-white rounded-2xl border border-slate-200 p-5 shadow-xs space-y-3">
                  <div className="flex items-center justify-between">
                    <h2 className="font-bold text-slate-900">
                      {f.name} ({f.tables.length} tables)
                    </h2>
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-3">
                    {f.tables.map((t: any) => {
                      const meta = TABLE_STATUS_META[t.status] || TABLE_STATUS_META.AVAILABLE;
                      const base = (qrBaseUrl || resolveLiveQrBaseUrl()).replace(/\/$/, "");
                      const thumbSrc = t.qr_token
                        ? `${API_V1}/public/qr/${t.qr_token}/svg?base_url=${encodeURIComponent(base)}`
                        : null;
                      return (
                        <div key={t.id} className={`p-3 rounded-2xl border ${meta.bg} flex flex-col justify-between gap-2`}>
                          <div>
                            <div className="flex items-center justify-between">
                              <span className="font-extrabold text-slate-900 text-sm">{t.code}</span>
                              <span className={`w-2.5 h-2.5 rounded-full ${meta.dot}`} />
                            </div>
                            <div className="text-xs text-slate-500">{t.capacity} seats</div>
                            <div className={`text-[11px] font-bold mt-1 ${meta.text}`}>{meta.label}</div>
                          </div>
                          {thumbSrc && (
                            <button
                              type="button"
                              onClick={() =>
                                setActiveQrModal({ code: t.code, name: t.name, floor: f.name, token: t.qr_token })
                              }
                              className="bg-white p-2 rounded-xl border border-black/10 flex flex-col items-center gap-1 hover:shadow-xs transition"
                            >
                              <img src={thumbSrc} alt={`QR ${t.code}`} className="w-24 h-24" />
                              <span className="inline-flex items-center gap-1 text-[11px] font-bold text-teal-800 no-print">
                                <QrCode className="w-3 h-3" /> Enlarge / Print
                              </span>
                            </button>
                          )}
                          {/* QR Revoke & Out-of-service Controls */}
                          <div className="flex items-center justify-between gap-1 pt-1 no-print">
                            {hasPermission("qr:manage") && (
                              <button
                                type="button"
                                title="Revoke old QR and generate new token"
                                onClick={() => {
                                  if (!window.confirm(`Revoke current QR for ${t.code} and generate a new one?`)) return;
                                  run(
                                    () =>
                                      apiRequest(API_V1, `/tables/${t.id}/qr-code/regenerate`, {
                                        method: "POST",
                                        token: accessToken,
                                        body: { reason: "Staff rotated table QR" },
                                      }),
                                    `New QR code generated for ${t.code}. Old QR is now invalidated.`
                                  );
                                }}
                                className="flex-1 inline-flex items-center justify-center gap-1 py-1 rounded-lg bg-white/90 border border-slate-200 text-[10px] font-semibold text-slate-600 hover:text-slate-900"
                              >
                                <RefreshCw className="w-3 h-3" /> Rotate QR
                              </button>
                            )}
                            {hasPermission("tables:transition") && (t.status === "AVAILABLE" || t.status === "OUT_OF_SERVICE") && (
                              <button
                                type="button"
                                title={t.status === "OUT_OF_SERVICE" ? "Restore Available" : "Mark Out of Service"}
                                onClick={() =>
                                  run(
                                    () =>
                                      apiRequest(API_V1, `/tables/${t.id}/transition`, {
                                        method: "POST",
                                        token: accessToken,
                                        body: {
                                          target_status: t.status === "OUT_OF_SERVICE" ? "AVAILABLE" : "OUT_OF_SERVICE",
                                          reason: "Manager floor status toggle",
                                        },
                                      }),
                                    `${t.code} marked ${t.status === "OUT_OF_SERVICE" ? "AVAILABLE" : "OUT OF SERVICE"}.`
                                  )
                                }
                                className="p-1.5 rounded-lg bg-white/90 border border-slate-200 text-slate-600 hover:text-rose-700"
                              >
                                <Power className="w-3 h-3" />
                              </button>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              ))}

              {activeQrModal && (
                <ScannableQrModal
                  tableCode={activeQrModal.code}
                  tableName={activeQrModal.name}
                  floorName={activeQrModal.floor}
                  restaurantName={restaurant?.name || user?.restaurant?.name}
                  token={activeQrModal.token}
                  baseUrl={qrBaseUrl || resolveLiveQrBaseUrl()}
                  onClose={() => setActiveQrModal(null)}
                />
              )}
            </div>
          )}

          {/* RESERVATIONS & WAITLIST */}
          {tab === "reservations" && (
            <div className="space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h1 className="text-2xl font-extrabold text-slate-900 tracking-tight">Reservations &amp; Waitlist</h1>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Manage table bookings with automatic optimal table allocation and live walk-in waitlist queues.
                  </p>
                </div>
                {reservationShareUrl && (
                  <button
                    onClick={() => copyText(reservationShareUrl, "Guest Reservation Page Link")}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-teal-50 border border-teal-200 text-teal-800 text-xs font-bold hover:bg-teal-100"
                  >
                    <Copy className="w-3.5 h-3.5" /> Copy Guest Booking URL
                  </button>
                )}
              </div>

              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  run(async () => {
                    const dt = resTime ? new Date(resTime).toISOString() : new Date(Date.now() + 30 * 60000).toISOString();
                    await apiRequest(API_V1, "/reservations", {
                      method: "POST",
                      token: accessToken,
                      body: {
                        branch_id: branchId,
                        guest_name: resGuest,
                        guest_phone: resPhone,
                        party_size: parseInt(resParty, 10) || 2,
                        start_time: dt,
                      },
                    });
                    setResGuest("");
                    setResPhone("");
                    setResTime("");
                  }, "Reservation confirmed with optimal table allocation.");
                }}
                className="bg-white rounded-2xl border border-slate-200 p-4 shadow-xs grid grid-cols-1 sm:grid-cols-5 gap-3"
              >
                <input required value={resGuest} onChange={(e) => setResGuest(e.target.value)} placeholder="Guest Name" className="px-3 py-2 rounded-xl border border-slate-300 text-sm" />
                <input required value={resPhone} onChange={(e) => setResPhone(e.target.value)} placeholder="Phone" className="px-3 py-2 rounded-xl border border-slate-300 text-sm" />
                <input type="number" min="1" max="20" value={resParty} onChange={(e) => setResParty(e.target.value)} placeholder="Party" className="px-3 py-2 rounded-xl border border-slate-300 text-sm" />
                <input type="datetime-local" value={resTime} onChange={(e) => setResTime(e.target.value)} className="px-3 py-2 rounded-xl border border-slate-300 text-sm" />
                <button disabled={busy} className="px-4 py-2 rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-sm font-bold">
                  Book Table
                </button>
              </form>

              <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-xs">
                <h2 className="font-bold text-slate-900 mb-3">Reservations ({reservations.length})</h2>
                {reservations.length === 0 ? (
                  <p className="text-sm text-slate-500 py-6 text-center">No reservations scheduled yet.</p>
                ) : (
                  <div className="divide-y divide-slate-100">
                    {reservations.map((r) => (
                      <div key={r.id} className="py-3 flex flex-wrap items-center justify-between gap-3 text-sm">
                        <div>
                          <div className="font-bold text-slate-900">
                            {r.guest_name} (Party of {r.party_size}) ·{" "}
                            <span className="font-mono text-teal-700">{r.reservation_code}</span>
                          </div>
                          <div className="text-xs text-slate-500">
                            Table {r.table_code} · {new Date(r.start_time).toLocaleString()} · {r.guest_phone} ·{" "}
                            <strong>{r.status}</strong>
                          </div>
                        </div>
                        <div className="flex flex-wrap gap-1.5">
                          {r.status === "CONFIRMED" && (
                            <>
                              <button
                                onClick={async () => {
                                  setBusy(true);
                                  try {
                                    const out = await apiRequest<any>(API_V1, `/reservations/${r.id}/check-in`, {
                                      method: "POST",
                                      token: accessToken,
                                    });
                                    await loadTabData();
                                    setMsg(`Checked in ${r.guest_name} at ${r.table_code}. Table PIN: ${out.session?.join_pin}`);
                                  } catch (e: any) {
                                    setErr(e?.detail || "Check-in failed.");
                                  } finally {
                                    setBusy(false);
                                  }
                                }}
                                className="px-3 py-1.5 rounded-lg bg-emerald-600 text-white text-xs font-bold"
                              >
                                Check In
                              </button>
                              <button
                                onClick={() =>
                                  run(
                                    () => apiRequest(API_V1, `/reservations/${r.id}/no-show`, { method: "POST", token: accessToken }),
                                    `${r.guest_name} marked No-Show and table released.`
                                  )
                                }
                                className="px-3 py-1.5 rounded-lg border border-amber-300 text-amber-800 text-xs font-semibold"
                              >
                                No-Show
                              </button>
                              <button
                                onClick={() =>
                                  run(
                                    () => apiRequest(API_V1, `/reservations/${r.id}/cancel`, { method: "POST", token: accessToken }),
                                    "Reservation cancelled."
                                  )
                                }
                                className="px-3 py-1.5 rounded-lg border border-slate-300 text-slate-700 text-xs font-semibold"
                              >
                                Cancel
                              </button>
                            </>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Complete Waitlist Section */}
              {hasPermission("waitlist:manage") && (
                <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-xs space-y-4">
                  <h2 className="font-bold text-slate-900">Walk-in Waitlist Queue ({waitlist.length})</h2>
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      run(async () => {
                        await apiRequest(API_V1, "/waitlist", {
                          method: "POST",
                          token: accessToken,
                          body: {
                            branch_id: branchId,
                            guest_name: wlName.trim(),
                            guest_phone: wlPhone.trim(),
                            party_size: parseInt(wlParty, 10) || 2,
                          },
                        });
                        setWlName("");
                        setWlPhone("");
                      }, "Guest added to waitlist.");
                    }}
                    className="grid grid-cols-1 sm:grid-cols-4 gap-2.5 p-3 rounded-xl bg-slate-50 border border-slate-200"
                  >
                    <input required value={wlName} onChange={(e) => setWlName(e.target.value)} placeholder="Guest Name" className="px-3 py-2 rounded-xl border border-slate-300 bg-white text-xs" />
                    <input required value={wlPhone} onChange={(e) => setWlPhone(e.target.value)} placeholder="Phone" className="px-3 py-2 rounded-xl border border-slate-300 bg-white text-xs" />
                    <input type="number" min="1" max="30" value={wlParty} onChange={(e) => setWlParty(e.target.value)} placeholder="Party size" className="px-3 py-2 rounded-xl border border-slate-300 bg-white text-xs" />
                    <button disabled={busy} className="px-4 py-2 rounded-xl bg-slate-900 text-white text-xs font-bold">
                      + Add to Waitlist
                    </button>
                  </form>

                  {waitlist.length === 0 ? (
                    <p className="text-xs text-slate-500 py-4 text-center">Waitlist is empty.</p>
                  ) : (
                    <div className="divide-y divide-slate-100">
                      {waitlist.map((w) => (
                        <div key={w.id} className="py-3 flex flex-wrap items-center justify-between gap-3 text-xs">
                          <div>
                            <div className="font-bold text-slate-900 text-sm">
                              #{w.position} {w.guest_name} ({w.party_size} guests) · {w.guest_phone}
                            </div>
                            <div className="text-slate-500 mt-0.5">
                              {w.status} · {w.estimate_note}
                            </div>
                          </div>
                          <div className="flex flex-wrap items-center gap-1.5">
                            {w.status === "WAITING" && (
                              <button
                                onClick={() =>
                                  run(
                                    () => apiRequest(API_V1, `/waitlist/${w.id}/notify`, { method: "POST", token: accessToken }),
                                    `${w.guest_name} marked as notified.`
                                  )
                                }
                                className="px-2.5 py-1.5 rounded-lg border border-amber-300 bg-amber-50 text-amber-800 font-bold"
                              >
                                Notify
                              </button>
                            )}
                            {availableTables.length > 0 && (
                              <div className="flex items-center gap-1">
                                <select
                                  value={seatTableByWl[w.id] || availableTables[0]?.id || ""}
                                  onChange={(e) => setSeatTableByWl((m) => ({ ...m, [w.id]: e.target.value }))}
                                  className="px-2 py-1.5 rounded-lg border border-slate-300 bg-white text-xs"
                                >
                                  {availableTables.map((t) => (
                                    <option key={t.id} value={t.id}>
                                      {t.code} ({t.capacity}p)
                                    </option>
                                  ))}
                                </select>
                                <button
                                  onClick={async () => {
                                    const tid = seatTableByWl[w.id] || availableTables[0]?.id;
                                    if (!tid) return;
                                    setBusy(true);
                                    try {
                                      const out = await apiRequest<any>(API_V1, `/waitlist/${w.id}/seat`, {
                                        method: "POST",
                                        token: accessToken,
                                        body: { table_id: tid },
                                      });
                                      await loadTabData();
                                      setMsg(`Seated ${w.guest_name}. Table PIN: ${out.join_pin}`);
                                    } catch (e: any) {
                                      setErr(e?.detail || "Could not seat guest.");
                                    } finally {
                                      setBusy(false);
                                    }
                                  }}
                                  className="px-3 py-1.5 rounded-lg bg-teal-700 text-white font-bold"
                                >
                                  Seat
                                </button>
                              </div>
                            )}
                            <button
                              onClick={() =>
                                run(
                                  () => apiRequest(API_V1, `/waitlist/${w.id}/cancel`, { method: "POST", token: accessToken }),
                                  "Removed from waitlist."
                                )
                              }
                              className="px-2.5 py-1.5 rounded-lg border border-slate-300 text-slate-600 font-semibold"
                            >
                              Cancel
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          {/* INVENTORY */}
          {tab === "inventory" && accessToken && branchId && (
            <InventoryTab
              accessToken={accessToken}
              branchId={branchId}
              currency={currency}
              canWrite={hasPermission("inventory:write")}
              onFeedback={handleChildFeedback}
            />
          )}

          {/* EMPLOYEES & SHIFTS */}
          {tab === "employees" && (
            <div className="space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h1 className="text-2xl font-extrabold text-slate-900 tracking-tight">Team &amp; Staff Access ({employees.length})</h1>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Send secure invite links or create accounts directly with role-scoped branch permissions.
                  </p>
                </div>

                {/* Staff Shift Clock In / Clock Out */}
                {branchId && (
                  <div className="flex items-center gap-2">
                    {!activeShiftId ? (
                      <button
                        disabled={busy}
                        onClick={async () => {
                          setBusy(true);
                          try {
                            const out = await apiRequest<any>(API_V1, "/employees/shifts/clock-in", {
                              method: "POST",
                              token: accessToken,
                              body: { branch_id: branchId },
                            });
                            setActiveShiftId(out.id);
                            setMsg("Clocked in for your shift.");
                          } catch (e: any) {
                            setErr(e?.detail || "Clock-in failed.");
                          } finally {
                            setBusy(false);
                          }
                        }}
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold"
                      >
                        <Clock className="w-3.5 h-3.5" /> Clock In Shift
                      </button>
                    ) : (
                      <button
                        disabled={busy}
                        onClick={async () => {
                          setBusy(true);
                          try {
                            await apiRequest(API_V1, `/employees/shifts/${activeShiftId}/clock-out`, {
                              method: "POST",
                              token: accessToken,
                            });
                            setActiveShiftId(null);
                            setMsg("Clocked out of your shift.");
                          } catch (e: any) {
                            setErr(e?.detail || "Clock-out failed.");
                          } finally {
                            setBusy(false);
                          }
                        }}
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-slate-900 text-white text-xs font-bold"
                      >
                        <Check className="w-3.5 h-3.5" /> Clock Out
                      </button>
                    )}
                  </div>
                )}
              </div>

              {hasPermission("employees:write") && (
                <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-xs space-y-4">
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={() => setEmpMode("invite")}
                      className={`px-3.5 py-1.5 rounded-xl text-xs font-bold ${
                        empMode === "invite" ? "bg-teal-700 text-white" : "bg-slate-100 text-slate-700"
                      }`}
                    >
                      Invite via Secure Link
                    </button>
                    <button
                      type="button"
                      onClick={() => setEmpMode("direct")}
                      className={`px-3.5 py-1.5 rounded-xl text-xs font-bold ${
                        empMode === "direct" ? "bg-teal-700 text-white" : "bg-slate-100 text-slate-700"
                      }`}
                    >
                      Create Account Directly
                    </button>
                  </div>

                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      if (empMode === "invite") {
                        run(async () => {
                          const out = await apiRequest<any>(API_V1, "/employees/invite", {
                            method: "POST",
                            token: accessToken,
                            body: {
                              full_name: empName.trim(),
                              email: empEmail.trim(),
                              role: empRole,
                              branch_id: branchId || null,
                            },
                          });
                          const inviteUrl = `${window.location.origin}/invite/${out.invite_token}`;
                          setLatestInviteUrl(inviteUrl);
                          setEmpName("");
                          setEmpEmail("");
                        }, "Staff invitation link generated! Share the link below with your teammate.");
                      } else {
                        run(async () => {
                          await apiRequest(API_V1, "/employees", {
                            method: "POST",
                            token: accessToken,
                            body: {
                              full_name: empName.trim(),
                              email: empEmail.trim(),
                              password: empPass,
                              role: empRole,
                              branch_id: branchId || null,
                            },
                          });
                          setEmpName("");
                          setEmpEmail("");
                          setEmpPass("");
                        }, "Team member added with role-scoped permissions.");
                      }
                    }}
                    className={`grid grid-cols-1 gap-3 ${empMode === "direct" ? "sm:grid-cols-5" : "sm:grid-cols-4"}`}
                  >
                    <input required value={empName} onChange={(e) => setEmpName(e.target.value)} placeholder="Full Name" className="px-3 py-2 rounded-xl border border-slate-300 text-sm" />
                    <input required type="email" value={empEmail} onChange={(e) => setEmpEmail(e.target.value)} placeholder="Staff Email" className="px-3 py-2 rounded-xl border border-slate-300 text-sm" />
                    {empMode === "direct" && (
                      <input required type="password" minLength={8} value={empPass} onChange={(e) => setEmpPass(e.target.value)} placeholder="Initial Password (8+)" className="px-3 py-2 rounded-xl border border-slate-300 text-sm" />
                    )}
                    <select value={empRole} onChange={(e) => setEmpRole(e.target.value)} className="px-3 py-2 rounded-xl border border-slate-300 text-sm bg-white">
                      <option value="RESTAURANT_ADMIN">Restaurant Admin</option>
                      <option value="BRANCH_MANAGER">Branch Manager</option>
                      <option value="FLOOR_MANAGER">Floor Manager</option>
                      <option value="CASHIER">Cashier</option>
                      <option value="KITCHEN_MANAGER">Kitchen Manager</option>
                      <option value="KITCHEN_STAFF">Kitchen Staff</option>
                      <option value="WAITER">Waiter</option>
                      <option value="INVENTORY_MANAGER">Inventory Manager</option>
                    </select>
                    <button disabled={busy} className="px-4 py-2 rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-xs font-bold inline-flex items-center justify-center gap-1">
                      <UserPlus className="w-3.5 h-3.5" /> {empMode === "invite" ? "Generate Invite Link" : "Create Staff"}
                    </button>
                  </form>

                  {latestInviteUrl && (
                    <div className="p-3.5 rounded-xl bg-teal-50 border border-teal-200 flex flex-wrap items-center justify-between gap-2">
                      <div className="text-xs text-teal-900 min-w-0">
                        <div className="font-bold">Share this one-time 7-day onboarding link:</div>
                        <div className="font-mono text-[11px] truncate mt-0.5">{latestInviteUrl}</div>
                      </div>
                      <button
                        type="button"
                        onClick={() => copyText(latestInviteUrl, "Staff Invite Link")}
                        className="px-3 py-1.5 rounded-lg bg-teal-700 text-white text-xs font-bold inline-flex items-center gap-1"
                      >
                        <Copy className="w-3.5 h-3.5" /> Copy Link
                      </button>
                    </div>
                  )}
                </div>
              )}

              <div className="bg-white rounded-2xl border border-slate-200 divide-y divide-slate-100 shadow-xs">
                {employees.map((e) => (
                  <div key={e.id} className="p-4 flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <div className="font-bold text-sm text-slate-900">{e.full_name}</div>
                      <div className="text-xs text-slate-500">
                        {e.email} · {e.roles.map((r: any) => r.role.replaceAll("_", " ")).join(", ")}
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      <span
                        className={`px-2.5 py-1 rounded-full text-xs font-bold ${
                          e.is_active ? "bg-emerald-100 text-emerald-800" : "bg-slate-200 text-slate-600"
                        }`}
                      >
                        {e.is_active ? "Active" : "Deactivated"}
                      </span>
                      {e.id !== user?.id && hasPermission("employees:write") && (
                        e.is_active ? (
                          <button
                            onClick={() =>
                              run(
                                () => apiRequest(API_V1, `/employees/${e.id}/deactivate`, { method: "POST", token: accessToken }),
                                `${e.full_name} deactivated and active sessions revoked.`
                              )
                            }
                            className="px-3 py-1.5 rounded-lg border border-rose-300 text-rose-700 hover:bg-rose-50 text-xs font-semibold"
                          >
                            Revoke Access
                          </button>
                        ) : (
                          <button
                            onClick={() =>
                              run(
                                () => apiRequest(API_V1, `/employees/${e.id}/activate`, { method: "POST", token: accessToken }),
                                `${e.full_name} reactivated.`
                              )
                            }
                            className="px-3 py-1.5 rounded-lg bg-emerald-600 text-white text-xs font-semibold"
                          >
                            Reactivate
                          </button>
                        )
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* CUSTOMERS, FEEDBACK & PROMOTIONS */}
          {tab === "customers" && accessToken && (
            <CustomersTab
              accessToken={accessToken}
              currency={currency}
              canWriteCustomers={hasPermission("customers:write")}
              canPrivacy={hasPermission("customers:privacy")}
              canReadFeedback={hasPermission("feedback:read")}
              canManagePromos={hasPermission("promotions:manage")}
              onFeedback={handleChildFeedback}
            />
          )}

          {/* SETTINGS, GST, SUBSCRIPTION & AUDIT */}
          {tab === "settings" && accessToken && (
            <SettingsTab
              accessToken={accessToken}
              restaurant={restaurant}
              onRestaurantChange={setRestaurant}
              canReadAudit={hasPermission("audit:read")}
              onFeedback={handleChildFeedback}
              onRefreshProfile={refreshProfile}
            />
          )}
        </main>
      </div>
    </div>
  );
}
