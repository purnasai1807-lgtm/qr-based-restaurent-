"use client";

import React, { useEffect, useState } from "react";
import { useParams } from "next/navigation";
import { apiRequest } from "@dineos/api-client";
import {
  CalendarClock,
  CheckCircle2,
  Loader2,
  MapPin,
  Phone,
  Printer,
  Users,
  UtensilsCrossed,
} from "lucide-react";
import { API_V1 } from "@/lib/config";

export default function PublicReservePage() {
  const params = useParams();
  const branchId = String(params?.branchId || "");
  const [info, setInfo] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [guestName, setGuestName] = useState("");
  const [guestPhone, setGuestPhone] = useState("");
  const [guestEmail, setGuestEmail] = useState("");
  const [partySize, setPartySize] = useState(2);
  const [startTime, setStartTime] = useState("");
  const [specialRequests, setSpecialRequests] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [confirmation, setConfirmation] = useState<any>(null);

  useEffect(() => {
    if (!branchId) return;
    apiRequest<any>(API_V1, `/public/branches/${branchId}/info`)
      .then((res) => {
        setInfo(res);
        setLoading(false);
      })
      .catch((e: any) => {
        setError(e?.detail || "This reservation link is invalid or the restaurant is currently unavailable.");
        setLoading(false);
      });
  }, [branchId]);

  const handleBook = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!startTime) {
      setError("Please select your preferred date and time.");
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      const res = await apiRequest<any>(API_V1, `/public/branches/${branchId}/reservations`, {
        method: "POST",
        body: {
          branch_id: branchId,
          guest_name: guestName.trim(),
          guest_phone: guestPhone.trim(),
          guest_email: guestEmail.trim() || undefined,
          party_size: partySize,
          start_time: new Date(startTime).toISOString(),
          special_requests: specialRequests.trim() || undefined,
        },
      });
      setConfirmation(res);
    } catch (err: any) {
      setError(err?.detail || err?.message || "Unable to complete reservation for this slot.");
    } finally {
      setSubmitting(false);
    }
  };

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-50 text-slate-600">
        <Loader2 className="w-6 h-6 animate-spin mr-2 text-teal-700" /> Loading restaurant booking page...
      </div>
    );
  }

  if (!info) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-50 px-4">
        <div className="max-w-md w-full bg-white rounded-3xl border border-slate-200 p-8 text-center shadow-sm">
          <UtensilsCrossed className="w-10 h-10 text-slate-400 mx-auto mb-3" />
          <h1 className="text-xl font-bold text-slate-900">Booking Unavailable</h1>
          <p className="text-sm text-slate-500 mt-2">{error}</p>
        </div>
      </div>
    );
  }

  const brandColor = info.restaurant?.brand_primary_color || "#0F766E";
  const maxParty = Math.max(info.max_party_size || 8, 2);

  return (
    <div className="min-h-screen bg-slate-50 py-10 px-4">
      <div className="max-w-lg mx-auto space-y-6">
        {/* Restaurant Header */}
        <div className="bg-white rounded-3xl border border-slate-200 p-6 shadow-xs text-center space-y-3">
          {info.restaurant.logo_url ? (
            <img
              src={info.restaurant.logo_url}
              alt={info.restaurant.name}
              className="w-16 h-16 rounded-2xl object-cover mx-auto border border-slate-200"
            />
          ) : (
            <div
              className="w-14 h-14 rounded-2xl mx-auto flex items-center justify-center text-white shadow-sm"
              style={{ backgroundColor: brandColor }}
            >
              <UtensilsCrossed className="w-7 h-7" />
            </div>
          )}
          <div>
            <h1 className="text-2xl font-extrabold text-slate-900 tracking-tight">{info.restaurant.name}</h1>
            <div className="text-sm font-semibold text-teal-700 mt-0.5">{info.branch.name}</div>
          </div>
          <div className="flex flex-wrap items-center justify-center gap-x-4 gap-y-1 text-xs text-slate-500">
            {info.branch.address && (
              <span className="inline-flex items-center gap-1">
                <MapPin className="w-3.5 h-3.5" /> {info.branch.address}
              </span>
            )}
            {info.branch.phone && (
              <span className="inline-flex items-center gap-1">
                <Phone className="w-3.5 h-3.5" /> {info.branch.phone}
              </span>
            )}
          </div>
        </div>

        {/* Confirmed Ticket */}
        {confirmation ? (
          <div className="bg-white rounded-3xl border border-emerald-200 p-7 shadow-sm space-y-5 text-center">
            <div className="w-14 h-14 rounded-full bg-emerald-100 text-emerald-700 flex items-center justify-center mx-auto">
              <CheckCircle2 className="w-8 h-8" />
            </div>
            <div>
              <h2 className="text-xl font-extrabold text-slate-900">Table Reserved!</h2>
              <p className="text-xs text-slate-500 mt-1">
                Show this reservation code at the host desk or enter it when you scan your table&apos;s QR code.
              </p>
            </div>

            <div className="p-4 rounded-2xl bg-slate-900 text-white space-y-1">
              <div className="text-[11px] uppercase tracking-widest text-slate-400">Reservation Code</div>
              <div className="text-3xl font-black font-mono tracking-wider text-emerald-400">
                {confirmation.reservation_code}
              </div>
            </div>

            <div className="text-left text-sm bg-slate-50 rounded-2xl p-4 space-y-2 border border-slate-200">
              <div className="flex justify-between">
                <span className="text-slate-500">Guest</span>
                <span className="font-bold text-slate-900">{confirmation.guest_name}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">Party Size</span>
                <span className="font-bold text-slate-900">{confirmation.party_size} guests</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">Assigned Table</span>
                <span className="font-bold text-teal-800">{confirmation.table_code}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">Date &amp; Time</span>
                <span className="font-bold text-slate-900">
                  {new Date(confirmation.start_time).toLocaleString()}
                </span>
              </div>
            </div>

            <div className="flex gap-2 no-print">
              <button
                onClick={() => window.print()}
                className="flex-1 py-3 rounded-2xl bg-slate-900 hover:bg-slate-800 text-white text-sm font-bold inline-flex items-center justify-center gap-2"
              >
                <Printer className="w-4 h-4" /> Save / Print Ticket
              </button>
              <button
                onClick={() => {
                  setConfirmation(null);
                  setGuestName("");
                  setGuestPhone("");
                  setGuestEmail("");
                  setSpecialRequests("");
                }}
                className="px-4 py-3 rounded-2xl border border-slate-300 text-slate-700 text-sm font-semibold"
              >
                New Booking
              </button>
            </div>
          </div>
        ) : (
          <form onSubmit={handleBook} className="bg-white rounded-3xl border border-slate-200 p-6 shadow-xs space-y-4">
            <div className="flex items-center gap-2 text-slate-900 font-bold">
              <CalendarClock className="w-5 h-5 text-teal-700" /> Book a Table Online
            </div>

            {error && (
              <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs font-medium">
                {error}
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Your Full Name</label>
                <input
                  required
                  minLength={2}
                  value={guestName}
                  onChange={(e) => setGuestName(e.target.value)}
                  placeholder="Enter your name"
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Phone Number</label>
                <input
                  required
                  minLength={6}
                  value={guestPhone}
                  onChange={(e) => setGuestPhone(e.target.value)}
                  placeholder="+91 98765 43210"
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  <span className="inline-flex items-center gap-1"><Users className="w-3.5 h-3.5" /> Party Size</span>
                </label>
                <input
                  required
                  type="number"
                  min={1}
                  max={maxParty}
                  value={partySize}
                  onChange={(e) => setPartySize(Number(e.target.value) || 1)}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm"
                />
                <div className="text-[11px] text-slate-400 mt-0.5">Up to {maxParty} guests per table</div>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Date &amp; Arrival Time</label>
                <input
                  required
                  type="datetime-local"
                  value={startTime}
                  onChange={(e) => setStartTime(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Email (Optional)</label>
              <input
                type="email"
                value={guestEmail}
                onChange={(e) => setGuestEmail(e.target.value)}
                placeholder="you@example.com"
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Special Requests (Optional)</label>
              <textarea
                rows={2}
                value={specialRequests}
                onChange={(e) => setSpecialRequests(e.target.value)}
                placeholder="High chair, window seat, dietary note..."
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm"
              />
            </div>

            <button
              type="submit"
              disabled={submitting || info.total_active_tables === 0}
              style={{ backgroundColor: brandColor }}
              className="w-full py-3.5 rounded-2xl text-white font-bold text-sm shadow-sm hover:opacity-95 disabled:opacity-60 transition"
            >
              {submitting ? "Checking live table availability..." : "Confirm Table Reservation"}
            </button>
          </form>
        )}
      </div>
    </div>
  );
}
