"use client";

import React, { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { apiRequest } from "@dineos/api-client";
import { formatMinorCurrency, TABLE_STATUS_META } from "@dineos/ui";
import {
  BarChart3,
  Boxes,
  CalendarClock,
  Download,
  LayoutGrid,
  Loader2,
  Pencil,
  Plus,
  QrCode,
  Settings,
  Trash2,
  Users,
  Utensils,
} from "lucide-react";
import { API_V1 } from "@/lib/config";
import { useAuth } from "@/lib/auth-context";
import { TopNav } from "@/components/TopNav";
import { ScannableQrModal, resolveLiveQrBaseUrl } from "@/components/QrCodeModal";

type TabId = "analytics" | "floors" | "reservations" | "menu" | "inventory" | "employees" | "settings";

export default function DashboardPage() {
  const { accessToken, loading, hasPermission, user } = useAuth();
  const router = useRouter();
  const [tab, setTab] = useState<TabId>("analytics");
  const [branches, setBranches] = useState<any[]>([]);
  const [branchId, setBranchId] = useState("");
  const [analytics, setAnalytics] = useState<any>(null);
  const [floorBoard, setFloorBoard] = useState<any>(null);
  const [reservations, setReservations] = useState<any[]>([]);
  const [waitlist, setWaitlist] = useState<any[]>([]);
  const [categories, setCategories] = useState<any[]>([]);
  const [menuItems, setMenuItems] = useState<any[]>([]);
  const [inventory, setInventory] = useState<any>(null);
  const [employees, setEmployees] = useState<any[]>([]);
  const [restaurant, setRestaurant] = useState<any>(null);
  const [qrBaseUrl, setQrBaseUrl] = useState("");
  const [activeQrModal, setActiveQrModal] = useState<{ code: string; name: string; floor: string; token: string } | null>(null);

  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  // Quick-add form states
  const [newFloorName, setNewFloorName] = useState("");
  const [bulkCount, setBulkCount] = useState("5");
  const [resGuest, setResGuest] = useState("");
  const [resPhone, setResPhone] = useState("");
  const [resParty, setResParty] = useState("4");
  const [resTime, setResTime] = useState("");
  const [newCategoryName, setNewCategoryName] = useState("");
  const [menuCategoryFilter, setMenuCategoryFilter] = useState("ALL");
  const [itemName, setItemName] = useState("");
  const [itemPrice, setItemPrice] = useState("");
  const [itemCatId, setItemCatId] = useState("");
  const [itemDiet, setItemDiet] = useState("VEG");
  const [itemPrepMins, setItemPrepMins] = useState("15");
  const [itemStation, setItemStation] = useState("MAIN");
  const [itemDesc, setItemDesc] = useState("");
  const [editingItemId, setEditingItemId] = useState<string | null>(null);
  const [editItemName, setEditItemName] = useState("");
  const [editItemPrice, setEditItemPrice] = useState("");
  const [editItemDiet, setEditItemDiet] = useState("VEG");
  const [editItemDesc, setEditItemDesc] = useState("");
  const [ingName, setIngName] = useState("");
  const [ingStock, setIngStock] = useState("10");
  const [ingUnit, setIngUnit] = useState("kg");
  const [empName, setEmpName] = useState("");
  const [empEmail, setEmpEmail] = useState("");
  const [empPass, setEmpPass] = useState("");
  const [empRole, setEmpRole] = useState("WAITER");

  const currency = restaurant?.currency || user?.restaurant?.currency || "INR";

  const loadTabData = useCallback(async () => {
    if (!accessToken) return;
    try {
      const brs = await apiRequest<any[]>(API_V1, "/branches", { token: accessToken });
      setBranches(brs);
      const activeBranch = branchId || brs[0]?.id || "";
      if (activeBranch && !branchId) setBranchId(activeBranch);

      if (tab === "analytics" && hasPermission("analytics:read")) {
        const a = await apiRequest<any>(API_V1, `/analytics/overview${activeBranch ? `?branch_id=${activeBranch}` : ""}`, { token: accessToken });
        setAnalytics(a);
      } else if (tab === "floors" && activeBranch && hasPermission("tables:read")) {
        const [fb, originInfo] = await Promise.all([
          apiRequest<any>(API_V1, `/branches/${activeBranch}/floor-board`, { token: accessToken }),
          apiRequest<{ public_app_url: string }>(API_V1, "/public/app-origin").catch(() => ({ public_app_url: "" })),
        ]);
        setFloorBoard(fb);
        setQrBaseUrl((prev) => prev || resolveLiveQrBaseUrl(originInfo.public_app_url));
      } else if (tab === "reservations" && activeBranch && hasPermission("reservations:read")) {
        const [rs, wl] = await Promise.all([
          apiRequest<any[]>(API_V1, `/reservations?branch_id=${activeBranch}`, { token: accessToken }),
          hasPermission("waitlist:manage")
            ? apiRequest<any[]>(API_V1, `/waitlist?branch_id=${activeBranch}`, { token: accessToken })
            : Promise.resolve([]),
        ]);
        setReservations(rs);
        setWaitlist(wl);
      } else if (tab === "menu" && hasPermission("menu:read")) {
        const [cats, items] = await Promise.all([
          apiRequest<any[]>(API_V1, "/menu/categories", { token: accessToken }),
          apiRequest<any[]>(API_V1, "/menu/items", { token: accessToken }),
        ]);
        setCategories(cats);
        setMenuItems(items);
        if (cats.length && !itemCatId) setItemCatId(cats[0].id);
      } else if (tab === "inventory" && hasPermission("inventory:read")) {
        const inv = await apiRequest<any>(API_V1, `/inventory/ingredients${activeBranch ? `?branch_id=${activeBranch}` : ""}`, { token: accessToken });
        setInventory(inv);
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
  }, [accessToken, branchId, tab, hasPermission, itemCatId]);

  useEffect(() => {
    if (!loading && !accessToken) {
      router.push("/login");
    } else if (accessToken) {
      loadTabData();
    }
  }, [loading, accessToken, router, loadTabData]);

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

  const allTabs: Array<{ id: TabId; label: string; icon: any; show: boolean }> = [
    { id: "analytics", label: "Business Overview", icon: BarChart3, show: hasPermission("analytics:read") },
    { id: "menu", label: "Menu & Prices", icon: Utensils, show: hasPermission("menu:read") },
    { id: "floors", label: "Floors & QR Tables", icon: LayoutGrid, show: hasPermission("tables:read") },
    { id: "reservations", label: "Reservations & Waitlist", icon: CalendarClock, show: hasPermission("reservations:read") },
    { id: "inventory", label: "Inventory", icon: Boxes, show: hasPermission("inventory:read") },
    { id: "employees", label: "Team & Staff", icon: Users, show: hasPermission("employees:read") },
    { id: "settings", label: "Settings & GST", icon: Settings, show: hasPermission("restaurant:write") },
  ];
  const tabs = allTabs.filter((t) => t.show);

  useEffect(() => {
    if (!loading && tabs.length > 0 && !tabs.some((t) => t.id === tab)) {
      setTab(tabs[0].id);
    }
  }, [loading, tabs, tab]);

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center text-slate-500">
        <Loader2 className="w-6 h-6 animate-spin mr-2" /> Loading dashboard...
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-slate-50">
      <TopNav />
      <div className="max-w-7xl mx-auto px-4 sm:px-6 py-6 flex flex-col lg:flex-row gap-6">
        {/* Role-scoped Sidebar */}
        <aside className="lg:w-60 shrink-0 space-y-2">
          {branches.length > 0 && (
            <div className="bg-white rounded-2xl border border-slate-200 p-3 shadow-sm">
              <label className="block text-[11px] font-semibold uppercase text-slate-500 mb-1">Active Branch</label>
              <select
                value={branchId}
                onChange={(e) => setBranchId(e.target.value)}
                className="w-full px-2.5 py-2 rounded-lg border border-slate-200 text-sm font-medium bg-slate-50"
              >
                {branches.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name}
                  </option>
                ))}
              </select>
            </div>
          )}

          <nav className="bg-white rounded-2xl border border-slate-200 p-2 shadow-sm space-y-1">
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
                  className={`w-full flex items-center gap-2.5 px-3 py-2.5 rounded-xl text-sm font-medium transition ${
                    active ? "bg-teal-700 text-white shadow-sm" : "text-slate-700 hover:bg-slate-100"
                  }`}
                >
                  <Icon className="w-4 h-4" />
                  {item.label}
                </button>
              );
            })}
          </nav>
        </aside>

        {/* Main Workspace */}
        <main className="flex-1 min-w-0 space-y-5">
          {msg && <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-sm">{msg}</div>}
          {err && <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-sm">{err}</div>}

          {/* ANALYTICS */}
          {tab === "analytics" && analytics && (
            <div className="space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h1 className="text-2xl font-bold text-slate-900">Business Overview</h1>
                  <p className="text-sm text-slate-600">Live figures calculated strictly from your real orders, bills, and stock records.</p>
                </div>
                <a
                  href={`${API_V1}/analytics/export.csv${branchId ? `?branch_id=${branchId}` : ""}`}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl border border-slate-300 bg-white text-sm font-semibold text-slate-700 hover:bg-slate-50"
                >
                  <Download className="w-4 h-4" /> Export CSV
                </a>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-sm">
                  <div className="text-xs font-semibold text-slate-500 uppercase">Total Settled Sales</div>
                  <div className="text-2xl font-extrabold text-slate-900 mt-1">
                    {formatMinorCurrency(analytics.kpis.total_sales_minor, currency)}
                  </div>
                  <p className="text-xs text-slate-600 mt-2">{analytics.kpis.total_sales_summary}</p>
                </div>
                <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-sm">
                  <div className="text-xs font-semibold text-slate-500 uppercase">Orders &amp; Average Spend</div>
                  <div className="text-2xl font-extrabold text-slate-900 mt-1">{analytics.kpis.total_orders} orders</div>
                  <p className="text-xs text-slate-600 mt-2">{analytics.kpis.average_order_value_summary}</p>
                </div>
                <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-sm">
                  <div className="text-xs font-semibold text-slate-500 uppercase">Table Utilization</div>
                  <div className="text-2xl font-extrabold text-slate-900 mt-1">
                    {analytics.kpis.active_tables} / {analytics.kpis.total_tables}
                  </div>
                  <p className="text-xs text-slate-600 mt-2">{analytics.kpis.table_utilization_percent}% of active tables currently in use.</p>
                </div>
                <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-sm">
                  <div className="text-xs font-semibold text-slate-500 uppercase">Kitchen Speed &amp; Stock</div>
                  <div className="text-2xl font-extrabold text-slate-900 mt-1">
                    {analytics.kpis.average_prep_time_minutes !== null ? `${analytics.kpis.average_prep_time_minutes} min` : "—"}
                  </div>
                  <p className="text-xs text-slate-600 mt-2">
                    {analytics.kpis.average_prep_time_summary} · {analytics.kpis.low_stock_count} low-stock alert(s)
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
                <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-sm">
                  <h2 className="font-bold text-slate-900 mb-3">Top-Selling Dishes</h2>
                  {analytics.top_selling_items.length === 0 ? (
                    <p className="text-sm text-slate-500 py-8 text-center">No orders placed yet. Top-selling items will appear once customers start ordering.</p>
                  ) : (
                    <ul className="divide-y divide-slate-100 text-sm">
                      {analytics.top_selling_items.map((it: any) => (
                        <li key={it.item_name} className="py-2.5 flex items-center justify-between">
                          <span className="font-medium text-slate-800">{it.item_name}</span>
                          <span className="text-slate-600">
                            {it.quantity_sold} sold · <strong>{formatMinorCurrency(it.revenue_minor, currency)}</strong>
                          </span>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>

                <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-sm">
                  <h2 className="font-bold text-slate-900 mb-3">Revenue by Branch</h2>
                  {analytics.revenue_by_branch.length === 0 ? (
                    <p className="text-sm text-slate-500 py-8 text-center">Create a branch to track branch performance.</p>
                  ) : (
                    <ul className="divide-y divide-slate-100 text-sm">
                      {analytics.revenue_by_branch.map((br: any) => (
                        <li key={br.branch_id} className="py-2.5 flex items-center justify-between">
                          <span className="font-medium text-slate-800">{br.branch_name}</span>
                          <span className="text-slate-600">
                            {br.orders_count} orders · <strong>{formatMinorCurrency(br.revenue_minor, currency)}</strong>
                          </span>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              </div>
            </div>
          )}

          {/* FLOORS & TABLES */}
          {tab === "floors" && (
            <div className="space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h1 className="text-2xl font-bold text-slate-900">Floors, Tables &amp; Real Scannable QR Codes</h1>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Scan any table&apos;s QR directly with a real smartphone camera or click Print to generate tabletop stands.
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2 no-print">
                  <input
                    value={qrBaseUrl}
                    onChange={(e) => setQrBaseUrl(e.target.value)}
                    placeholder="http://192.168.x.x:3000 or https://..."
                    className="px-3 py-2 rounded-xl border border-slate-300 text-xs font-mono bg-white w-64"
                    title="Public Base URL encoded into every table QR code"
                  />
                  <button
                    type="button"
                    onClick={() => window.print()}
                    className="px-3.5 py-2 rounded-xl border border-slate-300 bg-white text-slate-800 text-xs font-semibold hover:bg-slate-50"
                  >
                    Print QR Sheet
                  </button>
                </div>
              </div>

              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  if (!branchId || !newFloorName.trim()) return;
                  run(async () => {
                    const fl = await apiRequest<any>(API_V1, `/branches/${branchId}/floors`, {
                      method: "POST",
                      token: accessToken,
                      body: { name: newFloorName.trim(), floor_number: (floorBoard?.floors?.length || 0) + 1 },
                    });
                    await apiRequest(API_V1, `/floors/${fl.id}/tables/bulk`, {
                      method: "POST",
                      token: accessToken,
                      body: { count: parseInt(bulkCount, 10) || 5, prefix: `F${(floorBoard?.floors?.length || 0) + 1}T`, capacity: 4 },
                    });
                    setNewFloorName("");
                  }, "Floor and table QR codes created!");
                }}
                className="flex flex-wrap items-center gap-2 no-print"
              >
                <input
                  required
                  value={newFloorName}
                  onChange={(e) => setNewFloorName(e.target.value)}
                  placeholder="New floor name..."
                  className="px-3 py-2 rounded-xl border border-slate-300 text-sm bg-white"
                />
                <input
                  type="number"
                  min="1"
                  max="50"
                  value={bulkCount}
                  onChange={(e) => setBulkCount(e.target.value)}
                  className="w-20 px-3 py-2 rounded-xl border border-slate-300 text-sm bg-white"
                  title="Number of tables"
                />
                <button disabled={busy} className="px-4 py-2 rounded-xl bg-teal-700 text-white text-sm font-semibold inline-flex items-center gap-1">
                  <Plus className="w-4 h-4" /> Add Floor + Tables
                </button>
              </form>

              {floorBoard?.floors?.map((f: any) => (
                <div key={f.id} className="bg-white rounded-2xl border border-slate-200 p-5 shadow-sm space-y-3">
                  <div className="flex items-center justify-between">
                    <h2 className="font-bold text-slate-900">
                      {f.name} ({f.tables.length} tables)
                    </h2>
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-5 gap-3">
                    {f.tables.map((t: any) => {
                      const meta = TABLE_STATUS_META[t.status] || TABLE_STATUS_META.AVAILABLE;
                      const base = (qrBaseUrl || resolveLiveQrBaseUrl()).replace(/\/$/, "");
                      const thumbSrc = t.qr_token
                        ? `${API_V1}/public/qr/${t.qr_token}/svg?base_url=${encodeURIComponent(base)}`
                        : null;
                      return (
                        <div key={t.id} className={`p-3 rounded-xl border ${meta.bg} flex flex-col justify-between gap-2`}>
                          <div>
                            <div className="flex items-center justify-between">
                              <span className="font-bold text-slate-900 text-sm">{t.code}</span>
                              <span className={`w-2.5 h-2.5 rounded-full ${meta.dot}`} />
                            </div>
                            <div className="text-xs text-slate-500">{t.capacity} seats</div>
                            <div className={`text-[11px] font-semibold mt-1 ${meta.text}`}>{meta.label}</div>
                          </div>
                          {thumbSrc && (
                            <button
                              type="button"
                              onClick={() =>
                                setActiveQrModal({ code: t.code, name: t.name, floor: f.name, token: t.qr_token })
                              }
                              className="bg-white p-2 rounded-lg border border-black/10 flex flex-col items-center gap-1 hover:shadow-sm transition"
                            >
                              <img src={thumbSrc} alt={`QR ${t.code}`} className="w-24 h-24" />
                              <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-teal-800 no-print">
                                <QrCode className="w-3 h-3" /> Enlarge / Download
                              </span>
                            </button>
                          )}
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
              <h1 className="text-2xl font-bold text-slate-900">Reservations &amp; Waitlist</h1>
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
                  }, "Reservation confirmed with optimal table allocation.");
                }}
                className="bg-white rounded-2xl border border-slate-200 p-4 shadow-sm grid grid-cols-1 sm:grid-cols-5 gap-3"
              >
                <input required value={resGuest} onChange={(e) => setResGuest(e.target.value)} placeholder="Guest Name" className="px-3 py-2 rounded-xl border border-slate-300 text-sm" />
                <input required value={resPhone} onChange={(e) => setResPhone(e.target.value)} placeholder="Phone" className="px-3 py-2 rounded-xl border border-slate-300 text-sm" />
                <input type="number" min="1" max="20" value={resParty} onChange={(e) => setResParty(e.target.value)} placeholder="Party" className="px-3 py-2 rounded-xl border border-slate-300 text-sm" />
                <input type="datetime-local" value={resTime} onChange={(e) => setResTime(e.target.value)} className="px-3 py-2 rounded-xl border border-slate-300 text-sm" />
                <button disabled={busy} className="px-4 py-2 rounded-xl bg-teal-700 text-white text-sm font-semibold">
                  Book Table
                </button>
              </form>

              <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-sm">
                <h2 className="font-bold text-slate-900 mb-3">Upcoming Reservations ({reservations.length})</h2>
                {reservations.length === 0 ? (
                  <p className="text-sm text-slate-500 py-6 text-center">No reservations scheduled yet.</p>
                ) : (
                  <div className="divide-y divide-slate-100">
                    {reservations.map((r) => (
                      <div key={r.id} className="py-3 flex flex-wrap items-center justify-between gap-3 text-sm">
                        <div>
                          <div className="font-bold text-slate-900">
                            {r.guest_name} (Party of {r.party_size}) · Code:{" "}
                            <span className="font-mono text-teal-700">{r.reservation_code}</span>
                          </div>
                          <div className="text-xs text-slate-500">
                            Table {r.table_code} · {new Date(r.start_time).toLocaleString()} · Status: <strong>{r.status}</strong>
                          </div>
                        </div>
                        <div className="flex gap-2">
                          {r.status === "CONFIRMED" && (
                            <>
                              <button
                                onClick={() => run(() => apiRequest(API_V1, `/reservations/${r.id}/check-in`, { method: "POST", token: accessToken }), "Guest checked in.")}
                                className="px-3 py-1.5 rounded-lg bg-emerald-600 text-white text-xs font-semibold"
                              >
                                Check In
                              </button>
                              <button
                                onClick={() => run(() => apiRequest(API_V1, `/reservations/${r.id}/cancel`, { method: "POST", token: accessToken }), "Reservation cancelled.")}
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

              {waitlist.length > 0 && (
                <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-sm">
                  <h2 className="font-bold text-slate-900 mb-3">Active Waitlist ({waitlist.length})</h2>
                  {waitlist.map((w) => (
                    <div key={w.id} className="py-2 text-sm flex justify-between">
                      <span>#{w.position} {w.guest_name} ({w.party_size} guests)</span>
                      <span className="text-xs text-slate-500">{w.estimate_note}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* MENU & PRICES */}
          {tab === "menu" && (
            <div className="space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h1 className="text-2xl font-bold text-slate-900">Menu &amp; Price Management ({menuItems.length} dishes)</h1>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Managers &amp; Admins can add categories, add dishes with prices, update prices anytime, or mark items out of stock. Changes update the live QR menu immediately without altering past bills.
                  </p>
                </div>
              </div>

              {hasPermission("menu:write") ? (
                <div className="space-y-4">
                  {/* Quick Add Category */}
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
                    className="bg-white rounded-2xl border border-slate-200 p-4 shadow-sm flex flex-wrap items-center gap-3"
                  >
                    <input
                      required
                      value={newCategoryName}
                      onChange={(e) => setNewCategoryName(e.target.value)}
                      placeholder="New category name (e.g. Desserts, Chinese, Breads)..."
                      className="flex-1 min-w-[220px] px-3 py-2 rounded-xl border border-slate-300 text-sm"
                    />
                    <button disabled={busy} className="px-4 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-sm font-semibold inline-flex items-center gap-1.5">
                      <Plus className="w-4 h-4" /> Add Category
                    </button>
                  </form>

                  {/* Add Dish & Price Form */}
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
                          },
                        });
                        setItemName("");
                        setItemPrice("");
                        setItemDesc("");
                      }, "Dish and price added to the live QR menu!");
                    }}
                    className="bg-white rounded-2xl border border-slate-200 p-5 shadow-sm space-y-3"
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
                        placeholder="Dish Name (e.g. Butter Chicken)"
                        className="px-3 py-2 rounded-xl border border-slate-300 text-sm"
                      />
                      <input
                        required
                        type="number"
                        step="0.01"
                        min="0"
                        value={itemPrice}
                        onChange={(e) => setItemPrice(e.target.value)}
                        placeholder="Price in ₹ (e.g. 320)"
                        className="px-3 py-2 rounded-xl border border-slate-300 text-sm"
                      />
                      <select
                        value={itemDiet}
                        onChange={(e) => setItemDiet(e.target.value)}
                        aria-label="Dietary Type"
                        className="px-3 py-2 rounded-xl border border-slate-300 text-sm bg-white"
                      >
                        <option value="VEG">🟢 Veg</option>
                        <option value="NON_VEG">🔴 Non-Veg</option>
                        <option value="EGGETARIAN">🥚 Eggetarian</option>
                        <option value="VEGAN">🌱 Vegan</option>
                      </select>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
                      <input
                        value={itemDesc}
                        onChange={(e) => setItemDesc(e.target.value)}
                        placeholder="Short description (optional)"
                        className="sm:col-span-2 px-3 py-2 rounded-xl border border-slate-300 text-sm"
                      />
                      <select
                        value={itemStation}
                        onChange={(e) => setItemStation(e.target.value)}
                        aria-label="Kitchen Station"
                        className="px-3 py-2 rounded-xl border border-slate-300 text-sm bg-white"
                      >
                        <option value="MAIN">Station: MAIN</option>
                        <option value="TANDOOR">Station: TANDOOR</option>
                        <option value="GRILL">Station: GRILL</option>
                        <option value="BAR">Station: BAR</option>
                        <option value="DESSERT">Station: DESSERT</option>
                      </select>
                      <div className="flex gap-2">
                        <input
                          type="number"
                          min="1"
                          max="180"
                          value={itemPrepMins}
                          onChange={(e) => setItemPrepMins(e.target.value)}
                          title="Prep time in minutes"
                          className="w-20 px-2.5 py-2 rounded-xl border border-slate-300 text-sm"
                        />
                        <button
                          disabled={busy}
                          className="flex-1 px-4 py-2 rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-sm font-semibold"
                        >
                          + Add Dish
                        </button>
                      </div>
                    </div>
                  </form>
                </div>
              ) : (
                <div className="p-3.5 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 text-xs">
                  View-only mode: only Restaurant Owners, Admins, and Managers can add or update menu items and prices.
                </div>
              )}

              {/* Category Filter Pills */}
              {categories.length > 0 && (
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => setMenuCategoryFilter("ALL")}
                    className={`px-3 py-1.5 rounded-full text-xs font-semibold border ${
                      menuCategoryFilter === "ALL" ? "bg-slate-900 text-white border-slate-900" : "bg-white text-slate-700 border-slate-200"
                    }`}
                  >
                    All Categories ({menuItems.length})
                  </button>
                  {categories.map((c) => (
                    <button
                      type="button"
                      key={c.id}
                      onClick={() => setMenuCategoryFilter(c.id)}
                      className={`px-3 py-1.5 rounded-full text-xs font-semibold border ${
                        menuCategoryFilter === c.id ? "bg-slate-900 text-white border-slate-900" : "bg-white text-slate-700 border-slate-200"
                      }`}
                    >
                      {c.name} ({menuItems.filter((i) => i.category_id === c.id).length})
                    </button>
                  ))}
                </div>
              )}

              {/* Menu Items List with Inline Price & Dish Editor */}
              <div className="bg-white rounded-2xl border border-slate-200 divide-y divide-slate-100 shadow-sm">
                {menuItems.filter((it) => menuCategoryFilter === "ALL" || it.category_id === menuCategoryFilter).length === 0 ? (
                  <p className="p-8 text-center text-sm text-slate-500">No dishes in this category yet.</p>
                ) : (
                  menuItems
                    .filter((it) => menuCategoryFilter === "ALL" || it.category_id === menuCategoryFilter)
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
                              <input
                                required
                                value={editItemName}
                                onChange={(e) => setEditItemName(e.target.value)}
                                className="px-3 py-1.5 rounded-lg border border-slate-300 text-sm"
                                placeholder="Dish Name"
                              />
                              <input
                                required
                                type="number"
                                step="0.01"
                                min="0"
                                value={editItemPrice}
                                onChange={(e) => setEditItemPrice(e.target.value)}
                                className="px-3 py-1.5 rounded-lg border border-slate-300 text-sm"
                                placeholder="Price (₹)"
                              />
                              <select
                                value={editItemDiet}
                                onChange={(e) => setEditItemDiet(e.target.value)}
                                className="px-3 py-1.5 rounded-lg border border-slate-300 text-sm bg-white"
                              >
                                <option value="VEG">Veg</option>
                                <option value="NON_VEG">Non-Veg</option>
                                <option value="EGGETARIAN">Eggetarian</option>
                                <option value="VEGAN">Vegan</option>
                              </select>
                              <input
                                value={editItemDesc}
                                onChange={(e) => setEditItemDesc(e.target.value)}
                                className="px-3 py-1.5 rounded-lg border border-slate-300 text-sm"
                                placeholder="Description"
                              />
                              <div className="flex gap-1.5">
                                <button disabled={busy} className="flex-1 py-1.5 rounded-lg bg-teal-700 text-white text-xs font-bold">
                                  Save
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setEditingItemId(null)}
                                  className="px-2.5 py-1.5 rounded-lg border border-slate-300 text-xs font-semibold"
                                >
                                  Cancel
                                </button>
                              </div>
                            </form>
                          ) : (
                            <div className="flex flex-wrap items-center justify-between gap-3">
                              <div>
                                <div className="flex items-center gap-2">
                                  <span
                                    className={`w-2.5 h-2.5 rounded-full ${
                                      it.dietary_type === "NON_VEG" ? "bg-rose-600" : "bg-emerald-600"
                                    }`}
                                  />
                                  <span className="font-semibold text-slate-900 text-sm">{it.name}</span>
                                  {catName && (
                                    <span className="text-[11px] px-2 py-0.5 rounded-full bg-slate-100 text-slate-600 font-medium">
                                      {catName}
                                    </span>
                                  )}
                                </div>
                                {it.description && <p className="text-xs text-slate-500 mt-0.5">{it.description}</p>}
                                <div className="text-xs text-slate-600 mt-1">
                                  <strong className="text-slate-900 text-sm">
                                    {formatMinorCurrency(it.base_price_minor, currency)}
                                  </strong>{" "}
                                  · {it.dietary_type} · ~{it.prep_time_minutes}m · Station: {it.kitchen_station}
                                </div>
                              </div>

                              <div className="flex items-center gap-2">
                                {hasPermission("menu:write") && (
                                  <>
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
                                      <Pencil className="w-3.5 h-3.5" /> Edit Price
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

          {/* INVENTORY */}
          {tab === "inventory" && inventory && (
            <div className="space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h1 className="text-2xl font-bold text-slate-900">Inventory &amp; Stock Control</h1>
                  <p className="text-xs text-slate-600 mt-0.5">{inventory.recipe_accuracy_note}</p>
                </div>
                <div className="text-right">
                  <div className="text-xs text-slate-500">Total Stock Valuation</div>
                  <div className="text-lg font-extrabold text-slate-900">
                    {formatMinorCurrency(inventory.total_stock_valuation_minor, currency)}
                  </div>
                </div>
              </div>

              {hasPermission("inventory:write") && (
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    run(async () => {
                      await apiRequest(API_V1, "/inventory/ingredients", {
                        method: "POST",
                        token: accessToken,
                        body: {
                          branch_id: branchId,
                          name: ingName,
                          unit: ingUnit,
                          initial_stock: ingStock,
                          low_stock_threshold: "3.000",
                          unit_cost_minor: 20000,
                        },
                      });
                      setIngName("");
                    }, "Ingredient added.");
                  }}
                  className="bg-white rounded-2xl border border-slate-200 p-4 shadow-sm grid grid-cols-1 sm:grid-cols-4 gap-3"
                >
                  <input required value={ingName} onChange={(e) => setIngName(e.target.value)} placeholder="Ingredient (e.g. Paneer)" className="px-3 py-2 rounded-xl border border-slate-300 text-sm" />
                  <input required type="number" step="0.5" value={ingStock} onChange={(e) => setIngStock(e.target.value)} placeholder="Opening Qty" className="px-3 py-2 rounded-xl border border-slate-300 text-sm" />
                  <select value={ingUnit} onChange={(e) => setIngUnit(e.target.value)} className="px-3 py-2 rounded-xl border border-slate-300 text-sm bg-white">
                    <option value="kg">kg</option>
                    <option value="l">liters</option>
                    <option value="pcs">pieces</option>
                  </select>
                  <button disabled={busy} className="px-4 py-2 rounded-xl bg-teal-700 text-white text-sm font-semibold">
                    + Add Ingredient
                  </button>
                </form>
              )}

              <div className="bg-white rounded-2xl border border-slate-200 divide-y divide-slate-100 shadow-sm">
                {inventory.ingredients.length === 0 ? (
                  <p className="p-8 text-center text-sm text-slate-500">No ingredients tracked yet.</p>
                ) : (
                  inventory.ingredients.map((i: any) => (
                    <div key={i.id} className="p-4 flex items-center justify-between gap-3">
                      <div>
                        <div className="font-semibold text-sm text-slate-900">{i.name}</div>
                        <div className="text-xs text-slate-500">
                          Stock: <strong>{i.current_stock} {i.unit}</strong> (Alert below {i.low_stock_threshold} {i.unit})
                        </div>
                      </div>
                      <span className={`px-2.5 py-1 rounded-full text-xs font-bold ${i.is_low_stock ? "bg-rose-100 text-rose-800" : "bg-emerald-100 text-emerald-800"}`}>
                        {i.is_low_stock ? "Low Stock" : "Healthy"}
                      </span>
                    </div>
                  ))
                )}
              </div>
            </div>
          )}

          {/* EMPLOYEES */}
          {tab === "employees" && (
            <div className="space-y-5">
              <h1 className="text-2xl font-bold text-slate-900">Team &amp; Staff Access ({employees.length})</h1>
              {hasPermission("employees:write") && (
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    run(async () => {
                      await apiRequest(API_V1, "/employees", {
                        method: "POST",
                        token: accessToken,
                        body: {
                          full_name: empName,
                          email: empEmail,
                          password: empPass,
                          role: empRole,
                          branch_id: branchId || null,
                        },
                      });
                      setEmpName("");
                      setEmpEmail("");
                      setEmpPass("");
                    }, "Team member added with role-scoped permissions.");
                  }}
                  className="bg-white rounded-2xl border border-slate-200 p-4 shadow-sm grid grid-cols-1 sm:grid-cols-5 gap-3"
                >
                  <input required value={empName} onChange={(e) => setEmpName(e.target.value)} placeholder="Full Name" className="px-3 py-2 rounded-xl border border-slate-300 text-sm" />
                  <input required type="email" value={empEmail} onChange={(e) => setEmpEmail(e.target.value)} placeholder="Email" className="px-3 py-2 rounded-xl border border-slate-300 text-sm" />
                  <input required type="password" minLength={8} value={empPass} onChange={(e) => setEmpPass(e.target.value)} placeholder="Password (8+)" className="px-3 py-2 rounded-xl border border-slate-300 text-sm" />
                  <select value={empRole} onChange={(e) => setEmpRole(e.target.value)} className="px-3 py-2 rounded-xl border border-slate-300 text-sm bg-white">
                    <option value="BRANCH_MANAGER">Branch Manager</option>
                    <option value="FLOOR_MANAGER">Floor Manager</option>
                    <option value="CASHIER">Cashier</option>
                    <option value="KITCHEN_MANAGER">Kitchen Manager</option>
                    <option value="KITCHEN_STAFF">Kitchen Staff</option>
                    <option value="WAITER">Waiter</option>
                    <option value="INVENTORY_MANAGER">Inventory Manager</option>
                  </select>
                  <button disabled={busy} className="px-4 py-2 rounded-xl bg-teal-700 text-white text-sm font-semibold">
                    + Add Staff
                  </button>
                </form>
              )}

              <div className="bg-white rounded-2xl border border-slate-200 divide-y divide-slate-100 shadow-sm">
                {employees.map((e) => (
                  <div key={e.id} className="p-4 flex items-center justify-between gap-3">
                    <div>
                      <div className="font-semibold text-sm text-slate-900">{e.full_name}</div>
                      <div className="text-xs text-slate-500">
                        {e.email} · {e.roles.map((r: any) => r.role.replaceAll("_", " ")).join(", ")}
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      <span className={`px-2.5 py-1 rounded-full text-xs font-bold ${e.is_active ? "bg-emerald-100 text-emerald-800" : "bg-slate-200 text-slate-600"}`}>
                        {e.is_active ? "Active" : "Deactivated"}
                      </span>
                      {e.id !== user?.id && e.is_active && hasPermission("employees:write") && (
                        <button
                          onClick={() => run(() => apiRequest(API_V1, `/employees/${e.id}/deactivate`, { method: "POST", token: accessToken }), "Employee deactivated and active sessions revoked.")}
                          className="px-3 py-1 rounded-lg border border-rose-300 text-rose-700 text-xs font-semibold"
                        >
                          Revoke Access
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* SETTINGS */}
          {tab === "settings" && restaurant && (
            <div className="bg-white rounded-2xl border border-slate-200 p-6 shadow-sm space-y-4 max-w-2xl">
              <h1 className="text-xl font-bold text-slate-900">Restaurant Settings &amp; India GST Configuration</h1>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-sm">
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1">Restaurant Name</label>
                  <input
                    value={restaurant.name || ""}
                    onChange={(e) => setRestaurant({ ...restaurant, name: e.target.value })}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1">GSTIN</label>
                  <input
                    value={restaurant.gstin || ""}
                    onChange={(e) => setRestaurant({ ...restaurant, gstin: e.target.value })}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1">Default GST Rate (bps, e.g. 500 = 5%)</label>
                  <input
                    type="number"
                    value={restaurant.default_tax_rate_bps}
                    onChange={(e) => setRestaurant({ ...restaurant, default_tax_rate_bps: parseInt(e.target.value || "0", 10) })}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1">Brand Primary Color</label>
                  <input
                    type="color"
                    value={restaurant.brand_primary_color || "#0F766E"}
                    onChange={(e) => setRestaurant({ ...restaurant, brand_primary_color: e.target.value })}
                    className="w-full h-10 rounded-xl border border-slate-300"
                  />
                </div>
              </div>
              <label className="flex items-center gap-2 text-sm text-slate-700">
                <input
                  type="checkbox"
                  checked={restaurant.tax_inclusive}
                  onChange={(e) => setRestaurant({ ...restaurant, tax_inclusive: e.target.checked })}
                />
                Menu prices are tax-inclusive
              </label>
              <button
                disabled={busy}
                onClick={() =>
                  run(
                    () =>
                      apiRequest(API_V1, "/restaurant", {
                        method: "PATCH",
                        token: accessToken,
                        body: {
                          name: restaurant.name,
                          gstin: restaurant.gstin || null,
                          default_tax_rate_bps: restaurant.default_tax_rate_bps,
                          brand_primary_color: restaurant.brand_primary_color,
                          tax_inclusive: restaurant.tax_inclusive,
                        },
                      }),
                    "Restaurant settings updated."
                  )
                }
                className="px-5 py-2.5 rounded-xl bg-teal-700 text-white text-sm font-semibold"
              >
                Save Settings
              </button>
            </div>
          )}
        </main>
      </div>
    </div>
  );
}
