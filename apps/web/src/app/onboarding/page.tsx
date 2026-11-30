"use client";

import React, { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { apiRequest } from "@dineos/api-client";
import { ArrowRight, CheckCircle2, Circle, Loader2, Rocket, Upload } from "lucide-react";
import { API_V1 } from "@/lib/config";
import { useAuth } from "@/lib/auth-context";
import { TopNav } from "@/components/TopNav";
import { resolveLiveQrBaseUrl } from "@/components/QrCodeModal";

export default function OnboardingPage() {
  const { accessToken, loading, refreshProfile, logout } = useAuth();
  const router = useRouter();
  const [progress, setProgress] = useState<any>(null);
  const [restaurant, setRestaurant] = useState<any>(null);
  const [branches, setBranches] = useState<any[]>([]);
  const [floors, setFloors] = useState<any[]>([]);
  const [categories, setCategories] = useState<any[]>([]);
  const [qrList, setQrList] = useState<any[]>([]);
  const [qrBaseUrl, setQrBaseUrl] = useState("");
  const [activeStep, setActiveStep] = useState(1);
  const [busy, setBusy] = useState(false);
  const [loadingWizard, setLoadingWizard] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [ephemeralDbWarning, setEphemeralDbWarning] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  // Clean empty inputs — zero pre-filled sample/fake data!
  const [address, setAddress] = useState("");
  const [phone, setPhone] = useState("");
  const [gstin, setGstin] = useState("");
  const [taxRatePct, setTaxRatePct] = useState("5");
  const [serviceChargePct, setServiceChargePct] = useState("0");
  const [branchName, setBranchName] = useState("");
  const [branchCode, setBranchCode] = useState("");
  const [branchAddress, setBranchAddress] = useState("");
  const [floorName, setFloorName] = useState("");
  const [tableCount, setTableCount] = useState("10");
  const [tableCapacity, setTableCapacity] = useState("4");
  const [catName, setCatName] = useState("");
  const [dishName, setDishName] = useState("");
  const [dishPrice, setDishPrice] = useState("");
  const [dishDiet, setDishDiet] = useState("VEG");
  const [dishDesc, setDishDesc] = useState("");

  const loadState = useCallback(async () => {
    if (!accessToken) return;
    setLoadingWizard(true);
    setLoadError(null);
    try {
      // Single consolidated fast request (replaces 7 separate HTTP round-trips!)
      const prog = await apiRequest<any>(API_V1, "/restaurant/onboarding", { token: accessToken });
      const rest = prog.restaurant || {};
      setProgress(prog);
      setRestaurant(rest);
      setBranches(prog.branches || []);
      setFloors(prog.floors || []);
      setCategories(prog.categories || []);
      setQrList(prog.qr_codes || []);
      setQrBaseUrl((prev) => prev || resolveLiveQrBaseUrl(prog.public_app_url || ""));
      if (rest.address) setAddress(rest.address);
      if (rest.contact_phone) setPhone(rest.contact_phone);
      if (rest.gstin) setGstin(rest.gstin);
      setTaxRatePct(String((rest.default_tax_rate_bps ?? 500) / 100));
      setServiceChargePct(String((rest.service_charge_bps ?? 0) / 100));
    } catch (e: any) {
      const detail = e?.detail || e?.message || "Failed to load setup wizard.";
      setLoadError(detail);
      setErr(detail);
      // Check if Vercel is running without a persistent PostgreSQL database attached
      try {
        const stRes = await fetch("/api/status");
        if (stRes.ok) {
          const st = await stRes.json();
          if (st?.api && st.api.persistent_database === false) {
            setEphemeralDbWarning(true);
          }
        }
      } catch {
        // ignore secondary check failure
      }
    } finally {
      setLoadingWizard(false);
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

  const handleLogoUpload = async (file: File) => {
    if (!accessToken) return;
    setBusy(true);
    setErr(null);
    try {
      const form = new FormData();
      form.append("file", file);
      const res = await fetch(`${API_V1}/restaurant/logo`, {
        method: "POST",
        headers: { Authorization: `Bearer ${accessToken}` },
        body: form,
      });
      if (!res.ok) throw new Error("Upload failed. Use a PNG, JPG, or WebP image under 5 MB.");
      await loadState();
      await refreshProfile();
      setMsg("Restaurant logo uploaded!");
    } catch (e: any) {
      setErr(e?.message || "Could not upload logo.");
    } finally {
      setBusy(false);
    }
  };

  if (loading || (loadingWizard && !progress && !loadError)) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[#f6f8fa] text-slate-500">
        <Loader2 className="w-6 h-6 animate-spin mr-2 text-teal-700" /> Loading setup wizard...
      </div>
    );
  }

  if (!progress) {
    return (
      <div className="min-h-screen bg-[#f6f8fa]">
        <TopNav />
        <main className="max-w-lg mx-auto px-4 py-16">
          <div className="bg-white rounded-3xl border border-slate-200 p-8 shadow-sm space-y-4 text-center">
            <h1 className="text-xl font-extrabold text-slate-900">Could Not Load Setup Wizard</h1>
            <p className="text-sm text-rose-700 bg-rose-50 border border-rose-200 rounded-xl p-3">
              {loadError || "Unable to reach the server."}
            </p>
            {ephemeralDbWarning && (
              <div className="text-left text-xs text-amber-900 bg-amber-50 border border-amber-200 rounded-xl p-3.5 space-y-1">
                <div className="font-bold">Cloud Database Required on Vercel</div>
                <p>
                  This Vercel deployment does not have a persistent PostgreSQL database (<code>DATABASE_URL</code> / <code>POSTGRES_URL</code>) connected yet, so temporary serverless storage resets between requests. Connect a free Neon / Vercel Postgres database in your Vercel Project Storage tab and redeploy.
                </p>
              </div>
            )}
            <div className="flex gap-2.5 pt-2">
              <button
                onClick={() => loadState()}
                className="flex-1 py-2.5 rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-sm font-bold"
              >
                Retry
              </button>
              <button
                onClick={async () => {
                  await logout();
                  router.push("/login");
                }}
                className="flex-1 py-2.5 rounded-xl border border-slate-300 text-slate-700 text-sm font-semibold hover:bg-slate-50"
              >
                Sign In Again
              </button>
            </div>
          </div>
        </main>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#f6f8fa]">
      <TopNav />
      <main className="max-w-5xl mx-auto px-4 sm:px-6 py-8">
        <div className="bg-white rounded-3xl border border-slate-200 p-6 mb-6 shadow-sm">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div>
              <h1 className="text-2xl font-extrabold text-slate-900">Guided Restaurant Setup</h1>
              <p className="text-sm text-slate-600 mt-1">
                Enter your real restaurant details below. Progress saves automatically so you can resume anytime.
              </p>
            </div>
            <div className="text-right">
              <div className="text-3xl font-extrabold text-teal-700 font-mono">{progress.progress_percent}%</div>
              <div className="text-xs text-slate-500 font-medium">Setup Complete</div>
            </div>
          </div>
          <div className="mt-4 h-2.5 rounded-full bg-slate-100 overflow-hidden">
            <div
              className="h-full bg-gradient-to-r from-teal-600 to-emerald-500 transition-all duration-300"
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
                className={`p-2.5 rounded-xl border text-left text-xs font-semibold flex items-center gap-1.5 ${
                  activeStep === s.n
                    ? "border-teal-600 bg-teal-50 text-teal-900 shadow-sm"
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

        {msg && <div className="mb-4 p-3.5 rounded-2xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-sm font-medium">{msg}</div>}
        {err && <div className="mb-4 p-3.5 rounded-2xl bg-rose-50 border border-rose-200 text-rose-700 text-sm font-medium">{err}</div>}

        <div className="bg-white rounded-3xl border border-slate-200 p-6 sm:p-8 shadow-sm">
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
                        address: address.trim(),
                        contact_phone: phone.trim(),
                        gstin: gstin.trim() || null,
                        default_tax_rate_bps: Math.round(parseFloat(taxRatePct || "0") * 100),
                        service_charge_bps: Math.round(parseFloat(serviceChargePct || "0") * 100),
                        onboarding_step: 2,
                      },
                    });
                  },
                  "Restaurant profile & GST configuration saved.",
                  2
                );
              }}
              className="space-y-4 max-w-xl"
            >
              <h2 className="text-xl font-bold text-slate-900">Step 1: Restaurant Profile, Logo &amp; Tax Setup</h2>

              <div className="flex items-center gap-4 p-4 rounded-2xl bg-slate-50 border border-slate-200">
                {restaurant?.logo_url ? (
                  <img src={restaurant.logo_url} alt="Restaurant logo" className="w-14 h-14 rounded-2xl object-cover border border-slate-200" />
                ) : (
                  <div className="w-14 h-14 rounded-2xl bg-slate-200 flex items-center justify-center text-slate-500 text-xs font-bold">
                    Logo
                  </div>
                )}
                <div>
                  <label className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-white border border-slate-300 hover:bg-slate-100 text-xs font-semibold cursor-pointer">
                    <Upload className="w-3.5 h-3.5" /> Upload Restaurant Logo
                    <input
                      type="file"
                      accept="image/png,image/jpeg,image/webp"
                      className="hidden"
                      onChange={(e) => {
                        const f = e.target.files?.[0];
                        if (f) handleLogoUpload(f);
                      }}
                    />
                  </label>
                  <p className="text-[11px] text-slate-500 mt-1">PNG, JPG, or WebP (max 5 MB). Displayed on your customer QR menu.</p>
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold uppercase text-slate-600 mb-1">Full Address</label>
                <input
                  required
                  value={address}
                  onChange={(e) => setAddress(e.target.value)}
                  placeholder="Enter your restaurant street address & city"
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm"
                />
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-semibold uppercase text-slate-600 mb-1">Contact Phone</label>
                  <input
                    required
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    placeholder="+91 98765 43210"
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold uppercase text-slate-600 mb-1">Default GST (%)</label>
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
                <div>
                  <label className="block text-xs font-semibold uppercase text-slate-600 mb-1">Service Charge (%)</label>
                  <input
                    type="number"
                    step="0.5"
                    min="0"
                    max="25"
                    value={serviceChargePct}
                    onChange={(e) => setServiceChargePct(e.target.value)}
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm"
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-semibold uppercase text-slate-600 mb-1">GSTIN (Optional)</label>
                <input
                  value={gstin}
                  onChange={(e) => setGstin(e.target.value)}
                  placeholder="e.g. 36ABCDE1234F1Z5"
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm uppercase font-mono"
                />
              </div>
              <button disabled={busy} className="px-5 py-2.5 rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-sm font-bold inline-flex items-center gap-2">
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
                      body: {
                        name: branchName.trim(),
                        code: branchCode.trim().toUpperCase(),
                        address: branchAddress.trim() || address || undefined,
                      },
                    });
                    setBranchName("");
                    setBranchCode("");
                    setBranchAddress("");
                  },
                  "Branch created successfully.",
                  3
                );
              }}
              className="space-y-4 max-w-xl"
            >
              <h2 className="text-xl font-bold text-slate-900">Step 2: Create Your Branch</h2>
              {branches.length > 0 && (
                <div className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 text-sm text-emerald-900">
                  Active branches: <strong>{branches.map((b) => `${b.name} (${b.code})`).join(", ")}</strong>
                </div>
              )}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold uppercase text-slate-600 mb-1">Branch Name</label>
                  <input
                    required
                    value={branchName}
                    onChange={(e) => setBranchName(e.target.value)}
                    placeholder="e.g. Hyderabad - Jubilee Hills"
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold uppercase text-slate-600 mb-1">Short Code</label>
                  <input
                    required
                    value={branchCode}
                    onChange={(e) => setBranchCode(e.target.value)}
                    placeholder="e.g. HYD1"
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm uppercase font-mono"
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-semibold uppercase text-slate-600 mb-1">Branch Address (Optional)</label>
                <input
                  value={branchAddress}
                  onChange={(e) => setBranchAddress(e.target.value)}
                  placeholder="Leave blank to use main restaurant address"
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm"
                />
              </div>
              <div className="flex gap-3">
                <button disabled={busy} className="px-5 py-2.5 rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-sm font-bold">
                  Create Branch
                </button>
                {branches.length > 0 && (
                  <button type="button" onClick={() => setActiveStep(3)} className="px-4 py-2.5 rounded-xl border border-slate-300 text-sm font-semibold">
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
                      body: { name: floorName.trim(), floor_number: floors.length + 1, sort_order: floors.length },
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
                    setFloorName("");
                  },
                  "Floor, tables, and unique opaque QR codes created automatically!",
                  4
                );
              }}
              className="space-y-4 max-w-xl"
            >
              <h2 className="text-xl font-bold text-slate-900">Step 3: Add Floors &amp; Bulk Create Tables</h2>
              <p className="text-sm text-slate-600">
                Every table automatically gets its own secure, scannable QR code. Configured so far:{" "}
                <strong>{progress.counts.floors} floor(s)</strong> and <strong>{progress.counts.tables} table(s)</strong>.
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-semibold uppercase text-slate-600 mb-1">Floor Name</label>
                  <input
                    required
                    value={floorName}
                    onChange={(e) => setFloorName(e.target.value)}
                    placeholder="e.g. Ground Floor"
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold uppercase text-slate-600 mb-1">Tables Count</label>
                  <input
                    type="number"
                    min="1"
                    max="100"
                    value={tableCount}
                    onChange={(e) => setTableCount(e.target.value)}
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold uppercase text-slate-600 mb-1">Seats / Table</label>
                  <input
                    type="number"
                    min="1"
                    max="20"
                    value={tableCapacity}
                    onChange={(e) => setTableCapacity(e.target.value)}
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm"
                  />
                </div>
              </div>
              <div className="flex gap-3">
                <button disabled={busy} className="px-5 py-2.5 rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-sm font-bold">
                  Create Floor &amp; Generate QRs
                </button>
                {progress.counts.tables > 0 && (
                  <button type="button" onClick={() => setActiveStep(4)} className="px-4 py-2.5 rounded-xl border border-slate-300 text-sm font-semibold">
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
                        body: { name: catName.trim() },
                      });
                      catId = cat.id;
                    }
                    await apiRequest(API_V1, "/menu/items", {
                      method: "POST",
                      token: accessToken,
                      body: {
                        category_id: catId,
                        name: dishName.trim(),
                        description: dishDesc.trim() || undefined,
                        base_price_minor: Math.round(parseFloat(dishPrice || "0") * 100),
                        dietary_type: dishDiet,
                        prep_time_minutes: 15,
                      },
                    });
                    setDishName("");
                    setDishPrice("");
                    setDishDesc("");
                  },
                  "Dish added to your live digital menu! Add more dishes or continue to QR codes."
                );
              }}
              className="space-y-4 max-w-xl"
            >
              <h2 className="text-xl font-bold text-slate-900">Step 4: Add Your Real Menu &amp; Prices</h2>
              <p className="text-sm text-slate-600">
                Currently <strong>{progress.counts.categories}</strong> categories and <strong>{progress.counts.menu_items}</strong> dishes.
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold uppercase text-slate-600 mb-1">Category Name</label>
                  <input
                    required
                    value={catName}
                    onChange={(e) => setCatName(e.target.value)}
                    placeholder="e.g. Starters, Biryani, Drinks"
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold uppercase text-slate-600 mb-1">Dish Name</label>
                  <input
                    required
                    value={dishName}
                    onChange={(e) => setDishName(e.target.value)}
                    placeholder="e.g. Paneer Tikka"
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm"
                  />
                </div>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold uppercase text-slate-600 mb-1">
                    Price ({restaurant?.currency || "INR"})
                  </label>
                  <input
                    required
                    type="number"
                    step="0.01"
                    min="0"
                    value={dishPrice}
                    onChange={(e) => setDishPrice(e.target.value)}
                    placeholder="e.g. 280"
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold uppercase text-slate-600 mb-1">Dietary Label</label>
                  <select value={dishDiet} onChange={(e) => setDishDiet(e.target.value)} className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm bg-white">
                    <option value="VEG">Vegetarian</option>
                    <option value="NON_VEG">Non-Vegetarian</option>
                    <option value="EGGETARIAN">Eggetarian</option>
                    <option value="VEGAN">Vegan</option>
                  </select>
                </div>
              </div>
              <div>
                <label className="block text-xs font-semibold uppercase text-slate-600 mb-1">Description (Optional)</label>
                <input
                  value={dishDesc}
                  onChange={(e) => setDishDesc(e.target.value)}
                  placeholder="Ingredients, spice level, or serving size"
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm"
                />
              </div>
              <div className="flex gap-3">
                <button disabled={busy} className="px-5 py-2.5 rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-sm font-bold">
                  + Add Dish
                </button>
                {progress.counts.menu_items > 0 && (
                  <button type="button" onClick={() => setActiveStep(5)} className="px-4 py-2.5 rounded-xl border border-slate-300 text-sm font-semibold">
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
                  <h2 className="text-xl font-bold text-slate-900">Step 5: Your Real Scannable Table QR Codes ({qrList.length})</h2>
                  <p className="text-sm text-slate-600">Scan any QR code directly with a real smartphone camera or print this sheet for tabletop stands.</p>
                </div>
                <div className="flex items-center gap-2 no-print">
                  <input
                    value={qrBaseUrl}
                    onChange={(e) => setQrBaseUrl(e.target.value)}
                    placeholder="https://your-domain.com"
                    className="px-3 py-2 rounded-xl border border-slate-300 text-xs font-mono w-64"
                    title="Public Base URL encoded into QR codes"
                  />
                  <button
                    onClick={() => window.print()}
                    className="px-4 py-2 rounded-xl bg-slate-900 text-white text-xs font-bold"
                  >
                    Print QR Stands
                  </button>
                </div>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-4 max-h-[28rem] overflow-y-auto pr-1">
                {qrList.map((q) => {
                  const base = (qrBaseUrl || resolveLiveQrBaseUrl()).replace(/\/$/, "");
                  const svgSrc = `${API_V1}/public/qr/${q.token}/svg?base_url=${encodeURIComponent(base)}`;
                  const scanHref = `${base}/q/${q.token}`;
                  return (
                    <div key={q.id} className="print-card p-4 rounded-2xl border border-slate-200 bg-white flex flex-col items-center text-center gap-2 shadow-sm">
                      <div className="text-[11px] font-bold uppercase tracking-wider text-teal-700">{restaurant?.name}</div>
                      <img src={svgSrc} alt={`QR code for ${q.table_code}`} className="w-32 h-32" />
                      <div className="text-sm font-extrabold text-slate-900">{q.table_code} · {q.table_name}</div>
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
                className="px-5 py-2.5 rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-sm font-bold no-print"
              >
                Continue to Launch →
              </button>
            </div>
          )}

          {activeStep === 6 && (
            <div className="space-y-4 max-w-lg">
              <h2 className="text-xl font-bold text-slate-900">Step 6: Open Your Restaurant for Live Operations</h2>
              <p className="text-sm text-slate-600">
                Your branches, floors, scannable table QR codes, taxes, and digital menu are configured. Launch now to
                open your live Owner &amp; Manager Dashboard.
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
                <Rocket className="w-4 h-4" /> Launch Restaurant Dashboard
              </button>
            </div>
          )}
        </div>
      </main>
    </div>
  );
}
