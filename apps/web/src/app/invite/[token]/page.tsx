"use client";

import React, { useEffect, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import Link from "next/link";
import { apiRequest } from "@dineos/api-client";
import { Eye, EyeOff, Loader2, ShieldCheck, UtensilsCrossed } from "lucide-react";
import { API_V1 } from "@/lib/config";
import { getHomeRouteForRole, useAuth } from "@/lib/auth-context";

export default function AcceptInvitePage() {
  const params = useParams();
  const router = useRouter();
  const { setAuthSession } = useAuth();
  const token = String(params?.token || "");

  const [invite, setInvite] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [phone, setPhone] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showPass, setShowPass] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (!token) return;
    apiRequest<any>(API_V1, `/auth/invite/${encodeURIComponent(token)}`)
      .then((res) => {
        setInvite(res);
        setLoading(false);
      })
      .catch((e: any) => {
        setError(e?.detail || "This staff invitation link is invalid or has expired.");
        setLoading(false);
      });
  }, [token]);

  const handleAccept = async (e: React.FormEvent) => {
    e.preventDefault();
    if (password.length < 8) {
      setError("Password must be at least 8 characters long.");
      return;
    }
    if (password !== confirmPassword) {
      setError("Passwords do not match.");
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      const auth = await apiRequest<any>(API_V1, "/auth/accept-invite", {
        method: "POST",
        body: {
          token,
          password,
          phone: phone.trim() || undefined,
        },
      });
      setAuthSession(auth.access_token, auth.refresh_token, auth.user);
      const role = auth.user?.roles?.[0]?.role || null;
      const onboardingDone = auth.user?.restaurant?.onboarding_completed ?? true;
      router.push(getHomeRouteForRole(role, onboardingDone));
    } catch (err: any) {
      setError(err?.detail || err?.message || "Failed to activate staff account.");
    } finally {
      setSubmitting(false);
    }
  };

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-50 text-slate-600">
        <Loader2 className="w-6 h-6 animate-spin mr-2 text-teal-700" /> Verifying staff invitation...
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-slate-50 flex items-center justify-center px-4 py-12">
      <div className="max-w-md w-full bg-white rounded-3xl border border-slate-200 p-8 shadow-sm space-y-6">
        <div className="text-center space-y-2">
          <div className="w-12 h-12 rounded-2xl bg-teal-700 text-white flex items-center justify-center mx-auto shadow-sm">
            <UtensilsCrossed className="w-6 h-6" />
          </div>
          <h1 className="text-2xl font-extrabold text-slate-900 tracking-tight">Join Your Restaurant Team</h1>
        </div>

        {!invite ? (
          <div className="space-y-4 text-center">
            <div className="p-4 rounded-2xl bg-rose-50 border border-rose-200 text-rose-700 text-sm">{error}</div>
            <Link
              href="/login"
              className="inline-block px-5 py-2.5 rounded-xl bg-slate-900 text-white text-sm font-bold"
            >
              Go to Sign In
            </Link>
          </div>
        ) : (
          <>
            <div className="p-4 rounded-2xl bg-teal-50/70 border border-teal-200 space-y-1 text-sm">
              <div className="text-xs font-bold uppercase text-teal-700 flex items-center gap-1.5">
                <ShieldCheck className="w-4 h-4" /> Verified Invitation
              </div>
              <div className="font-extrabold text-slate-900 text-base">{invite.restaurant_name}</div>
              <div className="text-xs text-slate-600">
                Welcome <strong>{invite.full_name}</strong> ({invite.email})
              </div>
              <div className="text-xs text-slate-600">
                Assigned Role:{" "}
                <span className="font-bold text-teal-900">{invite.role.replaceAll("_", " ")}</span>
              </div>
            </div>

            {error && (
              <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs font-medium">
                {error}
              </div>
            )}

            <form onSubmit={handleAccept} className="space-y-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Phone Number (Optional)</label>
                <input
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  placeholder="+91 98765 43210"
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Create Password (8+ characters)</label>
                <div className="relative">
                  <input
                    required
                    minLength={8}
                    type={showPass ? "text" : "password"}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Enter a strong password"
                    className="w-full px-3.5 py-2.5 pr-10 rounded-xl border border-slate-300 text-sm"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPass((v) => !v)}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700"
                    aria-label="Toggle password visibility"
                  >
                    {showPass ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Confirm Password</label>
                <input
                  required
                  minLength={8}
                  type={showPass ? "text" : "password"}
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  placeholder="Re-enter your password"
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm"
                />
              </div>

              <button
                type="submit"
                disabled={submitting}
                className="w-full py-3 rounded-2xl bg-teal-700 hover:bg-teal-800 disabled:opacity-60 text-white font-bold text-sm shadow-sm transition"
              >
                {submitting ? "Activating your account..." : "Activate Account & Open Console"}
              </button>
            </form>
          </>
        )}
      </div>
    </div>
  );
}
