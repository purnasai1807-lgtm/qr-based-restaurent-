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
  LayoutDashboard,
  Lock,
  QrCode,
  Receipt,
  ShieldCheck,
  Smartphone,
  Sparkles,
  UtensilsCrossed,
} from "lucide-react";
import { getHomeRouteForRole, useAuth } from "@/lib/auth-context";

export default function HomePage() {
  const router = useRouter();
  const { user, primaryRole } = useAuth();
  const [qrInput, setQrInput] = useState("");

  const homeHref = user
    ? getHomeRouteForRole(primaryRole, user.restaurant?.onboarding_completed ?? true)
    : "/login";

  const openQr = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = qrInput.trim().split("/q/").pop()?.trim();
    if (cleaned) {
      router.push(`/q/${encodeURIComponent(cleaned)}`);
    }
  };

  return (
    <div className="min-h-screen flex flex-col bg-[#faf9f6]">
      {/* Glass Top Header */}
      <header className="border-b border-white/10 bg-[#072926]/95 backdrop-blur-md sticky top-0 z-30">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-4">
          <Link href="/" className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-emerald-400 to-teal-600 text-slate-950 flex items-center justify-center shadow-md shadow-emerald-950/30">
              <UtensilsCrossed className="w-5 h-5" />
            </div>
            <div className="leading-tight">
              <span className="font-extrabold text-lg tracking-tight text-white block">DineOS</span>
              <span className="text-[10px] uppercase tracking-widest text-emerald-300/80 font-semibold hidden sm:block">
                Hospitality Operating System
              </span>
            </div>
          </Link>

          <div className="flex items-center gap-2.5">
            {user ? (
              <Link
                href={homeHref}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-emerald-400 hover:bg-emerald-300 text-slate-950 text-sm font-extrabold shadow-sm"
              >
                <LayoutDashboard className="w-4 h-4" />
                Open {user.restaurant?.name || "Workspace"}
              </Link>
            ) : (
              <>
                <Link
                  href="/login"
                  className="px-4 py-2 rounded-xl text-sm font-semibold text-emerald-100 hover:bg-white/10"
                >
                  Sign In
                </Link>
                <Link
                  href="/login?mode=register"
                  className="px-4 py-2 rounded-xl bg-amber-400 hover:bg-amber-300 text-slate-950 text-sm font-extrabold shadow-sm"
                >
                  Launch Restaurant
                </Link>
              </>
            )}
          </div>
        </div>
      </header>

      <main className="flex-1">
        {/* Luxury Hospitality Hero */}
        <section className="hero-mesh relative overflow-hidden text-white">
          <div className="max-w-7xl mx-auto px-4 sm:px-6 py-16 sm:py-24 grid grid-cols-1 lg:grid-cols-12 gap-12 items-center">
            <div className="lg:col-span-7 space-y-6 animate-fade-up">
              <div className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-white/10 border border-white/15 text-emerald-200 text-xs font-bold backdrop-blur-sm">
                <Sparkles className="w-3.5 h-3.5 text-amber-400" />
                Multi-Tenant QR Restaurant SaaS · Built for Real Service
              </div>

              <h1 className="text-4xl sm:text-5xl lg:text-[3.6rem] font-extrabold tracking-tight text-white leading-[1.06]">
                Every table, ticket, and rupee — orchestrated in real time.
              </h1>

              <p className="text-base sm:text-lg text-emerald-100/85 leading-relaxed max-w-2xl">
                Give guests effortless mobile QR ordering without downloading an app. Fire station-routed kitchen
                tickets with live timers, let waiters confirm Online / Cash / UPI / Card settlement to unlock instant
                digital receipts, and run your branches on 100% real database analytics.
              </p>

              <div className="flex flex-wrap items-center gap-3 pt-1">
                {user ? (
                  <Link
                    href={homeHref}
                    className="inline-flex items-center gap-2 px-6 py-3.5 rounded-2xl bg-amber-400 hover:bg-amber-300 text-slate-950 font-extrabold text-sm shadow-lg shadow-amber-500/20"
                  >
                    Continue to Your Console <ArrowRight className="w-4 h-4" />
                  </Link>
                ) : (
                  <Link
                    href="/login?mode=register"
                    className="inline-flex items-center gap-2 px-6 py-3.5 rounded-2xl bg-amber-400 hover:bg-amber-300 text-slate-950 font-extrabold text-sm shadow-lg shadow-amber-500/20"
                  >
                    Start Free Restaurant Setup <ArrowRight className="w-4 h-4" />
                  </Link>
                )}
                <Link
                  href="/login"
                  className="inline-flex items-center gap-2 px-6 py-3.5 rounded-2xl bg-white/10 hover:bg-white/15 text-white border border-white/20 font-bold text-sm backdrop-blur-sm"
                >
                  Staff, Manager &amp; Owner Sign In
                </Link>
              </div>

              {/* Direct Table QR Launcher */}
              <form
                onSubmit={openQr}
                className="max-w-xl bg-white/10 backdrop-blur-md p-1.5 rounded-2xl border border-white/15 flex items-center gap-2"
              >
                <QrCode className="w-5 h-5 text-emerald-300 ml-3 shrink-0" />
                <input
                  type="text"
                  value={qrInput}
                  onChange={(e) => setQrInput(e.target.value)}
                  placeholder="Paste any table QR link or token to open live guest menu..."
                  aria-label="Table QR token or link"
                  className="flex-1 text-sm outline-none bg-transparent text-white placeholder:text-emerald-100/55"
                />
                <button
                  type="submit"
                  className="px-4 py-2.5 rounded-xl bg-white text-slate-950 hover:bg-emerald-50 text-xs font-extrabold shrink-0"
                >
                  Open Table
                </button>
              </form>

              <div className="flex flex-wrap items-center gap-x-6 gap-y-2 pt-2 text-xs text-emerald-200/80 font-medium">
                <span className="inline-flex items-center gap-1.5">
                  <Lock className="w-3.5 h-3.5 text-emerald-400" /> Strict Multi-Tenant Isolation
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <Receipt className="w-3.5 h-3.5 text-emerald-400" /> Exact Paise India GST Billing
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <ShieldCheck className="w-3.5 h-3.5 text-emerald-400" /> 12 Role-Scoped Permissions
                </span>
              </div>
            </div>

            {/* Interactive Architecture Lifecycle Card */}
            <div className="lg:col-span-5 animate-fade-up">
              <div className="bg-white/95 backdrop-blur-md text-slate-900 rounded-3xl border border-white/20 shadow-2xl shadow-black/30 p-6 space-y-3.5">
                <div className="flex items-center justify-between border-b border-stone-200 pb-3.5">
                  <div>
                    <h2 className="font-extrabold text-slate-900 text-base">Live Dining Lifecycle</h2>
                    <p className="text-xs text-slate-500">Zero handoff friction from arrival to reset</p>
                  </div>
                  <span className="px-2.5 py-1 rounded-full bg-teal-50 text-teal-800 border border-teal-200 text-[11px] font-bold">
                    Real-Time Sync
                  </span>
                </div>

                {[
                  {
                    step: "01",
                    title: "Opaque Table QR Resolution",
                    desc: "256-bit tokens verify reservations, table cleaning status, and multi-device 6-digit PIN joins.",
                    icon: QrCode,
                    tone: "bg-teal-50 text-teal-700",
                  },
                  {
                    step: "02",
                    title: "Mobile Menu & Live Cart",
                    desc: "Dish photos, FSSAI dietary filters, variants, add-ons, and instant kitchen transmission.",
                    icon: Smartphone,
                    tone: "bg-amber-50 text-amber-700",
                  },
                  {
                    step: "03",
                    title: "Dark-Mode Kitchen Display",
                    desc: "Station-routed tickets, 1-second ticking timers, item-level bumps, and optional audio chimes.",
                    icon: ChefHat,
                    tone: "bg-slate-900 text-amber-400",
                  },
                  {
                    step: "04",
                    title: "Waiter Settlement → Unlocked Receipt",
                    desc: "Waiter records Online / Cash / UPI / Card after ordering; GST receipt appears on guest phone.",
                    icon: BellRing,
                    tone: "bg-purple-50 text-purple-700",
                  },
                  {
                    step: "05",
                    title: "Cleaning Gate & Real Analytics",
                    desc: "Closed tables enter Cleaning before returning Available; KPIs compute strictly from settled bills.",
                    icon: CheckCircle2,
                    tone: "bg-emerald-50 text-emerald-700",
                  },
                ].map((row) => {
                  const Icon = row.icon;
                  return (
                    <div key={row.step} className="flex items-start gap-3.5 p-2.5 rounded-2xl hover:bg-stone-100/70">
                      <div className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${row.tone}`}>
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

        {/* Dedicated Role Workspaces */}
        <section className="max-w-7xl mx-auto px-4 sm:px-6 py-20">
          <div className="max-w-2xl mb-12">
            <div className="text-xs font-extrabold uppercase tracking-widest text-teal-700 mb-2">
              Role-Tailored Consoles
            </div>
            <h2 className="text-3xl sm:text-4xl font-extrabold text-slate-900 tracking-tight">
              Simple on the surface. Enterprise underneath.
            </h2>
            <p className="text-sm sm:text-base text-slate-600 mt-2.5">
              Every role signs in to a focused workspace built for their exact job — from 1-tap kitchen bump cards to
              multi-branch financial reconciliation.
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
            {[
              {
                icon: Layers,
                badge: "Floor & QR Studio",
                title: "Branches, Floors & Printable QR Tents",
                desc: "Model unlimited branches, floors, and tables. Download high-res PNG tent cards & SVGs, rotate lost QR codes, and share public online reservation links.",
              },
              {
                icon: UtensilsCrossed,
                badge: "Menu & Pricing",
                title: "Owner & Manager Menu Control",
                desc: "Upload dish photography, configure portion variants & paid add-ons, update prices live without mutating past bills, and toggle availability in one tap.",
              },
              {
                icon: CreditCard,
                badge: "POS & Billing",
                title: "GST Invoices, Splits, Refunds & Shifts",
                desc: "Exact integer minor-unit math (zero rounding drift), CGST/SGST splits, coupon discounts, bill splitting, cash drawer reconciliation, and ESC/POS thermal receipts.",
              },
              {
                icon: ChefHat,
                badge: "Kitchen Tablet",
                title: "High-Contrast KDS with Live Timers",
                desc: "Engineered for busy kitchens: 1-second urgency timers, station filters, item-level prep toggles, reject controls, and optional new-order chimes.",
              },
              {
                icon: BarChart3,
                badge: "Intelligence & Stock",
                title: "100% Real Analytics & Recipe Stock",
                desc: "Daily, weekly, and monthly KPIs backed strictly by settled bills and real orders — plus recipe-linked inventory, wastage logging, suppliers, and POs.",
              },
              {
                icon: ShieldCheck,
                badge: "Security & SaaS",
                title: "Multi-Tenant Isolation & Audit Trail",
                desc: "Complete restaurant isolation, 12 granular roles, secure 7-day staff invite links, instant session revocation, customer privacy exports, and immutable audit logs.",
              },
            ].map((feat) => {
              const Icon = feat.icon;
              return (
                <div
                  key={feat.title}
                  className="bg-white rounded-3xl border border-stone-200/90 p-6 shadow-xs hover:shadow-lg hover:-translate-y-0.5 transition"
                >
                  <div className="flex items-center justify-between mb-4">
                    <div className="w-11 h-11 rounded-2xl bg-teal-50 text-teal-700 flex items-center justify-center">
                      <Icon className="w-5 h-5" />
                    </div>
                    <span className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
                      {feat.badge}
                    </span>
                  </div>
                  <h3 className="font-extrabold text-slate-900 text-base">{feat.title}</h3>
                  <p className="mt-2 text-sm text-slate-600 leading-relaxed">{feat.desc}</p>
                </div>
              );
            })}
          </div>
        </section>

        {/* Bottom CTA Strip */}
        <section className="max-w-7xl mx-auto px-4 sm:px-6 pb-20">
          <div className="hero-mesh rounded-3xl p-8 sm:p-12 text-white flex flex-col md:flex-row items-start md:items-center justify-between gap-6 shadow-xl">
            <div className="max-w-xl">
              <h2 className="text-2xl sm:text-3xl font-extrabold tracking-tight">
                Ready to digitize your dining room in under 5 minutes?
              </h2>
              <p className="text-sm text-emerald-100/85 mt-2">
                Register your restaurant, create your floors &amp; menu, and print your real scannable QR stands right
                away.
              </p>
            </div>
            <Link
              href={user ? homeHref : "/login?mode=register"}
              className="inline-flex items-center gap-2 px-6 py-3.5 rounded-2xl bg-amber-400 hover:bg-amber-300 text-slate-950 font-extrabold text-sm shrink-0 shadow-lg"
            >
              {user ? "Open Dashboard" : "Get Started Now"} <ArrowRight className="w-4 h-4" />
            </Link>
          </div>
        </section>
      </main>

      <footer className="border-t border-stone-200 bg-white py-6 px-4 text-xs text-slate-500">
        <div className="max-w-7xl mx-auto flex flex-col sm:flex-row items-center justify-between gap-3">
          <span>DineOS · Commercial Multi-Tenant QR Restaurant SaaS · 100% Real Operational Data</span>
          <div className="flex items-center gap-5 font-semibold">
            <Link href="/terms" className="hover:text-teal-700 transition">
              Terms of Service
            </Link>
            <Link href="/privacy" className="hover:text-teal-700 transition">
              Privacy Policy
            </Link>
            <Link href="/admin" className="hover:text-teal-700 transition">
              Platform Admin
            </Link>
          </div>
        </div>
      </footer>
    </div>
  );
}
