"use client";

import React, { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowRight,
  BarChart3,
  ChefHat,
  CreditCard,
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
    <div className="min-h-screen flex flex-col bg-gradient-to-b from-white via-slate-50 to-teal-50/40">
      <header className="border-b border-slate-200/80 bg-white/90 backdrop-blur sticky top-0 z-20">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-teal-700 text-white flex items-center justify-center shadow-sm">
              <UtensilsCrossed className="w-5 h-5" />
            </div>
            <span className="font-bold text-lg tracking-tight text-slate-900">DineOS</span>
          </div>
          <div className="flex items-center gap-3">
            <Link
              href="/login"
              className="px-4 py-2 text-sm font-medium text-slate-700 hover:text-slate-900 transition"
            >
              Sign In
            </Link>
            <Link
              href="/login?mode=register"
              className="px-4 py-2 rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-sm font-semibold shadow-sm transition"
            >
              Start Free Trial
            </Link>
          </div>
        </div>
      </header>

      <main className="flex-1 max-w-6xl mx-auto px-4 sm:px-6 py-14 sm:py-20">
        <div className="max-w-3xl mx-auto text-center">
          <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-teal-50 text-teal-800 border border-teal-200 text-xs font-semibold mb-5">
            <QrCode className="w-3.5 h-3.5" /> Multi-Tenant QR Restaurant SaaS
          </span>
          <h1 className="text-4xl sm:text-5xl font-extrabold tracking-tight text-slate-900 leading-tight">
            Powerful restaurant operations that feel effortless to use.
          </h1>
          <p className="mt-5 text-lg text-slate-600 leading-relaxed">
            Digitize your entire dining lifecycle — table QR ordering, reservation protection, real-time kitchen display,
            waiter alerts, GST-ready POS billing, Razorpay payments, and inventory — in one clean platform built for
            independent restaurants and multi-branch chains.
          </p>
          <div className="mt-8 flex flex-wrap items-center justify-center gap-4">
            <Link
              href="/login?mode=register"
              className="inline-flex items-center gap-2 px-6 py-3.5 rounded-xl bg-teal-700 hover:bg-teal-800 text-white font-semibold shadow-md transition"
            >
              Launch Your Restaurant <ArrowRight className="w-4 h-4" />
            </Link>
            <Link
              href="/login"
              className="inline-flex items-center gap-2 px-6 py-3.5 rounded-xl bg-white hover:bg-slate-50 text-slate-800 border border-slate-300 font-semibold transition"
            >
              Staff &amp; Owner Sign In
            </Link>
          </div>

          <form
            onSubmit={openQr}
            className="mt-10 max-w-md mx-auto bg-white p-2 rounded-2xl border border-slate-200 shadow-sm flex items-center gap-2"
          >
            <QrCode className="w-5 h-5 text-teal-700 ml-2.5 shrink-0" />
            <input
              type="text"
              value={qrInput}
              onChange={(e) => setQrInput(e.target.value)}
              placeholder="Paste a table QR token or URL to dine..."
              aria-label="Table QR token or URL"
              className="flex-1 text-sm outline-none bg-transparent text-slate-800 placeholder:text-slate-400"
            />
            <button
              type="submit"
              className="px-4 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold transition"
            >
              Open Table
            </button>
          </form>
        </div>

        <section className="mt-20 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
          {[
            {
              icon: Smartphone,
              title: "Instant Customer QR Menu",
              desc: "No app download required. Guests scan, filter veg/non-veg, customize dishes, track preparation live, call waiters, and pay.",
            },
            {
              icon: ChefHat,
              title: "Live Kitchen Display (KDS)",
              desc: "Zero-clutter real-time ticket board with prep timers, station filters, and instant item readiness notifications.",
            },
            {
              icon: CreditCard,
              title: "India-Ready POS & Billing",
              desc: "Multi-order session bills, configurable GST (CGST/SGST), split checks, cash drawer shifts, and verified Razorpay payments.",
            },
            {
              icon: QrCode,
              title: "Protected Table State Machine",
              desc: "Bulk QR generation, reserved-table protection, concurrency-safe dining sessions, and mandatory cleaning confirmation.",
            },
            {
              icon: BarChart3,
              title: "Honest Business Analytics",
              desc: "Plain-language KPIs calculated strictly from live orders, bills, prep durations, and inventory — never fabricated figures.",
            },
            {
              icon: ShieldCheck,
              title: "Strict Multi-Tenant Isolation",
              desc: "Every restaurant business runs in an isolated tenant environment with 12-role RBAC, branch scoping, and full audit trails.",
            },
          ].map((feat) => {
            const Icon = feat.icon;
            return (
              <div key={feat.title} className="bg-white rounded-2xl border border-slate-200 p-6 shadow-sm">
                <div className="w-11 h-11 rounded-xl bg-teal-50 text-teal-700 flex items-center justify-center mb-4">
                  <Icon className="w-5 h-5" />
                </div>
                <h2 className="font-semibold text-slate-900 text-base">{feat.title}</h2>
                <p className="mt-2 text-sm text-slate-600 leading-relaxed">{feat.desc}</p>
              </div>
            );
          })}
        </section>
      </main>

      <footer className="border-t border-slate-200 bg-white py-6 text-center text-xs text-slate-500">
        DineOS Multi-Tenant Restaurant Operations Platform · Simplicity First
      </footer>
    </div>
  );
}
