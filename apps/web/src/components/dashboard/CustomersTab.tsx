"use client";

import React, { useCallback, useEffect, useState } from "react";
import { apiRequest } from "@dineos/api-client";
import { formatMinorCurrency } from "@dineos/ui";
import { Award, Download, Heart, MessageSquare, ShieldAlert, Star, Tag, UserPlus } from "lucide-react";
import { API_V1 } from "@/lib/config";

interface Props {
  accessToken: string;
  currency: string;
  canWriteCustomers: boolean;
  canPrivacy: boolean;
  canReadFeedback: boolean;
  canManagePromos: boolean;
  onFeedback: (msg: string | null, err: string | null) => void;
}

export function CustomersTab({
  accessToken,
  currency,
  canWriteCustomers,
  canPrivacy,
  canReadFeedback,
  canManagePromos,
  onFeedback,
}: Props) {
  const [customers, setCustomers] = useState<any[]>([]);
  const [feedback, setFeedback] = useState<any[]>([]);
  const [promos, setPromos] = useState<any[]>([]);
  const [busy, setBusy] = useState(false);

  // Add customer form
  const [custName, setCustName] = useState("");
  const [custPhone, setCustPhone] = useState("");
  const [custEmail, setCustEmail] = useState("");
  const [custConsent, setCustConsent] = useState(true);

  // Loyalty adjust
  const [loyaltyCust, setLoyaltyCust] = useState<any>(null);
  const [loyaltyDelta, setLoyaltyDelta] = useState("");
  const [loyaltyReason, setLoyaltyReason] = useState("");

  // Promo create
  const [promoCode, setPromoCode] = useState("");
  const [promoName, setPromoName] = useState("");
  const [promoType, setPromoType] = useState<"PERCENT_BPS" | "FIXED_MINOR">("PERCENT_BPS");
  const [promoVal, setPromoVal] = useState("");
  const [promoMinRupees, setPromoMinRupees] = useState("");
  const [promoMaxRupees, setPromoMaxRupees] = useState("");

  const loadAll = useCallback(async () => {
    if (!accessToken) return;
    const [c, f, p] = await Promise.all([
      apiRequest<any[]>(API_V1, "/customers", { token: accessToken }).catch(() => []),
      canReadFeedback ? apiRequest<any[]>(API_V1, "/feedback", { token: accessToken }).catch(() => []) : Promise.resolve([]),
      canManagePromos ? apiRequest<any[]>(API_V1, "/promotions", { token: accessToken }).catch(() => []) : Promise.resolve([]),
    ]);
    setCustomers(c);
    setFeedback(f);
    setPromos(p);
  }, [accessToken, canReadFeedback, canManagePromos]);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  const run = async (fn: () => Promise<void>, okMsg: string) => {
    setBusy(true);
    onFeedback(null, null);
    try {
      await fn();
      await loadAll();
      onFeedback(okMsg, null);
    } catch (e: any) {
      onFeedback(null, e?.detail || e?.message || "Action failed.");
    } finally {
      setBusy(false);
    }
  };

  const handleExportCustomer = async (cust: any) => {
    try {
      const data = await apiRequest<any>(API_V1, `/customers/${cust.id}/export`, { token: accessToken });
      const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `customer_${cust.id}_export.json`;
      a.click();
      URL.revokeObjectURL(url);
      onFeedback(`Exported customer data for ${cust.full_name}.`, null);
    } catch (e: any) {
      onFeedback(null, e?.detail || "Export failed.");
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-extrabold text-slate-900 tracking-tight">Customers, Loyalty, Feedback &amp; Promotions</h1>
        <p className="text-xs text-slate-500 mt-0.5">
          Consent-first guest profiles with privacy export/anonymization, live dining ratings, and POS promotion codes.
        </p>
      </div>

      {/* Customers & Loyalty */}
      <section className="bg-white rounded-2xl border border-slate-200 p-5 shadow-xs space-y-4">
        <h2 className="font-bold text-slate-900 flex items-center gap-2">
          <Heart className="w-4 h-4 text-teal-700" /> Consented Customer Directory ({customers.length})
        </h2>

        {canWriteCustomers && (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              run(async () => {
                await apiRequest(API_V1, "/customers", {
                  method: "POST",
                  token: accessToken,
                  body: {
                    full_name: custName.trim(),
                    phone: custPhone.trim() || undefined,
                    email: custEmail.trim() || undefined,
                    consent_profile: custConsent,
                  },
                });
                setCustName("");
                setCustPhone("");
                setCustEmail("");
              }, "Customer profile saved.");
            }}
            className="grid grid-cols-1 sm:grid-cols-4 gap-2.5 p-3.5 rounded-xl bg-slate-50 border border-slate-200"
          >
            <input required value={custName} onChange={(e) => setCustName(e.target.value)} placeholder="Customer Name" className="px-3 py-2 rounded-xl border border-slate-300 bg-white text-xs" />
            <input value={custPhone} onChange={(e) => setCustPhone(e.target.value)} placeholder="Phone (optional)" className="px-3 py-2 rounded-xl border border-slate-300 bg-white text-xs" />
            <input type="email" value={custEmail} onChange={(e) => setCustEmail(e.target.value)} placeholder="Email (optional)" className="px-3 py-2 rounded-xl border border-slate-300 bg-white text-xs" />
            <button disabled={busy} className="px-4 py-2 rounded-xl bg-teal-700 text-white text-xs font-bold inline-flex items-center justify-center gap-1">
              <UserPlus className="w-3.5 h-3.5" /> Add Guest
            </button>
            <label className="sm:col-span-4 flex items-center gap-2 text-[11px] text-slate-600">
              <input type="checkbox" checked={custConsent} onChange={(e) => setCustConsent(e.target.checked)} required />
              Guest explicitly consented to saving their dining profile
            </label>
          </form>
        )}

        {loyaltyCust && (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              run(async () => {
                await apiRequest(API_V1, `/customers/${loyaltyCust.id}/loyalty`, {
                  method: "POST",
                  token: accessToken,
                  body: { points_delta: parseInt(loyaltyDelta, 10), reason: loyaltyReason.trim() },
                });
                setLoyaltyCust(null);
                setLoyaltyDelta("");
                setLoyaltyReason("");
              }, `Loyalty points updated for ${loyaltyCust.full_name}.`);
            }}
            className="p-3.5 rounded-xl bg-amber-50 border border-amber-200 grid grid-cols-1 sm:grid-cols-4 gap-2 items-center"
          >
            <div className="text-xs font-bold text-slate-900">
              Adjust points for {loyaltyCust.full_name} ({loyaltyCust.loyalty_points} pts)
            </div>
            <input required type="number" value={loyaltyDelta} onChange={(e) => setLoyaltyDelta(e.target.value)} placeholder="Delta (e.g. 50 or -20)" className="px-3 py-1.5 rounded-lg border border-amber-300 bg-white text-xs font-mono" />
            <input required value={loyaltyReason} onChange={(e) => setLoyaltyReason(e.target.value)} placeholder="Reason" className="px-3 py-1.5 rounded-lg border border-amber-300 bg-white text-xs" />
            <div className="flex gap-1.5">
              <button disabled={busy} className="flex-1 py-1.5 rounded-lg bg-slate-900 text-white text-xs font-bold">Save</button>
              <button type="button" onClick={() => setLoyaltyCust(null)} className="px-2.5 py-1.5 rounded-lg border text-xs">Cancel</button>
            </div>
          </form>
        )}

        {customers.length === 0 ? (
          <p className="text-sm text-slate-500 py-6 text-center">No customer profiles stored yet.</p>
        ) : (
          <div className="divide-y divide-slate-100">
            {customers.map((c) => (
              <div key={c.id} className="py-3 flex flex-wrap items-center justify-between gap-3">
                <div>
                  <div className="font-bold text-sm text-slate-900">{c.full_name}</div>
                  <div className="text-xs text-slate-500">
                    {[c.phone, c.email].filter(Boolean).join(" · ") || "No contact info"} ·{" "}
                    <strong className="text-teal-800 font-mono">{c.loyalty_points} pts</strong>
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-1.5">
                  {canWriteCustomers && (
                    <button
                      onClick={() => setLoyaltyCust(c)}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-300 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                    >
                      <Award className="w-3.5 h-3.5" /> Points
                    </button>
                  )}
                  {canPrivacy && (
                    <>
                      <button
                        onClick={() => handleExportCustomer(c)}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-300 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                      >
                        <Download className="w-3.5 h-3.5" /> Export
                      </button>
                      <button
                        onClick={() => {
                          if (!window.confirm(`Permanently anonymize PII for ${c.full_name}?`)) return;
                          run(
                            () => apiRequest(API_V1, `/customers/${c.id}/anonymize`, { method: "DELETE", token: accessToken }),
                            `Customer ${c.full_name} anonymized.`
                          );
                        }}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-rose-200 text-xs font-semibold text-rose-700 hover:bg-rose-50"
                      >
                        <ShieldAlert className="w-3.5 h-3.5" /> Anonymize
                      </button>
                    </>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Promotions & Coupons */}
        {canManagePromos && (
          <section className="bg-white rounded-2xl border border-slate-200 p-5 shadow-xs space-y-4">
            <h2 className="font-bold text-slate-900 flex items-center gap-2">
              <Tag className="w-4 h-4 text-teal-700" /> Promotions &amp; Coupon Codes ({promos.length})
            </h2>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                run(async () => {
                  const valueNum = parseFloat(promoVal || "0");
                  const discountValue = promoType === "PERCENT_BPS" ? Math.round(valueNum * 100) : Math.round(valueNum * 100);
                  await apiRequest(API_V1, "/promotions", {
                    method: "POST",
                    token: accessToken,
                    body: {
                      code: promoCode.trim().toUpperCase(),
                      name: promoName.trim(),
                      discount_type: promoType,
                      discount_value: discountValue,
                      min_order_minor: Math.round(parseFloat(promoMinRupees || "0") * 100),
                      max_discount_minor: promoMaxRupees ? Math.round(parseFloat(promoMaxRupees) * 100) : undefined,
                    },
                  });
                  setPromoCode("");
                  setPromoName("");
                  setPromoVal("");
                  setPromoMinRupees("");
                  setPromoMaxRupees("");
                }, "Promotion code created and ready in POS.");
              }}
              className="space-y-2.5 p-3.5 rounded-xl bg-slate-50 border border-slate-200"
            >
              <div className="grid grid-cols-2 gap-2">
                <input required value={promoCode} onChange={(e) => setPromoCode(e.target.value.toUpperCase())} placeholder="Code (e.g. LUNCH10)" className="px-3 py-2 rounded-xl border border-slate-300 bg-white text-xs font-mono" />
                <input required value={promoName} onChange={(e) => setPromoName(e.target.value)} placeholder="Campaign name" className="px-3 py-2 rounded-xl border border-slate-300 bg-white text-xs" />
                <select value={promoType} onChange={(e) => setPromoType(e.target.value as any)} className="px-3 py-2 rounded-xl border border-slate-300 bg-white text-xs">
                  <option value="PERCENT_BPS">Percentage Off (%)</option>
                  <option value="FIXED_MINOR">Flat Amount Off (₹)</option>
                </select>
                <input required type="number" step="0.01" min="0.01" value={promoVal} onChange={(e) => setPromoVal(e.target.value)} placeholder={promoType === "PERCENT_BPS" ? "Percent (e.g. 10)" : "Amount ₹"} className="px-3 py-2 rounded-xl border border-slate-300 bg-white text-xs font-mono" />
                <input type="number" step="0.01" min="0" value={promoMinRupees} onChange={(e) => setPromoMinRupees(e.target.value)} placeholder="Min order ₹ (optional)" className="px-3 py-2 rounded-xl border border-slate-300 bg-white text-xs font-mono" />
                <input type="number" step="0.01" min="0" value={promoMaxRupees} onChange={(e) => setPromoMaxRupees(e.target.value)} placeholder="Max cap ₹ (optional)" className="px-3 py-2 rounded-xl border border-slate-300 bg-white text-xs font-mono" />
              </div>
              <button disabled={busy} className="w-full py-2 rounded-xl bg-slate-900 text-white text-xs font-bold">
                Create Promotion Code
              </button>
            </form>

            {promos.length === 0 ? (
              <p className="text-xs text-slate-500 py-4 text-center">No active coupon codes configured.</p>
            ) : (
              <div className="divide-y divide-slate-100">
                {promos.map((p) => (
                  <div key={p.id} className="py-2.5 flex items-center justify-between text-xs">
                    <div>
                      <span className="font-mono font-bold text-teal-800 bg-teal-50 px-2 py-0.5 rounded">{p.code}</span>
                      <span className="ml-2 font-semibold text-slate-900">{p.name}</span>
                      <div className="text-slate-500 mt-0.5">
                        {p.discount_type === "PERCENT_BPS"
                          ? `${(p.discount_value / 100).toFixed(1)}% off`
                          : `${formatMinorCurrency(p.discount_value, currency)} flat off`}
                        {p.min_order_minor > 0 && ` · Min ${formatMinorCurrency(p.min_order_minor, currency)}`}
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${p.is_active ? "bg-emerald-100 text-emerald-800" : "bg-slate-200 text-slate-600"}`}>
                        {p.is_active ? "Active" : "Paused"}
                      </span>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() =>
                          run(
                            () =>
                              apiRequest(API_V1, `/promotions/${p.id}`, {
                                method: "PATCH",
                                token: accessToken,
                                body: { is_active: !p.is_active },
                              }),
                            `Promotion ${p.code} ${p.is_active ? "paused" : "activated"}.`
                          )
                        }
                        className="px-2 py-1 rounded-lg border border-slate-300 hover:bg-slate-50 text-[10px] font-bold text-slate-700"
                      >
                        {p.is_active ? "Pause" : "Activate"}
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>
        )}

        {/* Guest Feedback */}
        {canReadFeedback && (
          <section className="bg-white rounded-2xl border border-slate-200 p-5 shadow-xs space-y-3">
            <h2 className="font-bold text-slate-900 flex items-center gap-2">
              <MessageSquare className="w-4 h-4 text-teal-700" /> Guest Feedback &amp; Ratings ({feedback.length})
            </h2>
            {feedback.length === 0 ? (
              <p className="text-sm text-slate-500 py-8 text-center">
                No guest reviews submitted yet. Diners can rate their visit directly from their post-payment digital receipt.
              </p>
            ) : (
              <div className="divide-y divide-slate-100 max-h-96 overflow-y-auto">
                {feedback.map((f) => (
                  <div key={f.id} className="py-3 space-y-1">
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-0.5 text-amber-500">
                        {Array.from({ length: 5 }).map((_, idx) => (
                          <Star key={idx} className={`w-3.5 h-3.5 ${idx < f.rating ? "fill-amber-400" : "text-slate-200"}`} />
                        ))}
                        <span className="ml-1.5 text-xs font-bold text-slate-900">{f.rating}/5</span>
                      </div>
                      <span className="text-[11px] text-slate-400">{new Date(f.created_at).toLocaleDateString()}</span>
                    </div>
                    {f.comment && <p className="text-xs text-slate-700">{f.comment}</p>}
                    {f.complaint_status !== "NONE" && (
                      <div className="flex items-center gap-2 pt-1">
                        <span
                          className={`inline-block px-2 py-0.5 rounded text-[10px] font-bold ${
                            f.complaint_status === "RESOLVED"
                              ? "bg-emerald-100 text-emerald-800"
                              : "bg-rose-100 text-rose-800"
                          }`}
                        >
                          Complaint: {f.complaint_status}
                        </span>
                        {f.complaint_status !== "RESOLVED" && (
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() =>
                              run(
                                () =>
                                  apiRequest(API_V1, `/feedback/${f.id}`, {
                                    method: "PATCH",
                                    token: accessToken,
                                    body: { complaint_status: "RESOLVED" },
                                  }),
                                "Guest complaint marked resolved."
                              )
                            }
                            className="px-2 py-0.5 rounded-lg bg-teal-700 text-white text-[10px] font-bold hover:bg-teal-800"
                          >
                            Mark Resolved
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </section>
        )}
      </div>
    </div>
  );
}
