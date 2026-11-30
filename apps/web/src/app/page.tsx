"use client";

import React, { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowRight,
  BarChart3,
  BellRing,
  CheckCircle2,
  ChefHat,
  CreditCard,
  Layers,
  QrCode,
  ShieldCheck,
  Smartphone,
  UtensilsCrossed,
} from "lucide-react";

export default function HomePage() {
  const router = useRouter();
  const [qrInput, setQrInput] = useState("");

  const openQr = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = qrInput.trim().split("/q/").pop()?.trim();
    if (cleaned) {
      router.push(`/q/${encodeURIComponent(cleaned)}`);
    }
  };

  return (
    <div className="min-h-screen flex flex-col bg-[#f6f8fa]">
      <header className="border-b border-slate-200/80 bg-white/90 backdrop-blur-md sticky top-0 z-20">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between">
          <Link href="/" className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-teal-600 to-emerald-800 text-white flex items-center justify-center shadow-sm">
              <UtensilsCrossed className="w-5 h-5" />
            </div>
            <div className="leading-tight">
              <span className="font-extrabold text-lg tracking-tight text-slate-900 block">DineOS</span>
              <span className="text-[11px] text-slate-500 font-medium hidden sm:block">QR Restaurant Operations SaaS</span>
            </div>
          </Link>
          <div className="flex items-center gap-2.5">
            <Link
              href="/login"
              className="px-4 py-2 rounded-xl text-sm font-semibold text-slate-700 hover:bg-slate-100"
            >
              Sign In
            </Link>
            <Link
              href="/login?mode=register"
              className="px-4 py-2 rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-sm font-semibold shadow-sm"
            >
              Register Restaurant
            </Link>
          </div>
        </div>
      </header>

      <main className="flex-1">
        {/* Hero */}
        <section className="relative overflow-hidden bg-gradient-to-b from-white via-white to-teal-50/40 border-b border-slate-200/70">
          <div className="max-w-7xl mx-auto px-4 sm:px-6 py-16 sm:py-24 grid grid-cols-1 lg:grid-cols-12 gap-12 items-center">
            <div className="lg:col-span-7 space-y-6">
              <div className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-teal-50 text-teal-800 border border-teal-200 text-xs font-bold">
                <QrCode className="w-3.5 h-3.5" /> Multi-Tenant Hospitality Platform · Simplicity First
              </div>
              <h1 className="text-4xl sm:text-5xl lg:text-[3.4rem] font-extrabold tracking-tight text-slate-900 leading-[1.08]">
                Run your entire restaurant from table QR to settled receipt.
              </h1>
              <p className="text-base sm:text-lg text-slate-600 leading-relaxed max-w-2xl">
                Built for independent restaurants and multi-branch chains. Guests scan a table QR to order on their
                phone, kitchen tickets fire live on your KDS, waiters collect Online / Cash / UPI / Card payment to
                unlock digital receipts, and owners track real database-backed revenue and inventory.
              </p>

              <div className="flex flex-wrap items-center gap-3 pt-1">
                <Link
                  href="/login?mode=register"
                  className="inline-flex items-center gap-2 px-6 py-3.5 rounded-xl bg-teal-700 hover:bg-teal-800 text-white font-bold text-sm shadow-md shadow-teal-900/10"
                >
                  Launch Your Restaurant Free <ArrowRight className="w-4 h-4" />
                </Link>
                <Link
                  href="/login"
                  className="inline-flex items-center gap-2 px-6 py-3.5 rounded-xl bg-white hover:bg-slate-50 text-slate-800 border border-slate-300 font-bold text-sm"
                >
                  Staff, Manager &amp; Owner Login
                </Link>
              </div>

              <form
                onSubmit={openQr}
                className="max-w-lg bg-white p-1.5 rounded-2xl border border-slate-200 shadow-sm flex items-center gap-2"
              >
                <QrCode className="w-5 h-5 text-teal-700 ml-3 shrink-0" />
                <input
                  type="text"
                  value={qrInput}
                  onChange={(e) => setQrInput(e.target.value)}
                  placeholder="Have a table QR token or link? Paste here to open menu..."
                  aria-label="Table QR token or link"
                  className="flex-1 text-sm outline-none bg-transparent text-slate-800 placeholder:text-slate-400"
                />
                <button
                  type="submit"
                  className="px-4 py-2.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold shrink-0"
                >
                  Open Table
                </button>
              </form>
            </div>

            {/* Clean Lifecycle Flow Card (Pure Architecture — Zero Fake Metrics) */}
            <div className="lg:col-span-5">
              <div className="bg-white rounded-3xl border border-slate-200/90 shadow-xl shadow-slate-900/5 p-6 space-y-4">
                <div className="flex items-center justify-between border-b border-slate-100 pb-3.5">
                  <div>
                    <h2 className="font-bold text-slate-900 text-base">Live Dining Lifecycle</h2>
                    <p className="text-xs text-slate-500">Every step synchronized in real time</p>
                  </div>
                  <span className="px-2.5 py-1 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200 text-[11px] font-bold">
                    Multi-Tenant
                  </span>
                </div>

                {[
                  {
                    step: "01",
                    title: "Scan Table QR",
                    desc: "Opaque 256-bit table tokens resolve live reservations & dining sessions securely.",
                    icon: QrCode,
                  },
                  {
                    step: "02",
                    title: "Browse & Place Order",
                    desc: "Mobile-first menu with photos, veg/non-veg filters, variants, add-ons, and PIN sharing.",
                    icon: Smartphone,
                  },
                  {
                    step: "03",
                    title: "Kitchen Display (KDS)",
                    desc: "Station-routed tickets with live timers and item-level readiness alerts.",
                    icon: ChefHat,
                  },
                  {
                    step: "04",
                    title: "Waiter Collects Payment → Instant Receipt",
                    desc: "Waiter confirms Online / Cash / UPI / Card; receipt unlocks immediately on guest phone.",
                    icon: BellRing,
                  },
                  {
                    step: "05",
                    title: "Controlled Cleaning & Analytics",
                    desc: "Closed tables enter Cleaning before returning Available; all sales reflect real bills only.",
                    icon: CheckCircle2,
                  },
                ].map((row) => {
                  const Icon = row.icon;
                  return (
                    <div key={row.step} className="flex items-start gap-3.5 p-2.5 rounded-2xl hover:bg-slate-50">
                      <div className="w-9 h-9 rounded-xl bg-teal-50 text-teal-700 flex items-center justify-center shrink-0">
                        <Icon className="w-4 h-4" />
                      </div>
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <span className="text-[11px] font-mono font-bold text-teal-700">{row.step}</span>
                          <span className="font-bold text-sm text-slate-900">{row.title}</span>
                        </div>
                        <p className="text-xs text-slate-600 mt-0.5 leading-relaxed">{row.desc}</p>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        </section>

        {/* Capabilities Grid */}
        <section className="max-w-7xl mx-auto px-4 sm:px-6 py-16">
          <div className="max-w-2xl mb-10">
            <h2 className="text-2xl sm:text-3xl font-extrabold text-slate-900">
              Dedicated workspaces for every role in your restaurant
            </h2>
            <p className="text-sm sm:text-base text-slate-600 mt-2">
              Each team member sees only the tools they need — backed by strict server-side RBAC and tenant isolation.
            </p>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
            {[
              {
                icon: Layers,
                title: "Branches, Floors & Bulk QR Tables",
                desc: "Model Restaurant → Branch → Floor → Table, bulk-generate unique scannable SVG QR stands, and revoke lost codes in one click.",
              },
              {
                icon: UtensilsCrossed,
                title: "Admin & Manager Menu + Pricing",
                desc: "Manage categories, dish photos, veg/non-veg badges, variants, add-ons, and instant out-of-stock toggles with historical price protection.",
              },
              {
                icon: CreditCard,
                title: "India GST Billing, Splits & Cash Shifts",
                desc: "Exact integer minor-unit arithmetic (zero floating-point drift), CGST/SGST breakdown, split bills, cash reconciliation, and ESC/POS preview.",
              },
              {
                icon: ChefHat,
                title: "High-Contrast Kitchen Display",
                desc: "Built for kitchen tablets with live ticking timers, station filters, item-level prep toggles, and instant waiter pickup alerts.",
              },
              {
                icon: BarChart3,
                title: "100% Real Analytics & Inventory",
                desc: "Plain-language KPIs calculated strictly from settled bills, orders, recipe consumption, suppliers, and purchase orders.",
              },
              {
                icon: ShieldCheck,
                title: "Enterprise Multi-Tenant Security",
                desc: "Isolated restaurant environments, 12 granular roles, instant session revocation, audit logs, and SaaS plan enforcement.",
              },
            ].map((feat) => {
              const Icon = feat.icon;
              return (
                <div key={feat.title} className="bg-white rounded-2xl border border-slate-200/90 p-6 shadow-sm hover:shadow-md">
                  <div className="w-11 h-11 rounded-xl bg-teal-50 text-teal-700 flex items-center justify-center mb-4">
                    <Icon className="w-5 h-5" />
                  </div>
                  <h3 className="font-bold text-slate-900 text-base">{feat.title}</h3>
                  <p className="mt-2 text-sm text-slate-600 leading-relaxed">{feat.desc}</p>
                </div>
              );
            })}
          </div>
        </section>
      </main>

      <footer className="border-t border-slate-200 bg-white py-6 text-center text-xs text-slate-500">
        DineOS · Multi-Tenant QR Restaurant Operations SaaS · Real Data Only
      </footer>
    </div>
  );
}
