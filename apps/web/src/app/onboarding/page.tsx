"use client";

import React, { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { apiRequest } from "@dineos/api-client";
import {
  ArrowRight,
  Building2,
  CheckCircle2,
  Circle,
  LayoutGrid,
  Printer,
  QrCode,
  Rocket,
  Store,
  Upload,
  Utensils,
} from "lucide-react";
import { API_V1 } from "@/lib/config";
import { useAuth } from "@/lib/auth-context";
import { TopNav } from "@/components/TopNav";
import { PageSkeleton } from "@/components/Skeletons";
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
      <div className="min-h-screen bg-[#faf9f6]">
        <TopNav />
        <PageSkeleton cards={4} />
      </div>
    );
  }

  if (!progress) {
    return (
      <div className="min-h-screen bg-[#faf9f6]">
        <TopNav />
        <main className="max-w-lg mx-auto px-4 py-16">
          <div className="bg-white rounded-3xl border border-stone-200 p-8 shadow-sm space-y-4 text-center">
            <h1 className="text-xl font-extrabold text-slate-900">Could Not Load Setup Wizard</h1>
            <p className="text-sm text-rose-700 bg-rose-50 border border-rose-200 rounded-xl p-3">
              {loadError || "Unable to reach the server."}
            </p>
            {ephemeralDbWarning && (
              <div className="text-left text-xs text-amber-900 bg-amber-50 border border-amber-200 rounded-xl p-3.5 space-y-1">
                <div className="font-bold">Cloud Database Required on Vercel</div>
                <p>
                  This Vercel deployment does not have a persistent PostgreSQL database (<code>DATABASE_URL</code> /{" "}
                  <code>POSTGRES_URL</code>) connected yet, so temporary serverless storage resets between requests.
                  Connect a free Neon / Vercel Postgres database in your Vercel Project Storage tab and redeploy.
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
                className="flex-1 py-2.5 rounded-xl border border-stone-300 text-slate-700 text-sm font-semibold hover:bg-stone-50"
              >
                Sign In Again
              </button>
            </div>
          </div>
        </main>
      </div>
    );
  }

  const wizardSteps = [
    { n: 1, label: "Profile, Logo & GST", sub: "Identity & tax settings", icon: Store, done: progress.steps[0]?.completed },
    { n: 2, label: "Create Branch", sub: `${progress.counts.branches} active`, icon: Building2, done: progress.steps[1]?.completed },
    { n: 3, label: "Floors & Tables", sub: `${progress.counts.tables} tables`, icon: LayoutGrid, done: progress.steps[2]?.completed },
    { n: 4, label: "Digital Menu", sub: `${progress.counts.menu_items} dishes`, icon: Utensils, done: progress.steps[3]?.completed },
    { n: 5, label: "QR Tabletop Stands", sub: `${progress.counts.qr_codes} ready`, icon: QrCode, done: progress.steps[5]?.completed },
    { n: 6, label: "Launch Live", sub: "Open operations", icon: Rocket, done: progress.onboarding_completed },
  ];

  return (
    <div className="min-h-screen bg-[#faf9f6]">
      <TopNav />
      <main className="max-w-6xl mx-auto px-4 sm:px-6 py-8">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Left Executive Progress Rail */}
          <aside className="lg:col-span-4 bg-white rounded-3xl border border-stone-200/90 p-6 shadow-xs space-y-5 no-print">
            <div className="flex items-center justify-between gap-3">
              <div>
                <div className="text-[11px] font-extrabold uppercase tracking-wider text-teal-700">
                  Guided Setup Studio
                </div>
                <h1 className="text-xl font-extrabold text-slate-900 mt-0.5">{restaurant?.name}</h1>
              </div>
              <div className="w-14 h-14 rounded-2xl bg-teal-50 border border-teal-200 flex flex-col items-center justify-center shrink-0">
                <span className="text-base font-black font-mono text-teal-800">{progress.progress_percent}%</span>
                <span className="text-[9px] font-bold uppercase text-teal-600">Done</span>
              </div>
            </div>

            <div className="h-2 rounded-full bg-stone-100 overflow-hidden">
              <div
                className="h-full bg-gradient-to-r from-teal-600 to-emerald-500 transition-all duration-300"
                style={{ width: `${progress.progress_percent}%` }}
              />
            </div>

            <nav className="space-y-1.5">
              {wizardSteps.map((s) => {
                const Icon = s.icon;
                const active = activeStep === s.n;
                return (
                  <button
                    key={s.n}
                    onClick={() => setActiveStep(s.n)}
                    className={`w-full p-3 rounded-2xl border text-left flex items-center gap-3 transition ${
                      active
                        ? "border-teal-600 bg-teal-50/70 shadow-xs"
                        : "border-transparent hover:bg-stone-100/70"
                    }`}
                  >
                    <div
                      className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${
                        s.done
                          ? "bg-emerald-100 text-emerald-700"
                          : active
                          ? "bg-teal-700 text-white"
                          : "bg-stone-100 text-slate-500"
                      }`}
                    >
                      {s.done ? <CheckCircle2 className="w-4 h-4" /> : <Icon className="w-4 h-4" />}
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className={`text-xs font-extrabold truncate ${active ? "text-teal-950" : "text-slate-800"}`}>
                        {s.n}. {s.label}
                      </div>
                      <div className="text-[11px] text-slate-500">{s.sub}</div>
                    </div>
                    {!s.done && <Circle className="w-3.5 h-3.5 text-stone-300 shrink-0" />}
                  </button>
                );
              })}
            </nav>
          </aside>

          {/* Right Focused Setup Workspace */}
          <section className="lg:col-span-8 space-y-4">
            {msg && (
              <div className="p-3.5 rounded-2xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-sm font-semibold animate-fade-up no-print">
                {msg}
              </div>
            )}
            {err && (
              <div className="p-3.5 rounded-2xl bg-rose-50 border border-rose-200 text-rose-700 text-sm font-semibold animate-fade-up no-print">
                {err}
              </div>
            )}

            <div className="bg-white rounded-3xl border border-stone-200/90 p-6 sm:p-8 shadow-xs animate-fade-up">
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
                  className="space-y-5"
                >
                  <div>
                    <div className="text-xs font-bold uppercase tracking-wider text-teal-700">Step 1 of 6</div>
                    <h2 className="text-2xl font-extrabold text-slate-900 mt-0.5">Restaurant Profile, Logo &amp; GST</h2>
                    <p className="text-xs text-slate-500 mt-1">
                      Appears on your customer QR menus, public reservation links, and tax receipts.
                    </p>
                  </div>

                  <div className="flex items-center gap-4 p-4 rounded-2xl bg-stone-50 border border-stone-200">
                    {restaurant?.logo_url ? (
                      <img
                        src={restaurant.logo_url}
                        alt="Restaurant logo"
                        className="w-16 h-16 rounded-2xl object-cover border border-stone-200 shadow-xs"
                      />
                    ) : (
                      <div className="w-16 h-16 rounded-2xl bg-white border border-dashed border-stone-300 flex items-center justify-center text-slate-400 text-xs font-bold">
                        Logo
                      </div>
                    )}
                    <div>
                      <label className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-white border border-stone-300 hover:bg-stone-100 text-xs font-bold cursor-pointer">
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
                      <p className="text-[11px] text-slate-500 mt-1">PNG, JPG, or WebP up to 5 MB.</p>
                    </div>
                  </div>

                  <div>
                    <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-600 mb-1.5">
                      Full Restaurant Address
                    </label>
                    <input
                      required
                      value={address}
                      onChange={(e) => setAddress(e.target.value)}
                      placeholder="Street address, area, city & postal code"
                      className="w-full px-3.5 py-2.5 rounded-xl border border-stone-300 text-sm"
                    />
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div>
                      <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-600 mb-1.5">
                        Contact Phone
                      </label>
                      <input
                        required
                        value={phone}
                        onChange={(e) => setPhone(e.target.value)}
                        placeholder="+91 98765 43210"
                        className="w-full px-3.5 py-2.5 rounded-xl border border-stone-300 text-sm"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-600 mb-1.5">
                        Default GST (%)
                      </label>
                      <input
                        type="number"
                        step="0.5"
                        min="0"
                        max="28"
                        value={taxRatePct}
                        onChange={(e) => setTaxRatePct(e.target.value)}
                        className="w-full px-3.5 py-2.5 rounded-xl border border-stone-300 text-sm font-mono"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-600 mb-1.5">
                        Service Charge (%)
                      </label>
                      <input
                        type="number"
                        step="0.5"
                        min="0"
                        max="25"
                        value={serviceChargePct}
                        onChange={(e) => setServiceChargePct(e.target.value)}
                        className="w-full px-3.5 py-2.5 rounded-xl border border-stone-300 text-sm font-mono"
                      />
                    </div>
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-600 mb-1.5">
                      GSTIN (Optional)
                    </label>
                    <input
                      value={gstin}
                      onChange={(e) => setGstin(e.target.value)}
                      placeholder="e.g. 36ABCDE1234F1Z5"
                      className="w-full px-3.5 py-2.5 rounded-xl border border-stone-300 text-sm uppercase font-mono"
                    />
                  </div>
                  <button
                    disabled={busy}
                    className="px-6 py-3 rounded-2xl bg-teal-700 hover:bg-teal-800 text-white text-sm font-extrabold inline-flex items-center gap-2 shadow-sm"
                  >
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
                  className="space-y-5"
                >
                  <div>
                    <div className="text-xs font-bold uppercase tracking-wider text-teal-700">Step 2 of 6</div>
                    <h2 className="text-2xl font-extrabold text-slate-900 mt-0.5">Create Your Branch</h2>
                    <p className="text-xs text-slate-500 mt-1">
                      Each branch gets its own floors, tables, live KDS, waiter console, and online booking link.
                    </p>
                  </div>

                  {branches.length > 0 && (
                    <div className="p-4 rounded-2xl bg-emerald-50 border border-emerald-200 text-sm text-emerald-900">
                      Active branch(es): <strong>{branches.map((b) => `${b.name} (${b.code})`).join(", ")}</strong>
                    </div>
                  )}

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-600 mb-1.5">
                        Branch Name
                      </label>
                      <input
                        required
                        value={branchName}
                        onChange={(e) => setBranchName(e.target.value)}
                        placeholder="e.g. Jubilee Hills Main"
                        className="w-full px-3.5 py-2.5 rounded-xl border border-stone-300 text-sm"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-600 mb-1.5">
                        Short Code
                      </label>
                      <input
                        required
                        value={branchCode}
                        onChange={(e) => setBranchCode(e.target.value)}
                        placeholder="e.g. JBH1"
                        className="w-full px-3.5 py-2.5 rounded-xl border border-stone-300 text-sm uppercase font-mono"
                      />
                    </div>
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-600 mb-1.5">
                      Branch Address (Optional)
                    </label>
                    <input
                      value={branchAddress}
                      onChange={(e) => setBranchAddress(e.target.value)}
                      placeholder="Leave blank to reuse main restaurant address"
                      className="w-full px-3.5 py-2.5 rounded-xl border border-stone-300 text-sm"
                    />
                  </div>
                  <div className="flex flex-wrap gap-3">
                    <button
                      disabled={busy}
                      className="px-6 py-3 rounded-2xl bg-teal-700 hover:bg-teal-800 text-white text-sm font-extrabold"
                    >
                      Create Branch
                    </button>
                    {branches.length > 0 && (
                      <button
                        type="button"
                        onClick={() => setActiveStep(3)}
                        className="px-5 py-3 rounded-2xl border border-stone-300 text-sm font-bold text-slate-700 hover:bg-stone-50"
                      >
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
                  className="space-y-5"
                >
                  <div>
                    <div className="text-xs font-bold uppercase tracking-wider text-teal-700">Step 3 of 6</div>
                    <h2 className="text-2xl font-extrabold text-slate-900 mt-0.5">Add Floors &amp; Bulk Create Tables</h2>
                    <p className="text-xs text-slate-500 mt-1">
                      Configured so far: <strong>{progress.counts.floors} floor(s)</strong> and{" "}
                      <strong>{progress.counts.tables} table(s)</strong>. Every table automatically receives a secure
                      256-bit QR code.
                    </p>
                  </div>

                  {/* Quick Name Helper Chips */}
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-[11px] font-semibold text-slate-500">Quick name:</span>
                    {["Ground Floor", "First Floor", "Outdoor Patio", "Rooftop Terrace", "VIP Lounge"].map((preset) => (
                      <button
                        key={preset}
                        type="button"
                        onClick={() => setFloorName(preset)}
                        className="px-2.5 py-1 rounded-lg bg-stone-100 hover:bg-teal-50 hover:text-teal-800 text-xs font-semibold text-slate-700"
                      >
                        {preset}
                      </button>
                    ))}
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div>
                      <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-600 mb-1.5">
                        Floor Name
                      </label>
                      <input
                        required
                        value={floorName}
                        onChange={(e) => setFloorName(e.target.value)}
                        placeholder="e.g. Ground Floor"
                        className="w-full px-3.5 py-2.5 rounded-xl border border-stone-300 text-sm"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-600 mb-1.5">
                        Tables Count
                      </label>
                      <input
                        type="number"
                        min="1"
                        max="100"
                        value={tableCount}
                        onChange={(e) => setTableCount(e.target.value)}
                        className="w-full px-3.5 py-2.5 rounded-xl border border-stone-300 text-sm font-mono"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-600 mb-1.5">
                        Seats / Table
                      </label>
                      <input
                        type="number"
                        min="1"
                        max="20"
                        value={tableCapacity}
                        onChange={(e) => setTableCapacity(e.target.value)}
                        className="w-full px-3.5 py-2.5 rounded-xl border border-stone-300 text-sm font-mono"
                      />
                    </div>
                  </div>
                  <div className="flex flex-wrap gap-3">
                    <button
                      disabled={busy}
                      className="px-6 py-3 rounded-2xl bg-teal-700 hover:bg-teal-800 text-white text-sm font-extrabold"
                    >
                      Create Floor &amp; Generate QRs
                    </button>
                    {progress.counts.tables > 0 && (
                      <button
                        type="button"
                        onClick={() => setActiveStep(4)}
                        className="px-5 py-3 rounded-2xl border border-stone-300 text-sm font-bold text-slate-700 hover:bg-stone-50"
                      >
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
                  className="space-y-5"
                >
                  <div>
                    <div className="text-xs font-bold uppercase tracking-wider text-teal-700">Step 4 of 6</div>
                    <h2 className="text-2xl font-extrabold text-slate-900 mt-0.5">Add Your Real Menu &amp; Prices</h2>
                    <p className="text-xs text-slate-500 mt-1">
                      Currently <strong>{progress.counts.categories}</strong> categories and{" "}
                      <strong>{progress.counts.menu_items}</strong> dishes live.
                    </p>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-600 mb-1.5">
                        Category Name
                      </label>
                      <input
                        required
                        value={catName}
                        onChange={(e) => setCatName(e.target.value)}
                        placeholder="e.g. Starters, Biryani, Drinks"
                        className="w-full px-3.5 py-2.5 rounded-xl border border-stone-300 text-sm"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-600 mb-1.5">
                        Dish Name
                      </label>
                      <input
                        required
                        value={dishName}
                        onChange={(e) => setDishName(e.target.value)}
                        placeholder="e.g. Paneer Tikka"
                        className="w-full px-3.5 py-2.5 rounded-xl border border-stone-300 text-sm"
                      />
                    </div>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-600 mb-1.5">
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
                        className="w-full px-3.5 py-2.5 rounded-xl border border-stone-300 text-sm font-mono"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-600 mb-1.5">
                        Dietary Label
                      </label>
                      <select
                        value={dishDiet}
                        onChange={(e) => setDishDiet(e.target.value)}
                        className="w-full px-3.5 py-2.5 rounded-xl border border-stone-300 text-sm bg-white"
                      >
                        <option value="VEG">Vegetarian</option>
                        <option value="NON_VEG">Non-Vegetarian</option>
                        <option value="EGGETARIAN">Eggetarian</option>
                        <option value="VEGAN">Vegan</option>
                      </select>
                    </div>
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-600 mb-1.5">
                      Description (Optional)
                    </label>
                    <input
                      value={dishDesc}
                      onChange={(e) => setDishDesc(e.target.value)}
                      placeholder="Ingredients, spice level, or serving size"
                      className="w-full px-3.5 py-2.5 rounded-xl border border-stone-300 text-sm"
                    />
                  </div>
                  <div className="flex flex-wrap gap-3">
                    <button
                      disabled={busy}
                      className="px-6 py-3 rounded-2xl bg-teal-700 hover:bg-teal-800 text-white text-sm font-extrabold"
                    >
                      + Add Dish
                    </button>
                    {progress.counts.menu_items > 0 && (
                      <button
                        type="button"
                        onClick={() => setActiveStep(5)}
                        className="px-5 py-3 rounded-2xl border border-stone-300 text-sm font-bold text-slate-700 hover:bg-stone-50"
                      >
                        View QR Tabletop Stands →
                      </button>
                    )}
                  </div>
                </form>
              )}

              {activeStep === 5 && (
                <div className="space-y-5">
                  <div className="flex items-start justify-between flex-wrap gap-3">
                    <div>
                      <div className="text-xs font-bold uppercase tracking-wider text-teal-700">Step 5 of 6</div>
                      <h2 className="text-2xl font-extrabold text-slate-900 mt-0.5">
                        Scannable Tabletop QR Stands ({qrList.length})
                      </h2>
                      <p className="text-xs text-slate-500 mt-1">
                        Scan directly with a phone camera or print this sheet for your tables.
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-2 no-print">
                      <input
                        value={qrBaseUrl}
                        onChange={(e) => setQrBaseUrl(e.target.value)}
                        placeholder="https://your-domain.com"
                        className="px-3 py-2 rounded-xl border border-stone-300 text-xs font-mono w-56"
                        title="Public Base URL encoded into QR codes"
                      />
                      <button
                        onClick={() => window.print()}
                        className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-slate-900 text-white text-xs font-bold"
                      >
                        <Printer className="w-3.5 h-3.5" /> Print Sheet
                      </button>
                    </div>
                  </div>

                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-4 max-h-[28rem] overflow-y-auto pr-1">
                    {qrList.map((q) => {
                      const base = (qrBaseUrl || resolveLiveQrBaseUrl()).replace(/\/$/, "");
                      const svgSrc = `${API_V1}/public/qr/${q.token}/svg?base_url=${encodeURIComponent(base)}`;
                      const scanHref = `${base}/q/${q.token}`;
                      return (
                        <div
                          key={q.id}
                          className="print-card rounded-2xl overflow-hidden border border-stone-200 bg-white text-center shadow-xs"
                        >
                          <div className="bg-teal-800 text-white py-2 px-3 text-[10px] font-extrabold uppercase tracking-wider truncate">
                            {restaurant?.name}
                          </div>
                          <div className="p-3.5 flex flex-col items-center gap-1.5">
                            <img src={svgSrc} alt={`QR code for ${q.table_code}`} className="w-28 h-28" />
                            <div className="text-sm font-black text-slate-900">TABLE {q.table_code}</div>
                            <div className="text-[11px] text-slate-500">{q.floor_name}</div>
                            <a
                              href={scanHref}
                              target="_blank"
                              rel="noreferrer"
                              className="text-xs font-bold text-teal-700 hover:underline no-print"
                            >
                              Open Menu →
                            </a>
                          </div>
                        </div>
                      );
                    })}
                  </div>

                  <button
                    onClick={() => setActiveStep(6)}
                    className="px-6 py-3 rounded-2xl bg-teal-700 hover:bg-teal-800 text-white text-sm font-extrabold no-print"
                  >
                    Continue to Launch →
                  </button>
                </div>
              )}

              {activeStep === 6 && (
                <div className="space-y-5">
                  <div>
                    <div className="text-xs font-bold uppercase tracking-wider text-emerald-700">Final Step</div>
                    <h2 className="text-2xl font-extrabold text-slate-900 mt-0.5">
                      Open Your Restaurant for Live Service
                    </h2>
                    <p className="text-sm text-slate-600 mt-1">
                      Review your real configured setup below before opening your live Management Dashboard.
                    </p>
                  </div>

                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                    {[
                      { label: "Branches", val: progress.counts.branches },
                      { label: "Floors", val: progress.counts.floors },
                      { label: "QR Tables", val: progress.counts.tables },
                      { label: "Menu Dishes", val: progress.counts.menu_items },
                    ].map((stat) => (
                      <div key={stat.label} className="p-4 rounded-2xl bg-stone-50 border border-stone-200 text-center">
                        <div className="text-2xl font-black font-mono text-slate-900">{stat.val}</div>
                        <div className="text-xs text-slate-500 font-medium mt-0.5">{stat.label}</div>
                      </div>
                    ))}
                  </div>

                  <button
                    disabled={busy}
                    onClick={() =>
                      runAction(async () => {
                        await apiRequest(API_V1, "/restaurant/onboarding/complete", {
                          method: "POST",
                          token: accessToken,
                        });
                        await refreshProfile();
                        router.push("/dashboard");
                      }, "Restaurant is now live!")
                    }
                    className="px-7 py-3.5 rounded-2xl bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-extrabold inline-flex items-center gap-2 shadow-lg shadow-emerald-900/15"
                  >
                    <Rocket className="w-4 h-4" /> Launch Restaurant Dashboard
                  </button>
                </div>
              )}
            </div>
          </section>
        </div>
      </main>
    </div>
  );
}
