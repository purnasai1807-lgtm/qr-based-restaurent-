"use client";

import React, { useState } from "react";
import Link from "next/link";
import { apiRequest } from "@dineos/api-client";
import { AlertCircle, ArrowLeft, CheckCircle2, KeyRound, Loader2, UtensilsCrossed } from "lucide-react";
import { API_V1 } from "@/lib/config";

export default function ForgotPasswordPage() {
  const [email, setEmail] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [sentMsg, setSentMsg] = useState<string | null>(null);
  const [emailConfigured, setEmailConfigured] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      const res = await apiRequest<{ message: string; email_delivery_configured?: boolean }>(
        API_V1,
        "/auth/forgot-password",
        {
          method: "POST",
          body: { email: email.trim() },
        }
      );
      setSentMsg(res.message);
      setEmailConfigured(res.email_delivery_configured !== false);
    } catch (err: any) {
      setError(err?.detail || err?.message || "Unable to process password reset request.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#faf9f6] flex items-center justify-center p-6">
      <div className="w-full max-w-md bg-white rounded-3xl border border-stone-200/90 shadow-xl shadow-stone-900/5 p-8 space-y-6 animate-fade-up">
        <div className="text-center space-y-2">
          <Link href="/" className="inline-flex items-center justify-center w-12 h-12 rounded-2xl bg-teal-700 text-white shadow-md">
            <UtensilsCrossed className="w-6 h-6" />
          </Link>
          <h1 className="text-2xl font-extrabold text-slate-900 tracking-tight">Reset your password</h1>
          <p className="text-sm text-slate-500">
            Enter the email address associated with your DineOS account and we&apos;ll send a secure reset link.
          </p>
        </div>

        {sentMsg ? (
          <div className="space-y-4">
            <div className="p-4 rounded-2xl bg-emerald-50 border border-emerald-200 text-emerald-900 text-sm flex items-start gap-2.5">
              <CheckCircle2 className="w-5 h-5 text-emerald-600 mt-0.5 shrink-0" />
              <div className="space-y-1">
                <p className="font-semibold">{sentMsg}</p>
                {!emailConfigured && (
                  <p className="text-xs text-emerald-800/80">
                    Note: Outbound email delivery requires <code>RESEND_API_KEY</code> in Vercel Environment Variables.
                  </p>
                )}
              </div>
            </div>
            <Link
              href="/login"
              className="w-full py-3 rounded-2xl bg-slate-900 hover:bg-slate-800 text-white font-bold text-sm flex items-center justify-center gap-2"
            >
              <ArrowLeft className="w-4 h-4" /> Back to Sign In
            </Link>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-4">
            {error && (
              <div role="alert" className="p-3.5 rounded-2xl bg-rose-50 border border-rose-200 text-rose-700 text-xs font-medium flex items-start gap-2">
                <AlertCircle className="w-4 h-4 mt-0.5 shrink-0" />
                <span>{error}</span>
              </div>
            )}

            <div>
              <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-600 mb-1.5">
                Email Address
              </label>
              <input
                required
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@yourrestaurant.com"
                className="w-full px-3.5 py-2.5 rounded-xl border border-stone-300 bg-stone-50/40 focus:bg-white text-sm"
              />
            </div>

            <button
              type="submit"
              disabled={submitting}
              className="w-full py-3.5 rounded-2xl bg-teal-700 hover:bg-teal-800 disabled:opacity-60 text-white font-extrabold text-sm flex items-center justify-center gap-2 shadow-md shadow-teal-900/15"
            >
              {submitting ? <Loader2 className="w-4 h-4 animate-spin" /> : <KeyRound className="w-4 h-4" />}
              Send Reset Link
            </button>

            <div className="text-center pt-1">
              <Link href="/login" className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-500 hover:text-teal-700">
                <ArrowLeft className="w-3.5 h-3.5" /> Return to Sign In
              </Link>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
