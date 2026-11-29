"use client";

import React, { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { apiRequest } from "@dineos/api-client";
import { CheckCircle2, Circle, Loader2, Rocket, ArrowRight } from "lucide-react";
import { API_V1 } from "@/lib/config";
import { useAuth } from "@/lib/auth-context";
import { TopNav } from "@/components/TopNav";
import { resolveLiveQrBaseUrl } from "@/components/QrCodeModal";

export default function OnboardingPage() {
  const { accessToken, loading, refreshProfile } = useAuth();
  const router = useRouter();
  const [progress, setProgress] = useState<any>(null);
  const [branches, setBranches] = useState<any[]>([]);
  const [floors, setFloors] = useState<any[]>([]);
  const [categories, setCategories] = useState<any[]>([]);
  const [qrList, setQrList] = useState<any[]>([]);
  const [qrBaseUrl, setQrBaseUrl] = useState("");
  const [activeStep, setActiveStep] = useState(1);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  // Form states
  const [address, setAddress] = useState("");
  const [phone, setPhone] = useState("");
  const [gstin, setGstin] = useState("");
  const [taxRatePct, setTaxRatePct] = useState("5");
  const [branchName, setBranchName] = useState("Main Branch");
  const [branchCode, setBranchCode] = useState("MAIN");
  const [floorName, setFloorName] = useState("Floor 1");
  const [tableCount, setTableCount] = useState("10");
  const [tableCapacity, setTableCapacity] = useState("4");
  const [catName, setCatName] = useState("Signature Starters");
  const [dishName, setDishName] = useState("Paneer Tikka");
  const [dishPrice, setDishPrice] = useState("280");
  const [dishDiet, setDishDiet] = useState("VEG");

  const loadState = useCallback(async () => {
    if (!accessToken) return;
    try {
      const [prog, rest, brs, cats, originInfo] = await Promise.all([
        apiRequest<any>(API_V1, "/restaurant/onboarding", { token: accessToken }),
        apiRequest<any>(API_V1, "/restaurant", { token: accessToken }),
        apiRequest<any[]>(API_V1, "/branches", { token: accessToken }),
        apiRequest<any[]>(API_V1, "/menu/categories", { token: accessToken }),
        apiRequest<{ public_app_url: string }>(API_V1, "/public/app-origin").catch(() => ({ public_app_url: "" })),
      ]);
      setProgress(prog);
      setBranches(brs);
      setCategories(cats);
      setQrBaseUrl((prev) => prev || resolveLiveQrBaseUrl(originInfo.public_app_url));
      if (rest.address) setAddress(rest.address);
      if (rest.contact_phone) setPhone(rest.contact_phone);
      if (rest.gstin) setGstin(rest.gstin);
      setTaxRatePct(String((rest.default_tax_rate_bps || 500) / 100));

      if (brs.length > 0) {
        const [fls, qrs] = await Promise.all([
          apiRequest<any[]>(API_V1, `/branches/${brs[0].id}/floors`, { token: accessToken }),
          apiRequest<any[]>(API_V1, `/branches/${brs[0].id}/qr-codes`, { token: accessToken }),
        ]);
        setFloors(fls);
        setQrList(qrs);
      }
    } catch (e: any) {
      setErr(e?.detail || "Failed to load onboarding progress.");
    }
  }, [accessToken]);

  useEffect(() => {
    if (!loading && !accessToken) {
      router.push("/login");
    } else if (accessToken) {
      loadState();
    }
  }, [loading, accessToken, router, loadState]);

  const runAction = async (fn: () => Promise<void>, successText: string, nextStep?: number) => {
    setBusy(true);
    setErr(null);
    setMsg(null);
    try {
      await fn();
      await loadState();
      setMsg(successText);
      if (nextStep) setActiveStep(nextStep);
    } catch (e: any) {
      setErr(e?.detail || e?.message || "Something went wrong.");
    } finally {
      setBusy(false);
    }
  };

  if (loading || !progress) {
    return (
      <div className="min-h-screen flex items-center justify-center text-slate-500">
        <Loader2 className="w-6 h-6 animate-spin mr-2" /> Loading setup wizard...
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-slate-50">
      <TopNav />
      <main className="max-w-5xl mx-auto px-4 sm:px-6 py-8">
        <div className="bg-white rounded-2xl border border-slate-200 p-6 mb-6 shadow-sm">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div>
              <h1 className="text-2xl font-bold text-slate-900">Guided Restaurant Setup</h1>
              <p className="text-sm text-slate-600 mt-1">
                Complete these quick steps to get your tables, digital menu, and QR codes live. Your progress is saved automatically.
              </p>
            </div>
            <div className="text-right">
              <div className="text-2xl font-extrabold text-teal-700">{progress.progress_percent}%</div>
              <div className="text-xs text-slate-500">Setup Complete</div>
            </div>
          </div>
          <div className="mt-4 h-2.5 rounded-full bg-slate-100 overflow-hidden">
            <div
              className="h-full bg-teal-600 transition-all duration-300"
              style={{ width: `${progress.progress_percent}%` }}
            />
          </div>
          <div className="mt-5 grid grid-cols-2 sm:grid-cols-6 gap-2">
            {[
              { n: 1, label: "1. Profile & GST", done: progress.steps[0]?.completed },
              { n: 2, label: "2. Branch", done: progress.steps[1]?.completed },
              { n: 3, label: "3. Floors & Tables", done: progress.steps[2]?.completed },
              { n: 4, label: "4. Digital Menu", done: progress.steps[3]?.completed },
              { n: 5, label: "5. QR Codes", done: progress.steps[5]?.completed },
              { n: 6, label: "6. Go Live", done: progress.onboarding_completed },
            ].map((s) => (
              <button
                key={s.n}
                onClick={() => setActiveStep(s.n)}
                className={`p-2.5 rounded-xl border text-left text-xs font-medium flex items-center gap-1.5 transition ${
                  activeStep === s.n
                    ? "border-teal-600 bg-teal-50 text-teal-900"
                    : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
                }`}
              >
                {s.done ? (
                  <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                ) : (
                  <Circle className="w-4 h-4 text-slate-300 shrink-0" />
                )}
                <span className="truncate">{s.label}</span>
              </button>
            ))}
          </div>
        </div>

        {msg && <div className="mb-4 p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-sm">{msg}</div>}
        {err && <div className="mb-4 p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-sm">{err}</div>}

        <div className="bg-white rounded-2xl border border-slate-200 p-6 shadow-sm">
          {activeStep === 1 && (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                runAction(
                  async () => {
                    await apiRequest(API_V1, "/restaurant", {
                      method: "PATCH",
                      token: accessToken,
                      body: {
                        address,
                        contact_phone: phone,
                        gstin: gstin || null,
                        default_tax_rate_bps: Math.round(parseFloat(taxRatePct || "0") * 100),
                        onboarding_step: 2,
                      },
                    });
                  },
                  "Restaurant profile & GST configuration saved.",
                  2
                );
              }}
              className="space-y-4 max-w-lg"
            >
              <h2 className="text-lg font-bold text-slate-900">Step 1: Restaurant Details &amp; Tax Setup</h2>
              <div>
                <label className="block text-sm font-medium text-slate-700 mb-1">Restaurant Address</label>
                <input
                  required
                  value={address}
                  onChange={(e) => setAddress(e.target.value)}
                  placeholder="123 Jubilee Hills, Hyderabad"
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-sm font-medium text-slate-700 mb-1">Contact Phone</label>
                  <input
                    required
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    placeholder="+91 9876543210"
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-sm font-medium text-slate-700 mb-1">Default GST Rate (%)</label>
                  <input
                    type="number"
                    step="0.5"
                    min="0"
                    max="28"
                    value={taxRatePct}
                    onChange={(e) => setTaxRatePct(e.target.value)}
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm"
                  />
                </div>
              </div>
              <div>
                <label className="block text-sm font-medium text-slate-700 mb-1">GSTIN (Optional)</label>
                <input
                  value={gstin}
                  onChange={(e) => setGstin(e.target.value)}
                  placeholder="36ABCDE1234F1Z5"
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm"
                />
              </div>
              <button disabled={busy} className="px-5 py-2.5 rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-sm font-semibold inline-flex items-center gap-2">
                Save &amp; Continue <ArrowRight className="w-4 h-4" />
              </button>
            </form>
          )}

          {activeStep === 2 && (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                runAction(
                  async () => {
                    await apiRequest(API_V1, "/branches", {
                      method: "POST",
                      token: accessToken,
                      body: { name: branchName, code: branchCode, address },
                    });
                  },
                  "Branch created successfully.",
                  3
                );
              }}
              className="space-y-4 max-w-lg"
            >
              <h2 className="text-lg font-bold text-slate-900">Step 2: Create Your Branch</h2>
              {branches.length > 0 && (
                <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 text-sm">
                  Existing branches: <strong>{branches.map((b) => b.name).join(", ")}</strong>
                </div>
              )}
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-sm font-medium text-slate-700 mb-1">Branch Name</label>
                  <input
                    required
                    value={branchName}
                    onChange={(e) => setBranchName(e.target.value)}
                    placeholder="Hyderabad Main"
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-sm font-medium text-slate-700 mb-1">Short Code</label>
                  <input
                    required
                    value={branchCode}
                    onChange={(e) => setBranchCode(e.target.value)}
                    placeholder="HYD1"
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm uppercase"
                  />
                </div>
              </div>
              <div className="flex gap-3">
                <button disabled={busy} className="px-5 py-2.5 rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-sm font-semibold">
                  Create Branch
                </button>
                {branches.length > 0 && (
                  <button type="button" onClick={() => setActiveStep(3)} className="px-4 py-2.5 rounded-xl border border-slate-300 text-sm font-medium">
                    Next Step →
                  </button>
                )}
              </div>
            </form>
          )}

          {activeStep === 3 && (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (!branches[0]) {
                  setErr("Create a branch first in Step 2.");
                  return;
                }
                runAction(
                  async () => {
                    const floor = await apiRequest<any>(API_V1, `/branches/${branches[0].id}/floors`, {
                      method: "POST",
                      token: accessToken,
                      body: { name: floorName, floor_number: floors.length + 1, sort_order: floors.length },
                    });
                    await apiRequest(API_V1, `/floors/${floor.id}/tables/bulk`, {
                      method: "POST",
                      token: accessToken,
                      body: {
                        count: parseInt(tableCount, 10) || 5,
                        prefix: `F${floors.length + 1}T`,
                        start_number: 1,
                        capacity: parseInt(tableCapacity, 10) || 4,
                      },
                    });
                  },
                  "Floor, tables, and unique opaque QR codes created automatically!",
                  4
                );
              }}
              className="space-y-4 max-w-lg"
            >
              <h2 className="text-lg font-bold text-slate-900">Step 3: Add Floors &amp; Bulk Create Tables</h2>
              <p className="text-sm text-slate-600">
                Every table automatically gets its own secure, unique QR code. You have{" "}
                <strong>{progress.counts.floors} floor(s)</strong> and <strong>{progress.counts.tables} table(s)</strong>.
              </p>
              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label className="block text-sm font-medium text-slate-700 mb-1">Floor Name</label>
                  <input
                    required
                    value={floorName}
                    onChange={(e) => setFloorName(e.target.value)}
                    className="w-full px-3 py-2.5 rounded-xl border border-slate-300 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-sm font-medium text-slate-700 mb-1">Number of Tables</label>
                  <input
                    type="number"
                    min="1"
                    max="100"
                    value={tableCount}
                    onChange={(e) => setTableCount(e.target.value)}
                    className="w-full px-3 py-2.5 rounded-xl border border-slate-300 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-sm font-medium text-slate-700 mb-1">Seats / Table</label>
                  <input
                    type="number"
                    min="1"
                    max="20"
                    value={tableCapacity}
                    onChange={(e) => setTableCapacity(e.target.value)}
                    className="w-full px-3 py-2.5 rounded-xl border border-slate-300 text-sm"
                  />
                </div>
              </div>
              <div className="flex gap-3">
                <button disabled={busy} className="px-5 py-2.5 rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-sm font-semibold">
                  Create Floor &amp; Tables
                </button>
                {progress.counts.tables > 0 && (
                  <button type="button" onClick={() => setActiveStep(4)} className="px-4 py-2.5 rounded-xl border border-slate-300 text-sm font-medium">
                    Next Step →
                  </button>
                )}
              </div>
            </form>
          )}

          {activeStep === 4 && (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                runAction(
                  async () => {
                    let catId = categories.find((c) => c.name.toLowerCase() === catName.trim().toLowerCase())?.id;
                    if (!catId) {
                      const cat = await apiRequest<any>(API_V1, "/menu/categories", {
                        method: "POST",
                        token: accessToken,
                        body: { name: catName },
                      });
                      catId = cat.id;
                    }
                    await apiRequest(API_V1, "/menu/items", {
                      method: "POST",
                      token: accessToken,
                      body: {
                        category_id: catId,
                        name: dishName,
                        base_price_minor: Math.round(parseFloat(dishPrice || "0") * 100),
                        dietary_type: dishDiet,
                        prep_time_minutes: 15,
                      },
                    });
                  },
                  "Menu item added!",
                  5
                );
              }}
              className="space-y-4 max-w-lg"
            >
              <h2 className="text-lg font-bold text-slate-900">Step 4: Add Your First Menu Item</h2>
              <p className="text-sm text-slate-600">
                Currently <strong>{progress.counts.categories}</strong> categories and <strong>{progress.counts.menu_items}</strong> dishes.
              </p>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-sm font-medium text-slate-700 mb-1">Category Name</label>
                  <input required value={catName} onChange={(e) => setCatName(e.target.value)} className="w-full px-3 py-2.5 rounded-xl border border-slate-300 text-sm" />
                </div>
                <div>
                  <label className="block text-sm font-medium text-slate-700 mb-1">Dish Name</label>
                  <input required value={dishName} onChange={(e) => setDishName(e.target.value)} className="w-full px-3 py-2.5 rounded-xl border border-slate-300 text-sm" />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-sm font-medium text-slate-700 mb-1">Price (₹)</label>
                  <input required type="number" step="1" min="1" value={dishPrice} onChange={(e) => setDishPrice(e.target.value)} className="w-full px-3 py-2.5 rounded-xl border border-slate-300 text-sm" />
                </div>
                <div>
                  <label className="block text-sm font-medium text-slate-700 mb-1">Dietary Label</label>
                  <select value={dishDiet} onChange={(e) => setDishDiet(e.target.value)} className="w-full px-3 py-2.5 rounded-xl border border-slate-300 text-sm bg-white">
                    <option value="VEG">Vegetarian</option>
                    <option value="NON_VEG">Non-Vegetarian</option>
                    <option value="EGGETARIAN">Eggetarian</option>
                    <option value="VEGAN">Vegan</option>
                  </select>
                </div>
              </div>
              <div className="flex gap-3">
                <button disabled={busy} className="px-5 py-2.5 rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-sm font-semibold">
                  Add Dish
                </button>
                {progress.counts.menu_items > 0 && (
                  <button type="button" onClick={() => setActiveStep(5)} className="px-4 py-2.5 rounded-xl border border-slate-300 text-sm font-medium">
                    View QR Codes →
                  </button>
                )}
              </div>
            </form>
          )}

          {activeStep === 5 && (
            <div className="space-y-4">
              <div className="flex items-center justify-between flex-wrap gap-3">
                <div>
                  <h2 className="text-lg font-bold text-slate-900">Step 5: Your Real Scannable Table QR Codes ({qrList.length})</h2>
                  <p className="text-sm text-slate-600">Scan any QR code directly with a real smartphone camera or print this sheet for your tables.</p>
                </div>
                <div className="flex items-center gap-2">
                  <input
                    value={qrBaseUrl}
                    onChange={(e) => setQrBaseUrl(e.target.value)}
                    placeholder="https://your-domain.com"
                    className="px-3 py-2 rounded-xl border border-slate-300 text-xs font-mono w-60"
                    title="Public Base URL encoded into QR codes"
                  />
                  <button
                    onClick={() => window.print()}
                    className="px-4 py-2 rounded-xl border border-slate-300 text-sm font-semibold hover:bg-slate-50 no-print"
                  >
                    Print QR Sheet
                  </button>
                </div>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-4 max-h-[28rem] overflow-y-auto pr-1">
                {qrList.map((q) => {
                  const base = (qrBaseUrl || resolveLiveQrBaseUrl()).replace(/\/$/, "");
                  const svgSrc = `${API_V1}/public/qr/${q.token}/svg?base_url=${encodeURIComponent(base)}`;
                  const scanHref = `${base}/q/${q.token}`;
                  return (
                    <div key={q.id} className="p-3 rounded-xl border border-slate-200 bg-white flex flex-col items-center text-center gap-2">
                      <img src={svgSrc} alt={`QR code for ${q.table_code}`} className="w-32 h-32" />
                      <div className="text-sm font-bold text-slate-900">{q.table_code}</div>
                      <div className="text-xs text-slate-500">{q.floor_name}</div>
                      <a
                        href={scanHref}
                        target="_blank"
                        rel="noreferrer"
                        className="text-xs font-semibold text-teal-700 hover:underline no-print"
                      >
                        Open Menu →
                      </a>
                    </div>
                  );
                })}
              </div>
              <button
                onClick={() => setActiveStep(6)}
                className="px-5 py-2.5 rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-sm font-semibold no-print"
              >
                Continue to Launch →
              </button>
            </div>
          )}

          {activeStep === 6 && (
            <div className="space-y-4 max-w-lg">
              <h2 className="text-lg font-bold text-slate-900">Step 6: Open Your Restaurant</h2>
              <p className="text-sm text-slate-600">
                Everything is configured! Click below to mark onboarding complete and open your live Management Dashboard.
              </p>
              <button
                disabled={busy}
                onClick={() =>
                  runAction(async () => {
                    await apiRequest(API_V1, "/restaurant/onboarding/complete", { method: "POST", token: accessToken });
                    await refreshProfile();
                    router.push("/dashboard");
                  }, "Restaurant is now live!")
                }
                className="px-6 py-3 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-bold inline-flex items-center gap-2 shadow-sm"
              >
                <Rocket className="w-4 h-4" /> Open Restaurant for Operations
              </button>
            </div>
          )}
        </div>
      </main>
    </div>
  );
}
