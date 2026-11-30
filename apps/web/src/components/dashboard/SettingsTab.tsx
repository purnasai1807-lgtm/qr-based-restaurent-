"use client";

import React, { useCallback, useEffect, useState } from "react";
import { apiRequest } from "@dineos/api-client";
import { formatMinorCurrency } from "@dineos/ui";
import { CreditCard, KeyRound, LifeBuoy, ScrollText, Settings, Upload } from "lucide-react";
import { API_V1 } from "@/lib/config";
import { useAuth, type SessionUser } from "@/lib/auth-context";

interface Props {
  accessToken: string;
  restaurant: any;
  onRestaurantChange: (next: any) => void;
  canReadAudit: boolean;
  onFeedback: (msg: string | null, err: string | null) => void;
  onRefreshProfile: () => Promise<void>;
}

const ALL_ORDER_TYPES = ["DINE_IN", "TAKEAWAY", "PICKUP", "DELIVERY"];

export function SettingsTab({
  accessToken,
  restaurant,
  onRestaurantChange,
  canReadAudit,
  onFeedback,
  onRefreshProfile,
}: Props) {
  const { setAuthSession } = useAuth();
  const [subscription, setSubscription] = useState<any>(null);
  const [auditLogs, setAuditLogs] = useState<any[]>([]);
  const [busy, setBusy] = useState(false);

  // Change password
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmNewPassword, setConfirmNewPassword] = useState("");

  // Support ticket
  const [ticketSubject, setTicketSubject] = useState("");
  const [ticketDesc, setTicketDesc] = useState("");
  const [ticketPriority, setTicketPriority] = useState("NORMAL");

  const loadMeta = useCallback(async () => {
    if (!accessToken) return;
    const [sub, logs] = await Promise.all([
      apiRequest<any>(API_V1, "/subscription", { token: accessToken }).catch(() => null),
      canReadAudit ? apiRequest<any[]>(API_V1, "/audit-logs", { token: accessToken }).catch(() => []) : Promise.resolve([]),
    ]);
    setSubscription(sub);
    setAuditLogs(logs);
  }, [accessToken, canReadAudit]);

  useEffect(() => {
    loadMeta();
  }, [loadMeta]);

  const handleLogoUpload = async (file: File) => {
    setBusy(true);
    onFeedback(null, null);
    try {
      const formData = new FormData();
      formData.append("file", file);
      const res = await fetch(`${API_V1}/restaurant/logo`, {
        method: "POST",
        headers: { Authorization: `Bearer ${accessToken}` },
        body: formData,
      });
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        throw new Error(body.detail || "Logo upload failed.");
      }
      const data = await res.json();
      onRestaurantChange({ ...restaurant, logo_url: data.logo_url });
      await onRefreshProfile();
      onFeedback("Restaurant logo uploaded and live across QR menus & navigation.", null);
    } catch (e: any) {
      onFeedback(null, e?.message || "Logo upload failed.");
    } finally {
      setBusy(false);
    }
  };

  const toggleOrderType = (type: string) => {
    const current: string[] = restaurant.enabled_order_types || ["DINE_IN"];
    const exists = current.includes(type);
    const next = exists ? current.filter((x) => x !== type) : [...current, type];
    if (next.length === 0) return;
    onRestaurantChange({ ...restaurant, enabled_order_types: next });
  };

  if (!restaurant) return null;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-extrabold text-slate-900 tracking-tight">Settings, GST, Subscription &amp; Audit</h1>
        <p className="text-xs text-slate-500 mt-0.5">
          Configure your live restaurant branding, India GST billing rules, subscription usage, and compliance audit logs.
        </p>
      </div>

      {/* Main Restaurant Profile & Tax Config */}
      <section className="bg-white rounded-2xl border border-slate-200 p-6 shadow-xs space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-4 pb-4 border-b border-slate-100">
          <div className="flex items-center gap-4">
            {restaurant.logo_url ? (
              <img
                src={restaurant.logo_url}
                alt={restaurant.name}
                className="w-16 h-16 rounded-2xl object-cover border border-slate-200"
              />
            ) : (
              <div className="w-16 h-16 rounded-2xl bg-slate-100 border border-dashed border-slate-300 flex items-center justify-center text-slate-400">
                <Settings className="w-6 h-6" />
              </div>
            )}
            <div>
              <div className="font-bold text-slate-900">{restaurant.name}</div>
              <div className="text-xs text-slate-500">Shown on guest QR menus, reservation pages, and digital receipts.</div>
            </div>
          </div>
          <label className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-xs font-bold text-slate-700 cursor-pointer">
            <Upload className="w-3.5 h-3.5" /> Upload Logo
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
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 text-sm">
          <div>
            <label className="block text-xs font-semibold text-slate-600 mb-1">Restaurant Display Name</label>
            <input
              value={restaurant.name || ""}
              onChange={(e) => onRestaurantChange({ ...restaurant, name: e.target.value })}
              className="w-full px-3 py-2 rounded-xl border border-slate-300"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-600 mb-1">Legal Entity Name (on Tax Invoice)</label>
            <input
              value={restaurant.legal_name || ""}
              onChange={(e) => onRestaurantChange({ ...restaurant, legal_name: e.target.value })}
              placeholder="e.g. Hospitality Pvt. Ltd."
              className="w-full px-3 py-2 rounded-xl border border-slate-300"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-600 mb-1">GSTIN</label>
            <input
              value={restaurant.gstin || ""}
              onChange={(e) => onRestaurantChange({ ...restaurant, gstin: e.target.value.toUpperCase() })}
              placeholder="e.g. 36ABCDE1234F1Z5"
              className="w-full px-3 py-2 rounded-xl border border-slate-300 font-mono"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-600 mb-1">Contact Phone</label>
            <input
              value={restaurant.contact_phone || ""}
              onChange={(e) => onRestaurantChange({ ...restaurant, contact_phone: e.target.value })}
              className="w-full px-3 py-2 rounded-xl border border-slate-300"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-600 mb-1">Contact Email</label>
            <input
              value={restaurant.contact_email || ""}
              onChange={(e) => onRestaurantChange({ ...restaurant, contact_email: e.target.value })}
              className="w-full px-3 py-2 rounded-xl border border-slate-300"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-600 mb-1">Business Address</label>
            <input
              value={restaurant.address || ""}
              onChange={(e) => onRestaurantChange({ ...restaurant, address: e.target.value })}
              className="w-full px-3 py-2 rounded-xl border border-slate-300"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-600 mb-1">Default GST Rate (%)</label>
            <input
              type="number"
              step="0.5"
              min="0"
              max="28"
              value={(restaurant.default_tax_rate_bps ?? 500) / 100}
              onChange={(e) =>
                onRestaurantChange({ ...restaurant, default_tax_rate_bps: Math.round(parseFloat(e.target.value || "0") * 100) })
              }
              className="w-full px-3 py-2 rounded-xl border border-slate-300 font-mono"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-600 mb-1">Service Charge (%)</label>
            <input
              type="number"
              step="0.5"
              min="0"
              max="20"
              value={(restaurant.service_charge_bps ?? 0) / 100}
              onChange={(e) =>
                onRestaurantChange({ ...restaurant, service_charge_bps: Math.round(parseFloat(e.target.value || "0") * 100) })
              }
              className="w-full px-3 py-2 rounded-xl border border-slate-300 font-mono"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-600 mb-1">Receipt Footer Message</label>
            <input
              value={restaurant.receipt_footer || ""}
              onChange={(e) => onRestaurantChange({ ...restaurant, receipt_footer: e.target.value })}
              placeholder="Thank you for dining with us!"
              className="w-full px-3 py-2 rounded-xl border border-slate-300"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-600 mb-1">Brand Primary Color</label>
            <input
              type="color"
              value={restaurant.brand_primary_color || "#0F766E"}
              onChange={(e) => onRestaurantChange({ ...restaurant, brand_primary_color: e.target.value })}
              className="w-full h-10 rounded-xl border border-slate-300 p-1"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-600 mb-1">Brand Accent Color</label>
            <input
              type="color"
              value={restaurant.brand_accent_color || "#D97706"}
              onChange={(e) => onRestaurantChange({ ...restaurant, brand_accent_color: e.target.value })}
              className="w-full h-10 rounded-xl border border-slate-300 p-1"
            />
          </div>
        </div>

        {/* Order Types & Feature Toggles */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2 border-t border-slate-100">
          <div>
            <div className="text-xs font-bold text-slate-700 mb-2">Enabled Order Types</div>
            <div className="flex flex-wrap gap-2">
              {ALL_ORDER_TYPES.map((ot) => {
                const active = (restaurant.enabled_order_types || []).includes(ot);
                return (
                  <button
                    key={ot}
                    type="button"
                    onClick={() => toggleOrderType(ot)}
                    className={`px-3 py-1.5 rounded-xl text-xs font-bold border transition ${
                      active ? "bg-teal-700 text-white border-teal-700" : "bg-white text-slate-600 border-slate-300"
                    }`}
                  >
                    {ot.replaceAll("_", " ")}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="space-y-2 text-xs font-medium text-slate-700">
            <label className="flex items-center gap-2">
              <input
                type="checkbox"
                checked={Boolean(restaurant.tax_inclusive)}
                onChange={(e) => onRestaurantChange({ ...restaurant, tax_inclusive: e.target.checked })}
              />
              Menu prices are GST tax-inclusive
            </label>
            <label className="flex items-center gap-2">
              <input
                type="checkbox"
                checked={Boolean(restaurant.veg_filter_enabled)}
                onChange={(e) => onRestaurantChange({ ...restaurant, veg_filter_enabled: e.target.checked })}
              />
              Show Veg / Non-Veg dietary filter on QR menu
            </label>
            <label className="flex items-center gap-2">
              <input
                type="checkbox"
                checked={Boolean(restaurant.feedback_enabled)}
                onChange={(e) => onRestaurantChange({ ...restaurant, feedback_enabled: e.target.checked })}
              />
              Collect guest feedback on post-payment digital receipt
            </label>
            <label className="flex items-center gap-2">
              <input
                type="checkbox"
                checked={Boolean(restaurant.loyalty_enabled)}
                onChange={(e) => onRestaurantChange({ ...restaurant, loyalty_enabled: e.target.checked })}
              />
              Enable customer loyalty points
            </label>
          </div>
        </div>

        <button
          disabled={busy}
          onClick={async () => {
            setBusy(true);
            onFeedback(null, null);
            try {
              const updated = await apiRequest<any>(API_V1, "/restaurant", {
                method: "PATCH",
                token: accessToken,
                body: {
                  name: restaurant.name,
                  legal_name: restaurant.legal_name || null,
                  gstin: restaurant.gstin || null,
                  contact_phone: restaurant.contact_phone || null,
                  contact_email: restaurant.contact_email || null,
                  address: restaurant.address || null,
                  default_tax_rate_bps: restaurant.default_tax_rate_bps,
                  service_charge_bps: restaurant.service_charge_bps,
                  receipt_footer: restaurant.receipt_footer || null,
                  brand_primary_color: restaurant.brand_primary_color,
                  brand_accent_color: restaurant.brand_accent_color,
                  tax_inclusive: restaurant.tax_inclusive,
                  veg_filter_enabled: restaurant.veg_filter_enabled,
                  feedback_enabled: restaurant.feedback_enabled,
                  loyalty_enabled: restaurant.loyalty_enabled,
                  enabled_order_types: restaurant.enabled_order_types,
                },
              });
              onRestaurantChange(updated);
              await onRefreshProfile();
              onFeedback("Restaurant settings saved and synced live.", null);
            } catch (e: any) {
              onFeedback(null, e?.detail || "Failed to save settings.");
            } finally {
              setBusy(false);
            }
          }}
          className="px-6 py-2.5 rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-sm font-bold shadow-xs"
        >
          {busy ? "Saving..." : "Save Restaurant Settings"}
        </button>
      </section>

      {/* Subscription Plan & Support Ticket */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {subscription && (
          <section className="bg-white rounded-2xl border border-slate-200 p-5 shadow-xs space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="font-bold text-slate-900 flex items-center gap-2">
                <CreditCard className="w-4 h-4 text-teal-700" /> Subscription Plan
              </h2>
              <span className="px-2.5 py-0.5 rounded-full bg-teal-100 text-teal-800 text-xs font-bold">
                {subscription.status}
              </span>
            </div>
            <div>
              <div className="text-xl font-extrabold text-slate-900">{subscription.plan.name}</div>
              <div className="text-xs text-slate-500 font-mono">
                {formatMinorCurrency(subscription.plan.monthly_price_minor, subscription.plan.currency)} / month
              </div>
            </div>
            <div className="space-y-2.5 text-xs">
              <div>
                <div className="flex justify-between mb-1">
                  <span className="text-slate-600">Branches</span>
                  <span className="font-mono font-bold">
                    {subscription.usage.branches} / {subscription.plan.max_branches}
                  </span>
                </div>
                <div className="h-2 rounded-full bg-slate-100 overflow-hidden">
                  <div
                    className="h-full bg-teal-600 rounded-full"
                    style={{
                      width: `${Math.min(100, (subscription.usage.branches / subscription.plan.max_branches) * 100)}%`,
                    }}
                  />
                </div>
              </div>
              <div>
                <div className="flex justify-between mb-1">
                  <span className="text-slate-600">Active Tables</span>
                  <span className="font-mono font-bold">
                    {subscription.usage.tables} / {subscription.plan.max_tables}
                  </span>
                </div>
                <div className="h-2 rounded-full bg-slate-100 overflow-hidden">
                  <div
                    className="h-full bg-teal-600 rounded-full"
                    style={{
                      width: `${Math.min(100, (subscription.usage.tables / subscription.plan.max_tables) * 100)}%`,
                    }}
                  />
                </div>
              </div>
              {typeof subscription.usage?.employees === "number" && (
                <div>
                  <div className="flex justify-between mb-1">
                    <span className="text-slate-600">Active Staff</span>
                    <span className="font-mono font-bold">
                      {subscription.usage.employees} / {subscription.plan.max_employees}
                    </span>
                  </div>
                  <div className="h-2 rounded-full bg-slate-100 overflow-hidden">
                    <div
                      className="h-full bg-teal-600 rounded-full"
                      style={{
                        width: `${Math.min(100, (subscription.usage.employees / subscription.plan.max_employees) * 100)}%`,
                      }}
                    />
                  </div>
                </div>
              )}
            </div>
          </section>
        )}

        {/* Raise Support Ticket */}
        <section className="bg-white rounded-2xl border border-slate-200 p-5 shadow-xs space-y-3">
          <h2 className="font-bold text-slate-900 flex items-center gap-2">
            <LifeBuoy className="w-4 h-4 text-teal-700" /> Contact Platform Support
          </h2>
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              setBusy(true);
              try {
                await apiRequest(API_V1, "/support/tickets", {
                  method: "POST",
                  token: accessToken,
                  body: { subject: ticketSubject.trim(), description: ticketDesc.trim(), priority: ticketPriority },
                });
                setTicketSubject("");
                setTicketDesc("");
                onFeedback("Support ticket submitted to DineOS Support Desk.", null);
              } catch (err: any) {
                onFeedback(null, err?.detail || "Failed to submit ticket.");
              } finally {
                setBusy(false);
              }
            }}
            className="space-y-2.5"
          >
            <div className="grid grid-cols-3 gap-2">
              <input
                required
                minLength={3}
                value={ticketSubject}
                onChange={(e) => setTicketSubject(e.target.value)}
                placeholder="Issue subject"
                className="col-span-2 px-3 py-2 rounded-xl border border-slate-300 text-xs"
              />
              <select
                value={ticketPriority}
                onChange={(e) => setTicketPriority(e.target.value)}
                className="px-3 py-2 rounded-xl border border-slate-300 text-xs bg-white"
              >
                <option value="NORMAL">Normal</option>
                <option value="HIGH">High</option>
                <option value="URGENT">Urgent</option>
              </select>
            </div>
            <textarea
              required
              minLength={5}
              rows={3}
              value={ticketDesc}
              onChange={(e) => setTicketDesc(e.target.value)}
              placeholder="Describe how we can help your restaurant team..."
              className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs"
            />
            <button disabled={busy} className="px-4 py-2 rounded-xl bg-slate-900 text-white text-xs font-bold">
              Submit Support Ticket
            </button>
          </form>
        </section>
      </div>

      {/* Account Security: Change Password */}
      <section className="bg-white rounded-2xl border border-slate-200 p-5 shadow-xs space-y-3">
        <div className="flex items-center justify-between flex-wrap gap-2">
          <h2 className="font-bold text-slate-900 flex items-center gap-2">
            <KeyRound className="w-4 h-4 text-teal-700" /> Account Security · Change Password
          </h2>
          <span className="text-[11px] text-slate-500">
            Changing your password immediately signs out all other devices.
          </span>
        </div>
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            onFeedback(null, null);
            if (newPassword.length < 8) {
              onFeedback(null, "New password must be at least 8 characters long.");
              return;
            }
            if (newPassword !== confirmNewPassword) {
              onFeedback(null, "New passwords do not match.");
              return;
            }
            setBusy(true);
            try {
              const res = await apiRequest<{ access_token: string; refresh_token: string; user: SessionUser }>(
                API_V1,
                "/auth/change-password",
                {
                  method: "POST",
                  token: accessToken,
                  body: { current_password: currentPassword, new_password: newPassword },
                }
              );
              setAuthSession(res.access_token, res.refresh_token, res.user);
              setCurrentPassword("");
              setNewPassword("");
              setConfirmNewPassword("");
              onFeedback("Password changed successfully and other sessions signed out.", null);
            } catch (err: any) {
              onFeedback(null, err?.detail || err?.message || "Unable to change password.");
            } finally {
              setBusy(false);
            }
          }}
          className="grid grid-cols-1 sm:grid-cols-4 gap-2.5"
        >
          <input
            required
            type="password"
            value={currentPassword}
            onChange={(e) => setCurrentPassword(e.target.value)}
            placeholder="Current password"
            className="px-3 py-2 rounded-xl border border-slate-300 text-xs"
          />
          <input
            required
            minLength={8}
            type="password"
            value={newPassword}
            onChange={(e) => setNewPassword(e.target.value)}
            placeholder="New password (8+ chars)"
            className="px-3 py-2 rounded-xl border border-slate-300 text-xs"
          />
          <input
            required
            minLength={8}
            type="password"
            value={confirmNewPassword}
            onChange={(e) => setConfirmNewPassword(e.target.value)}
            placeholder="Confirm new password"
            className="px-3 py-2 rounded-xl border border-slate-300 text-xs"
          />
          <button
            disabled={busy}
            className="px-4 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 disabled:opacity-60 text-white text-xs font-bold"
          >
            Update Password
          </button>
        </form>
      </section>

      {/* Tenant Audit Trail */}
      {canReadAudit && (
        <section className="bg-white rounded-2xl border border-slate-200 p-5 shadow-xs space-y-3">
          <h2 className="font-bold text-slate-900 flex items-center gap-2">
            <ScrollText className="w-4 h-4 text-slate-600" /> Compliance &amp; Activity Audit Trail ({auditLogs.length})
          </h2>
          {auditLogs.length === 0 ? (
            <p className="text-xs text-slate-500 py-6 text-center">No audit events recorded yet.</p>
          ) : (
            <div className="space-y-1.5 max-h-72 overflow-y-auto text-xs font-mono">
              {auditLogs.map((a) => (
                <div key={a.id} className="p-2.5 rounded-xl bg-slate-50 border border-slate-100 flex flex-wrap justify-between gap-2">
                  <span>
                    <strong className="text-slate-900">{a.action}</strong>{" "}
                    <span className="text-slate-500">({a.entity_type})</span> ·{" "}
                    <span className="text-teal-700">{a.actor_role}</span>
                  </span>
                  <span className="text-slate-400">{new Date(a.created_at).toLocaleString()}</span>
                </div>
              ))}
            </div>
          )}
        </section>
      )}
    </div>
  );
}
