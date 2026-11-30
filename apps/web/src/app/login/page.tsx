"use client";

import React, { Suspense, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { apiRequest } from "@dineos/api-client";
import {
  AlertCircle,
  CheckCircle2,
  Eye,
  EyeOff,
  Loader2,
  UtensilsCrossed,
} from "lucide-react";
import { API_V1 } from "@/lib/config";
import { getHomeRouteForRole, useAuth, type SessionUser } from "@/lib/auth-context";

function LoginForm() {
  const searchParams = useSearchParams();
  const initialMode = searchParams.get("mode") === "register" ? "register" : "login";
  const [mode, setMode] = useState<"login" | "register">(initialMode);

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [fullName, setFullName] = useState("");
  const [phone, setPhone] = useState("");
  const [restaurantName, setRestaurantName] = useState("");
  const [currency, setCurrency] = useState("INR");
  const [timezone, setTimezone] = useState("Asia/Kolkata");
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const router = useRouter();
  const { setAuthSession } = useAuth();

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      const endpoint = mode === "register" ? "/auth/register-owner" : "/auth/login";
      const body =
        mode === "register"
          ? {
              full_name: fullName.trim(),
              email: email.trim(),
              phone: phone.trim() || undefined,
              password,
              restaurant_name: restaurantName.trim(),
              currency,
              timezone,
            }
          : { email: email.trim(), password };

      const res = await apiRequest<{
        access_token: string;
        refresh_token: string;
        user: SessionUser;
      }>(API_V1, endpoint, { method: "POST", body });

      setAuthSession(res.access_token, res.refresh_token, res.user);
      const role = res.user.roles?.[0]?.role || null;
      const done = res.user.restaurant?.onboarding_completed ?? true;
      router.push(getHomeRouteForRole(role, done));
    } catch (err: any) {
      setError(err?.detail || err?.message || "Unable to sign in.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen grid grid-cols-1 lg:grid-cols-12 bg-[#f6f8fa]">
      {/* Brand Panel */}
      <div className="hidden lg:flex lg:col-span-5 bg-gradient-to-br from-teal-800 via-teal-900 to-slate-950 text-white p-12 flex-col justify-between">
        <Link href="/" className="flex items-center gap-2.5">
          <div className="w-10 h-10 rounded-xl bg-white/15 backdrop-blur flex items-center justify-center">
            <UtensilsCrossed className="w-5 h-5" />
          </div>
          <span className="font-extrabold text-xl tracking-tight">DineOS</span>
        </Link>

        <div className="space-y-6">
          <h1 className="text-3xl font-extrabold leading-tight">
            One platform for guests, waiters, kitchen, cashiers, and owners.
          </h1>
          <ul className="space-y-3 text-sm text-teal-100">
            {[
              "Unique opaque QR codes for every floor & table",
              "Real-time Kitchen Display & waiter service alerts",
              "Waiter Online / Cash / UPI / Card settlement & instant receipts",
              "Multi-tenant isolation with 12 granular staff roles",
              "100% real SQL analytics & recipe-linked inventory",
            ].map((item) => (
              <li key={item} className="flex items-start gap-2.5">
                <CheckCircle2 className="w-4 h-4 text-emerald-400 mt-0.5 shrink-0" />
                <span>{item}</span>
              </li>
            ))}
          </ul>
        </div>

        <p className="text-xs text-teal-200/70">DineOS Commercial Restaurant SaaS</p>
      </div>

      {/* Form Panel */}
      <div className="lg:col-span-7 flex items-center justify-center p-6 sm:p-10">
        <div className="w-full max-w-md bg-white rounded-3xl border border-slate-200 shadow-sm p-8">
          <Link href="/" className="flex lg:hidden items-center justify-center gap-2 mb-6">
            <div className="w-9 h-9 rounded-xl bg-teal-700 text-white flex items-center justify-center">
              <UtensilsCrossed className="w-5 h-5" />
            </div>
            <span className="font-extrabold text-xl text-slate-900">DineOS</span>
          </Link>

          <div className="mb-6">
            <h2 className="text-2xl font-extrabold text-slate-900">
              {mode === "register" ? "Create your restaurant account" : "Welcome back"}
            </h2>
            <p className="text-sm text-slate-500 mt-1">
              {mode === "register"
                ? "Start cleanly with your real branches, tables, menu, and QR codes."
                : "Sign in with your Owner, Manager, Admin, Kitchen, Waiter, or Cashier account."}
            </p>
          </div>

          <div className="grid grid-cols-2 p-1 rounded-xl bg-slate-100 mb-6">
            <button
              type="button"
              onClick={() => {
                setMode("login");
                setError(null);
              }}
              className={`py-2 text-sm font-semibold rounded-lg ${
                mode === "login" ? "bg-white text-slate-900 shadow-sm" : "text-slate-600"
              }`}
            >
              Sign In
            </button>
            <button
              type="button"
              onClick={() => {
                setMode("register");
                setError(null);
              }}
              className={`py-2 text-sm font-semibold rounded-lg ${
                mode === "register" ? "bg-white text-slate-900 shadow-sm" : "text-slate-600"
              }`}
            >
              Register Restaurant
            </button>
          </div>

          {error && (
            <div role="alert" className="mb-4 p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-sm flex items-start gap-2">
              <AlertCircle className="w-4 h-4 mt-0.5 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-4">
            {mode === "register" && (
              <>
                <div>
                  <label className="block text-xs font-semibold uppercase tracking-wide text-slate-600 mb-1.5">
                    Your Full Name
                  </label>
                  <input
                    required
                    type="text"
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                    placeholder="Enter your full name"
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm focus:border-teal-600 outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold uppercase tracking-wide text-slate-600 mb-1.5">
                    Restaurant Business Name
                  </label>
                  <input
                    required
                    type="text"
                    value={restaurantName}
                    onChange={(e) => setRestaurantName(e.target.value)}
                    placeholder="Enter your restaurant name"
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm focus:border-teal-600 outline-none"
                  />
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-semibold uppercase tracking-wide text-slate-600 mb-1.5">
                      Phone Number
                    </label>
                    <input
                      type="tel"
                      value={phone}
                      onChange={(e) => setPhone(e.target.value)}
                      placeholder="+91 98765 43210"
                      className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm focus:border-teal-600 outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold uppercase tracking-wide text-slate-600 mb-1.5">
                      Currency
                    </label>
                    <select
                      value={currency}
                      onChange={(e) => setCurrency(e.target.value)}
                      className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm bg-white"
                    >
                      <option value="INR">INR (₹)</option>
                      <option value="USD">USD ($)</option>
                      <option value="EUR">EUR (€)</option>
                      <option value="GBP">GBP (£)</option>
                      <option value="AED">AED</option>
                    </select>
                  </div>
                </div>
                <div>
                  <label className="block text-xs font-semibold uppercase tracking-wide text-slate-600 mb-1.5">
                    Timezone
                  </label>
                  <select
                    value={timezone}
                    onChange={(e) => setTimezone(e.target.value)}
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm bg-white"
                  >
                    <option value="Asia/Kolkata">Asia/Kolkata (IST)</option>
                    <option value="Asia/Dubai">Asia/Dubai (GST)</option>
                    <option value="Europe/London">Europe/London (GMT/BST)</option>
                    <option value="America/New_York">America/New_York (ET)</option>
                    <option value="UTC">UTC</option>
                  </select>
                </div>
              </>
            )}

            <div>
              <label className="block text-xs font-semibold uppercase tracking-wide text-slate-600 mb-1.5">
                Email Address
              </label>
              <input
                required
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@yourrestaurant.com"
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm focus:border-teal-600 outline-none"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold uppercase tracking-wide text-slate-600 mb-1.5">
                Password
              </label>
              <div className="relative">
                <input
                  required
                  type={showPassword ? "text" : "password"}
                  minLength={8}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Minimum 8 characters"
                  className="w-full px-3.5 py-2.5 pr-10 rounded-xl border border-slate-300 text-sm focus:border-teal-600 outline-none"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((s) => !s)}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700"
                  aria-label={showPassword ? "Hide password" : "Show password"}
                >
                  {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>

            <button
              type="submit"
              disabled={submitting}
              className="w-full py-3 rounded-xl bg-teal-700 hover:bg-teal-800 disabled:opacity-60 text-white font-bold text-sm flex items-center justify-center gap-2 shadow-sm"
            >
              {submitting && <Loader2 className="w-4 h-4 animate-spin" />}
              {mode === "register" ? "Create Account & Begin Setup" : "Sign In"}
            </button>
          </form>
        </div>
      </div>
    </div>
  );
}

export default function LoginPage() {
  return (
    <Suspense fallback={<div className="min-h-screen flex items-center justify-center text-slate-500">Loading...</div>}>
      <LoginForm />
    </Suspense>
  );
}
