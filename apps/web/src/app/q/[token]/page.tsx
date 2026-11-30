"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import { useParams } from "next/navigation";
import { apiRequest, generateIdempotencyKey } from "@dineos/api-client";
import { formatMinorCurrency } from "@dineos/ui";
import {
  AlertTriangle,
  Bell,
  CheckCircle2,
  ChefHat,
  Clock,
  Globe,
  KeyRound,
  Loader2,
  Minus,
  Plus,
  Printer,
  Receipt,
  Search,
  ShoppingBag,
  Sparkles,
  Star,
  Utensils,
} from "lucide-react";
import { API_V1, getWsBaseUrl } from "@/lib/config";
import { t, type SupportedLocale } from "@/lib/i18n";
import { useRealtimeSocket } from "@/lib/use-websocket";

interface CartLine {
  key: string;
  menu_item_id: string;
  name: string;
  base_price_minor: number;
  variant_id?: string;
  variant_name?: string;
  variant_delta_minor: number;
  addon_ids: string[];
  addon_names: string[];
  addons_total_minor: number;
  quantity: number;
  special_instructions: string;
}

const ORDER_STEPS = ["PLACED", "ACCEPTED", "PREPARING", "READY", "SERVED"] as const;

function DietaryBadge({ type }: { type: string }) {
  const isNonVeg = type === "NON_VEG";
  const isEgg = type === "EGGETARIAN";
  const border = isNonVeg ? "border-rose-600" : isEgg ? "border-amber-600" : "border-emerald-600";
  const dot = isNonVeg ? "bg-rose-600" : isEgg ? "bg-amber-600" : "bg-emerald-600";
  return (
    <span
      title={type.replaceAll("_", " ")}
      className={`w-4 h-4 rounded-[4px] border-2 ${border} inline-flex items-center justify-center shrink-0`}
    >
      <span className={`w-2 h-2 rounded-full ${dot}`} />
    </span>
  );
}

function OrderStepper({ status }: { status: string }) {
  if (status === "CANCELLED" || status === "REJECTED") {
    return (
      <div className="px-3 py-1.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs font-bold">
        Order {status}
      </div>
    );
  }
  const normalized = status === "COMPLETED" ? "SERVED" : status;
  const activeIdx = Math.max(0, ORDER_STEPS.indexOf(normalized as any));
  return (
    <div className="pt-2">
      <div className="grid grid-cols-5 gap-1">
        {ORDER_STEPS.map((st, idx) => {
          const done = idx <= activeIdx;
          return (
            <div key={st} className="space-y-1 text-center">
              <div className={`h-1.5 rounded-full ${done ? "bg-teal-600" : "bg-slate-200"}`} />
              <div className={`text-[10px] font-bold ${done ? "text-teal-800" : "text-slate-400"}`}>
                {st === "PREPARING" ? "Cooking" : st.charAt(0) + st.slice(1).toLowerCase()}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

export default function CustomerQrPage() {
  const params = useParams<{ token: string }>();
  const qrToken = params?.token || "";

  const [locale, setLocale] = useState<SupportedLocale>("en");
  const [loading, setLoading] = useState(true);
  const [qrState, setQrState] = useState<any>(null);
  const [sessionToken, setSessionToken] = useState<string | null>(null);
  const [sessionData, setSessionData] = useState<any>(null);
  const [menu, setMenu] = useState<any>(null);
  const [tab, setTab] = useState<"menu" | "cart" | "orders">("menu");

  // Search & filter
  const [search, setSearch] = useState("");
  const [dietFilter, setDietFilter] = useState<string>("ALL");
  const [selectedCatId, setSelectedCatId] = useState<string>("ALL");

  // Cart & Customization modal
  const [cart, setCart] = useState<CartLine[]>([]);
  const [customizingItem, setCustomizingItem] = useState<any>(null);
  const [selVariantId, setSelVariantId] = useState<string | undefined>(undefined);
  const [selAddonIds, setSelAddonIds] = useState<string[]>([]);
  const [itemNote, setItemNote] = useState("");
  const [orderNote, setOrderNote] = useState("");

  // Start / Join / Reservation states
  const [guestCount, setGuestCount] = useState(2);
  const [guestName, setGuestName] = useState("");
  const [joinPinInput, setJoinPinInput] = useState("");
  const [reservationCode, setReservationCode] = useState("");

  // Post-payment Receipt & Feedback (shown ONLY after waiter completes payment)
  const [receipt, setReceipt] = useState<any>(null);
  const [billRequested, setBillRequested] = useState(false);
  const [rating, setRating] = useState(5);
  const [fbComment, setFbComment] = useState("");
  const [fbDone, setFbDone] = useState(false);

  const [busy, setBusy] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const storageKey = `dineos_session_${qrToken}`;

  const showToast = (msg: string) => {
    setToast(msg);
    setTimeout(() => setToast(null), 4000);
  };

  const fetchSessionAndMenu = useCallback(
    async (tok: string) => {
      try {
        const [sess, m] = await Promise.all([
          apiRequest<any>(API_V1, "/public/sessions/current", { sessionToken: tok }),
          apiRequest<any>(API_V1, `/public/qr/${qrToken}/menu`),
        ]);
        setSessionData(sess);
        setMenu(m);

        // Fetch and display receipt ONLY after payment is completed
        if (sess?.receipt_available || sess?.bill?.status === "PAID") {
          try {
            const rcpt = await apiRequest<any>(API_V1, "/public/sessions/receipt", { sessionToken: tok });
            setReceipt(rcpt);
          } catch {
            setReceipt(null);
          }
        } else {
          setReceipt(null);
        }
      } catch (e: any) {
        if (e?.status === 401 || e?.status === 410) {
          window.localStorage.removeItem(storageKey);
          setSessionToken(null);
          setSessionData(null);
          setReceipt(null);
        }
      }
    },
    [qrToken, storageKey]
  );

  const resolveQr = useCallback(async () => {
    if (!qrToken) return;
    setLoading(true);
    setError(null);
    try {
      const savedTok = typeof window !== "undefined" ? window.localStorage.getItem(storageKey) : null;
      const res = await apiRequest<any>(API_V1, `/public/qr/${qrToken}`, {
        sessionToken: savedTok,
      });
      setQrState(res);
      if (res.restaurant?.language === "hi") setLocale("hi");
      if (res.experience === "SESSION_JOINED" && savedTok) {
        setSessionToken(savedTok);
        await fetchSessionAndMenu(savedTok);
      }
    } catch (e: any) {
      setError(e?.detail || "Unable to load table QR code.");
    } finally {
      setLoading(false);
    }
  }, [qrToken, storageKey, fetchSessionAndMenu]);

  useEffect(() => {
    resolveQr();
  }, [resolveQr]);

  // Real-time WebSocket updates + 5s polling fallback (auto-reveals receipt as soon as waiter records payment)
  const wsUrl = sessionToken ? `${getWsBaseUrl()}/ws/session/${sessionToken}` : null;
  const { connected: wsConnected } = useRealtimeSocket(wsUrl, () => {
    if (sessionToken) fetchSessionAndMenu(sessionToken);
  });

  useEffect(() => {
    if (!sessionToken || wsConnected) return;
    const id = setInterval(() => {
      fetchSessionAndMenu(sessionToken);
    }, 5000);
    return () => clearInterval(id);
  }, [sessionToken, wsConnected, fetchSessionAndMenu]);

  const handleStartSession = async () => {
    setBusy(true);
    setError(null);
    try {
      const res = await apiRequest<{ session_token: string }>(API_V1, `/public/qr/${qrToken}/start-session`, {
        method: "POST",
        body: { guest_count: guestCount, guest_name: guestName.trim() || undefined },
      });
      window.localStorage.setItem(storageKey, res.session_token);
      setSessionToken(res.session_token);
      setQrState((prev: any) => (prev ? { ...prev, experience: "SESSION_JOINED" } : prev));
      await fetchSessionAndMenu(res.session_token);
    } catch (e: any) {
      setError(e?.detail || "Could not start dining session.");
      await resolveQr();
    } finally {
      setBusy(false);
    }
  };

  const handleJoinSession = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const res = await apiRequest<{ session_token: string }>(API_V1, `/public/qr/${qrToken}/join-session`, {
        method: "POST",
        body: { join_pin: joinPinInput },
      });
      window.localStorage.setItem(storageKey, res.session_token);
      setSessionToken(res.session_token);
      setQrState((prev: any) => (prev ? { ...prev, experience: "SESSION_JOINED" } : prev));
      await fetchSessionAndMenu(res.session_token);
    } catch (e: any) {
      setError(e?.detail || "Invalid PIN.");
    } finally {
      setBusy(false);
    }
  };

  const handleVerifyReservation = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const res = await apiRequest<{ session_token: string }>(API_V1, `/public/qr/${qrToken}/verify-reservation`, {
        method: "POST",
        body: { reservation_code: reservationCode },
      });
      window.localStorage.setItem(storageKey, res.session_token);
      setSessionToken(res.session_token);
      setQrState((prev: any) => (prev ? { ...prev, experience: "SESSION_JOINED" } : prev));
      await fetchSessionAndMenu(res.session_token);
    } catch (e: any) {
      setError(e?.detail || "Reservation verification failed.");
    } finally {
      setBusy(false);
    }
  };

  const addItemToCart = (item: any, variant?: any, addons: any[] = [], note = "") => {
    const addonIds = addons.map((a) => a.id).sort();
    const key = `${item.id}|${variant?.id || ""}|${addonIds.join(",")}|${note.trim()}`;
    setCart((prev) => {
      const existing = prev.find((l) => l.key === key);
      if (existing) {
        return prev.map((l) => (l.key === key ? { ...l, quantity: l.quantity + 1 } : l));
      }
      return [
        ...prev,
        {
          key,
          menu_item_id: item.id,
          name: item.name,
          base_price_minor: item.base_price_minor,
          variant_id: variant?.id,
          variant_name: variant?.name,
          variant_delta_minor: variant?.price_delta_minor || 0,
          addon_ids: addonIds,
          addon_names: addons.map((a) => a.name),
          addons_total_minor: addons.reduce((acc, a) => acc + a.price_minor, 0),
          quantity: 1,
          special_instructions: note.trim(),
        },
      ];
    });
    showToast(`Added ${item.name} to cart`);
  };

  const updateCartQty = (key: string, delta: number) => {
    setCart((prev) =>
      prev
        .map((l) => (l.key === key ? { ...l, quantity: l.quantity + delta } : l))
        .filter((l) => l.quantity > 0)
    );
  };

  const cartCount = useMemo(() => cart.reduce((s, l) => s + l.quantity, 0), [cart]);
  const cartTotalMinor = useMemo(
    () =>
      cart.reduce(
        (s, l) => s + (l.base_price_minor + l.variant_delta_minor + l.addons_total_minor) * l.quantity,
        0
      ),
    [cart]
  );

  const handlePlaceOrder = async () => {
    if (!sessionToken || cart.length === 0) return;
    setBusy(true);
    setError(null);
    try {
      await apiRequest(API_V1, "/public/sessions/orders", {
        method: "POST",
        sessionToken,
        idempotencyKey: generateIdempotencyKey(),
        allowOfflineQueue: true,
        body: {
          items: cart.map((l) => ({
            menu_item_id: l.menu_item_id,
            quantity: l.quantity,
            variant_id: l.variant_id,
            addon_ids: l.addon_ids,
            special_instructions: l.special_instructions || undefined,
          })),
          special_instructions: orderNote.trim() || undefined,
        },
      });
      setCart([]);
      setOrderNote("");
      await fetchSessionAndMenu(sessionToken);
      setTab("orders");
      showToast("Order sent to the kitchen!");
    } catch (e: any) {
      setError(e?.detail || "Could not place order.");
    } finally {
      setBusy(false);
    }
  };

  const handleServiceRequest = async (type: string) => {
    if (!sessionToken) return;
    setBusy(true);
    setError(null);
    try {
      await apiRequest(API_V1, "/public/sessions/service-requests", {
        method: "POST",
        sessionToken,
        body: { request_type: type },
      });
      if (type === "BILL_REQUEST") {
        setBillRequested(true);
        await fetchSessionAndMenu(sessionToken);
        showToast("Waiter notified for payment. Your receipt will appear automatically once paid.");
      } else {
        showToast("Staff has been notified!");
      }
    } catch (e: any) {
      setError(e?.detail || "Could not send request.");
    } finally {
      setBusy(false);
    }
  };

  const handleFeedback = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!sessionToken) return;
    setBusy(true);
    try {
      await apiRequest(API_V1, "/public/sessions/feedback", {
        method: "POST",
        sessionToken,
        body: { rating, comment: fbComment.trim() || undefined },
      });
      setFbDone(true);
      showToast("Thank you for your feedback!");
    } catch (e: any) {
      setError(e?.detail || "Unable to submit feedback.");
    } finally {
      setBusy(false);
    }
  };

  if (loading) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center bg-[#f6f8fa] text-slate-600 gap-3">
        <Loader2 className="w-8 h-8 animate-spin text-teal-700" />
        <p className="text-sm font-medium">Loading your table...</p>
      </div>
    );
  }

  if (!qrState) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[#f6f8fa] p-6">
        <div className="max-w-sm w-full bg-white rounded-3xl border border-slate-200 p-8 text-center shadow-sm">
          <AlertTriangle className="w-10 h-10 text-amber-500 mx-auto mb-3" />
          <h1 className="text-lg font-extrabold text-slate-900">QR Code Unavailable</h1>
          <p className="text-sm text-slate-600 mt-2">{error || "Please ask restaurant staff for assistance."}</p>
        </div>
      </div>
    );
  }

  const brandColor = qrState.restaurant?.brand_primary_color || "#0F766E";
  const currency = qrState.restaurant?.currency || "INR";

  // Pre-session gate screens
  if (!sessionToken || !sessionData) {
    return (
      <div className="min-h-screen bg-[#f6f8fa] flex flex-col items-center justify-center p-4">
        <div className="max-w-md w-full bg-white rounded-3xl border border-slate-200 shadow-lg shadow-slate-900/5 overflow-hidden">
          <div className="p-7 text-white text-center" style={{ backgroundColor: brandColor }}>
            {qrState.restaurant.logo_url ? (
              <img
                src={qrState.restaurant.logo_url}
                alt={qrState.restaurant.name}
                className="w-16 h-16 rounded-2xl object-cover mx-auto mb-3 border-2 border-white/30 shadow-md"
              />
            ) : (
              <div className="w-14 h-14 rounded-2xl bg-white/20 flex items-center justify-center mx-auto mb-3">
                <Utensils className="w-7 h-7" />
              </div>
            )}
            <h1 className="text-2xl font-extrabold tracking-tight">{qrState.restaurant.name}</h1>
            <p className="text-sm text-white/90 mt-1">
              {qrState.branch.name} · {qrState.floor.name} · <strong>{qrState.table.name}</strong>
            </p>
          </div>

          <div className="p-6 space-y-5">
            {error && (
              <div role="alert" className="p-3.5 rounded-2xl bg-rose-50 border border-rose-200 text-rose-700 text-sm">
                {error}
              </div>
            )}

            {qrState.experience === "READY_TO_START" && (
              <div className="space-y-5">
                <div className="text-center">
                  <span className="inline-block px-3.5 py-1 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200 text-xs font-bold">
                    Table {qrState.table.code} Ready
                  </span>
                  <p className="text-sm text-slate-600 mt-2">
                    Welcome! Browse our digital menu and order straight from your phone.
                  </p>
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-500 uppercase tracking-wider text-center mb-2">
                    Number of Guests
                  </label>
                  <div className="flex items-center justify-center gap-5">
                    <button
                      type="button"
                      onClick={() => setGuestCount((c) => Math.max(1, c - 1))}
                      className="w-11 h-11 rounded-full border border-slate-300 hover:bg-slate-50 flex items-center justify-center"
                      aria-label="Decrease guests"
                    >
                      <Minus className="w-4 h-4" />
                    </button>
                    <span className="text-3xl font-extrabold font-mono w-12 text-center text-slate-900">{guestCount}</span>
                    <button
                      type="button"
                      onClick={() => setGuestCount((c) => Math.min(qrState.table.capacity || 20, c + 1))}
                      className="w-11 h-11 rounded-full border border-slate-300 hover:bg-slate-50 flex items-center justify-center"
                      aria-label="Increase guests"
                    >
                      <Plus className="w-4 h-4" />
                    </button>
                  </div>
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-500 uppercase tracking-wider mb-1">
                    Your Name (Optional)
                  </label>
                  <input
                    value={guestName}
                    onChange={(e) => setGuestName(e.target.value)}
                    placeholder="Enter your name"
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm"
                  />
                </div>
                <button
                  onClick={handleStartSession}
                  disabled={busy}
                  style={{ backgroundColor: brandColor }}
                  className="w-full py-3.5 rounded-2xl text-white font-bold text-base shadow-md flex items-center justify-center gap-2"
                >
                  {busy && <Loader2 className="w-5 h-5 animate-spin" />}
                  {t("start_dining", locale)}
                </button>
              </div>
            )}

            {qrState.experience === "TABLE_RESERVED" && (
              <div className="space-y-4">
                <div className="p-4 rounded-2xl bg-amber-50 border border-amber-200 text-amber-900 text-center">
                  <Clock className="w-8 h-8 mx-auto mb-2 text-amber-600" />
                  <p className="font-semibold text-sm">{qrState.message}</p>
                </div>
                <form onSubmit={handleVerifyReservation} className="space-y-3 pt-2 border-t border-slate-100">
                  <p className="text-xs text-slate-600 text-center">
                    Have a reservation for this table? Enter your reservation code to check in:
                  </p>
                  <input
                    required
                    value={reservationCode}
                    onChange={(e) => setReservationCode(e.target.value)}
                    placeholder="e.g. RSV-XXXXXX"
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm uppercase text-center font-mono"
                  />
                  <button
                    type="submit"
                    disabled={busy}
                    className="w-full py-3 rounded-xl bg-slate-900 text-white font-bold text-sm"
                  >
                    Verify Reservation &amp; Check In
                  </button>
                </form>
              </div>
            )}

            {qrState.experience === "SESSION_ACTIVE" && (
              <form onSubmit={handleJoinSession} className="space-y-4">
                <div className="p-4 rounded-2xl bg-sky-50 border border-sky-200 text-sky-900 text-center">
                  <KeyRound className="w-7 h-7 mx-auto mb-2 text-sky-600" />
                  <p className="text-sm font-medium">{qrState.message}</p>
                </div>
                <input
                  required
                  value={joinPinInput}
                  onChange={(e) => setJoinPinInput(e.target.value)}
                  placeholder="Enter 6-digit Table PIN"
                  maxLength={6}
                  className="w-full px-4 py-3 rounded-xl border border-slate-300 text-center text-lg font-mono tracking-widest"
                />
                <button
                  type="submit"
                  disabled={busy}
                  style={{ backgroundColor: brandColor }}
                  className="w-full py-3 rounded-xl text-white font-bold text-sm"
                >
                  Join Table Session
                </button>
              </form>
            )}

            {qrState.experience === "TABLE_CLEANING" && (
              <div className="p-5 rounded-2xl bg-slate-100 text-slate-700 text-center text-sm">
                <Sparkles className="w-8 h-8 mx-auto mb-2 text-slate-500" />
                {qrState.message}
              </div>
            )}
          </div>
        </div>
      </div>
    );
  }

  // Active Dining Mobile-First Interface (No customer payment section; receipt displays ONLY after waiter completes payment)
  const isPaid = Boolean(sessionData.receipt_available || sessionData.bill?.status === "PAID");
  const allCategories = menu?.categories || [];
  const filteredCategories = allCategories
    .filter((cat: any) => selectedCatId === "ALL" || cat.id === selectedCatId)
    .map((cat: any) => ({
      ...cat,
      items: (cat.items || []).filter((it: any) => {
        const matchDiet = dietFilter === "ALL" || it.dietary_type === dietFilter;
        const matchQ =
          !search.trim() ||
          it.name.toLowerCase().includes(search.toLowerCase()) ||
          (it.description || "").toLowerCase().includes(search.toLowerCase());
        return matchDiet && matchQ;
      }),
    }));

  return (
    <div className="min-h-screen bg-[#faf9f6] sm:py-4">
    <div className="min-h-screen sm:min-h-[calc(100vh-2rem)] bg-white sm:rounded-3xl sm:border sm:border-stone-200 pb-36 max-w-xl mx-auto shadow-xl shadow-stone-900/5 relative overflow-x-clip">
      {/* Sticky Brand Header */}
      <header
        className="sticky top-0 z-20 text-white px-4 py-3.5 shadow-md no-print"
        style={{ background: `linear-gradient(135deg, ${brandColor}, #083b36)` }}
      >
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5 min-w-0">
            {qrState.restaurant.logo_url ? (
              <img
                src={qrState.restaurant.logo_url}
                alt={qrState.restaurant.name}
                className="w-10 h-10 rounded-xl object-cover border border-white/30 shrink-0 shadow-xs"
              />
            ) : (
              <div className="w-10 h-10 rounded-xl bg-white/15 backdrop-blur flex items-center justify-center shrink-0">
                <Utensils className="w-5 h-5 text-white" />
              </div>
            )}
            <div className="min-w-0">
              <h1 className="font-extrabold text-[15px] leading-tight truncate">{qrState.restaurant.name}</h1>
              <div className="flex items-center gap-1.5 text-[11px] text-white/90 mt-0.5">
                <span className="truncate font-medium">
                  {qrState.table.name} ({qrState.table.code})
                </span>
                {sessionData.join_pin && (
                  <button
                    type="button"
                    onClick={() => {
                      navigator.clipboard?.writeText(sessionData.join_pin).catch(() => {});
                      showToast(`Table PIN ${sessionData.join_pin} copied — share with friends at your table!`);
                    }}
                    className="px-1.5 py-0.5 rounded-md bg-white/15 hover:bg-white/25 font-mono font-bold text-[10px] shrink-0"
                    title="Tap to copy table PIN"
                  >
                    PIN {sessionData.join_pin}
                  </button>
                )}
              </div>
            </div>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => setLocale((l) => (l === "en" ? "hi" : "en"))}
              className="px-2.5 py-1.5 rounded-full bg-white/15 hover:bg-white/25 text-[11px] font-bold inline-flex items-center gap-1"
              title="Switch Language"
            >
              <Globe className="w-3.5 h-3.5" /> {locale === "en" ? "हिं" : "EN"}
            </button>
            <button
              onClick={() => handleServiceRequest("CALL_WAITER")}
              disabled={busy}
              className="px-3 py-1.5 rounded-full bg-amber-400 hover:bg-amber-300 text-slate-950 text-xs font-extrabold inline-flex items-center gap-1 shadow-xs"
            >
              <Bell className="w-3.5 h-3.5" /> {t("request_waiter", locale)}
            </button>
          </div>
        </div>
      </header>

      {toast && (
        <div className="fixed top-16 left-1/2 -translate-x-1/2 z-40 px-4 py-2 rounded-full bg-slate-900 text-white text-xs font-bold shadow-lg text-center no-print">
          {toast}
        </div>
      )}
      {error && (
        <div className="m-3 p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs no-print">
          {error}
        </div>
      )}

      {/* TAB 1: MENU */}
      {tab === "menu" && (
        <div className="p-4 space-y-4">
          <div className="flex items-center gap-2 bg-slate-100 rounded-2xl px-3.5 py-2.5">
            <Search className="w-4 h-4 text-slate-400" />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search dishes, ingredients..."
              className="flex-1 bg-transparent text-sm outline-none"
            />
          </div>

          {/* Dietary Filters */}
          {qrState.restaurant.veg_filter_enabled && (
            <div className="flex gap-2 overflow-x-auto pb-0.5">
              {[
                { id: "ALL", label: "All" },
                { id: "VEG", label: "Veg" },
                { id: "NON_VEG", label: "Non-Veg" },
                { id: "EGGETARIAN", label: "Egg" },
                { id: "VEGAN", label: "Vegan" },
              ].map((f) => (
                <button
                  key={f.id}
                  onClick={() => setDietFilter(f.id)}
                  className={`px-3.5 py-1.5 rounded-full text-xs font-bold whitespace-nowrap border ${
                    dietFilter === f.id
                      ? "bg-slate-900 text-white border-slate-900"
                      : "bg-white text-slate-700 border-slate-200 hover:bg-slate-50"
                  }`}
                >
                  {f.label}
                </button>
              ))}
            </div>
          )}

          {/* Category Jump Chips */}
          {allCategories.length > 1 && (
            <div className="flex gap-2 overflow-x-auto pb-1 border-b border-slate-100">
              <button
                onClick={() => setSelectedCatId("ALL")}
                className={`px-3 py-1.5 rounded-xl text-xs font-semibold whitespace-nowrap ${
                  selectedCatId === "ALL" ? "bg-teal-50 text-teal-800 border border-teal-200" : "text-slate-600 hover:bg-slate-50"
                }`}
              >
                All Menu
              </button>
              {allCategories.map((c: any) => (
                <button
                  key={c.id}
                  onClick={() => setSelectedCatId(c.id)}
                  className={`px-3 py-1.5 rounded-xl text-xs font-semibold whitespace-nowrap ${
                    selectedCatId === c.id ? "bg-teal-50 text-teal-800 border border-teal-200" : "text-slate-600 hover:bg-slate-50"
                  }`}
                >
                  {c.name}
                </button>
              ))}
            </div>
          )}

          {filteredCategories.every((c: any) => c.items.length === 0) ? (
            <div className="text-center py-14 text-slate-500 text-sm">
              {allCategories.length === 0
                ? "Menu items are being prepared by the restaurant."
                : "No matching menu items found."}
            </div>
          ) : (
            filteredCategories.map(
              (cat: any) =>
                cat.items.length > 0 && (
                  <section key={cat.id} className="space-y-3">
                    <div className="flex items-center justify-between pt-2">
                      <h2 className="font-extrabold text-slate-900 text-base">{cat.name}</h2>
                      <span className="text-xs text-slate-400 font-medium">{cat.items.length} items</span>
                    </div>
                    <div className="space-y-3">
                      {cat.items.map((item: any) => {
                        const isCustomizable = (item.variants?.length || 0) > 0 || (item.addons?.length || 0) > 0;
                        const simpleKey = `${item.id}|||`;
                        const simpleCartLine = !isCustomizable ? cart.find((c) => c.key === simpleKey) : null;
                        const itemCartQty = cart
                          .filter((c) => c.menu_item_id === item.id)
                          .reduce((s, c) => s + c.quantity, 0);

                        return (
                          <div
                            key={item.id}
                            className={`p-4 rounded-2xl border flex items-start justify-between gap-3.5 transition ${
                              item.is_available
                                ? "bg-white border-stone-200/90 shadow-xs hover:border-teal-600/30"
                                : "bg-stone-50 border-stone-200 opacity-60"
                            }`}
                          >
                            <div className="flex-1 min-w-0">
                              <div className="flex items-center gap-2">
                                <DietaryBadge type={item.dietary_type} />
                                <h3 className="font-extrabold text-slate-900 text-[15px] leading-snug">{item.name}</h3>
                              </div>
                              {item.description && (
                                <p className="text-xs text-slate-500 mt-1 line-clamp-2 leading-relaxed">
                                  {item.description}
                                </p>
                              )}
                              <div className="mt-2.5 flex flex-wrap items-center gap-2 text-xs">
                                <span className="font-black font-mono text-slate-900 text-[15px]">
                                  {formatMinorCurrency(item.base_price_minor, currency)}
                                </span>
                                <span className="px-2 py-0.5 rounded-full bg-stone-100 text-slate-500 text-[11px] font-medium">
                                  ~{item.prep_time_minutes}m
                                </span>
                                {isCustomizable && (
                                  <span className="text-[11px] text-teal-700 font-bold">Customizable</span>
                                )}
                                {!item.is_available && (
                                  <span className="px-2 py-0.5 rounded-full bg-rose-100 text-rose-700 text-[11px] font-bold">
                                    Sold Out
                                  </span>
                                )}
                              </div>
                            </div>

                            <div className="flex flex-col items-center gap-2 shrink-0 w-24">
                              {item.image_url ? (
                                <img
                                  src={item.image_url}
                                  alt={item.name}
                                  className="w-24 h-20 rounded-2xl object-cover border border-stone-200 shadow-xs"
                                />
                              ) : (
                                <div className="w-24 h-16 rounded-2xl bg-gradient-to-br from-stone-100 to-amber-50/70 border border-stone-200/80 flex items-center justify-center text-stone-400 font-extrabold text-lg">
                                  {item.name.slice(0, 2).toUpperCase()}
                                </div>
                              )}

                              {simpleCartLine ? (
                                <div
                                  style={{ backgroundColor: brandColor }}
                                  className="w-full rounded-xl text-white flex items-center justify-between px-1.5 py-1 shadow-sm"
                                >
                                  <button
                                    type="button"
                                    onClick={() => updateCartQty(simpleCartLine.key, -1)}
                                    className="w-7 h-7 rounded-lg hover:bg-white/20 flex items-center justify-center"
                                    aria-label="Remove one"
                                  >
                                    <Minus className="w-3.5 h-3.5" />
                                  </button>
                                  <span className="font-mono font-extrabold text-xs">{simpleCartLine.quantity}</span>
                                  <button
                                    type="button"
                                    onClick={() => updateCartQty(simpleCartLine.key, 1)}
                                    className="w-7 h-7 rounded-lg hover:bg-white/20 flex items-center justify-center"
                                    aria-label="Add one more"
                                  >
                                    <Plus className="w-3.5 h-3.5" />
                                  </button>
                                </div>
                              ) : (
                                <button
                                  disabled={!item.is_available}
                                  onClick={() => {
                                    if (isCustomizable) {
                                      setCustomizingItem(item);
                                      setSelVariantId(
                                        item.variants?.find((v: any) => v.is_default)?.id || item.variants?.[0]?.id
                                      );
                                      setSelAddonIds([]);
                                      setItemNote("");
                                    } else {
                                      addItemToCart(item);
                                    }
                                  }}
                                  style={{ backgroundColor: item.is_available ? brandColor : undefined }}
                                  className="w-full py-2 rounded-xl text-white disabled:bg-stone-300 text-xs font-extrabold min-h-[36px] shadow-sm"
                                >
                                  {itemCartQty > 0 ? `+ Add (${itemCartQty})` : "+ ADD"}
                                </button>
                              )}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </section>
                )
            )
          )}
        </div>
      )}

      {/* TAB 2: CART */}
      {tab === "cart" && (
        <div className="p-4 space-y-4">
          <h2 className="font-extrabold text-lg text-slate-900">{t("cart", locale)}</h2>
          {cart.length === 0 ? (
            <div className="py-14 text-center space-y-3">
              <ShoppingBag className="w-10 h-10 text-slate-300 mx-auto" />
              <p className="text-slate-500 text-sm">Your cart is empty. Browse the menu to add dishes!</p>
              <button
                onClick={() => setTab("menu")}
                style={{ backgroundColor: brandColor }}
                className="px-5 py-2.5 rounded-xl text-white text-xs font-bold"
              >
                Browse Menu
              </button>
            </div>
          ) : (
            <>
              <div className="space-y-3">
                {cart.map((line) => {
                  const unit = line.base_price_minor + line.variant_delta_minor + line.addons_total_minor;
                  return (
                    <div key={line.key} className="p-4 rounded-2xl border border-slate-200 flex items-center justify-between gap-3">
                      <div className="min-w-0">
                        <div className="font-bold text-sm text-slate-900">{line.name}</div>
                        {line.variant_name && <div className="text-xs text-slate-500">Variant: {line.variant_name}</div>}
                        {line.addon_names.length > 0 && (
                          <div className="text-xs text-slate-500">Add-ons: {line.addon_names.join(", ")}</div>
                        )}
                        {line.special_instructions && (
                          <div className="text-xs italic text-amber-700">&ldquo;{line.special_instructions}&rdquo;</div>
                        )}
                        <div className="text-sm font-extrabold font-mono text-slate-900 mt-1">
                          {formatMinorCurrency(unit * line.quantity, currency)}
                        </div>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <button
                          onClick={() => updateCartQty(line.key, -1)}
                          className="w-9 h-9 rounded-full border border-slate-300 flex items-center justify-center"
                          aria-label="Decrease quantity"
                        >
                          <Minus className="w-3.5 h-3.5" />
                        </button>
                        <span className="font-bold font-mono w-6 text-center text-sm">{line.quantity}</span>
                        <button
                          onClick={() => updateCartQty(line.key, 1)}
                          className="w-9 h-9 rounded-full border border-slate-300 flex items-center justify-center"
                          aria-label="Increase quantity"
                        >
                          <Plus className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-600 uppercase mb-1">
                  Kitchen Instructions (Optional)
                </label>
                <input
                  value={orderNote}
                  onChange={(e) => setOrderNote(e.target.value)}
                  placeholder="Less spicy, serve together, allergies..."
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm"
                />
              </div>

              <div className="p-4 rounded-2xl bg-slate-50 border border-slate-200 flex items-center justify-between">
                <span className="text-sm font-semibold text-slate-600">Estimated Subtotal</span>
                <span className="text-lg font-extrabold font-mono text-slate-900">
                  {formatMinorCurrency(cartTotalMinor, currency)}
                </span>
              </div>

              <button
                onClick={handlePlaceOrder}
                disabled={busy}
                style={{ backgroundColor: brandColor }}
                className="w-full py-3.5 rounded-2xl text-white font-bold text-base shadow-md flex items-center justify-center gap-2"
              >
                {busy && <Loader2 className="w-4 h-4 animate-spin" />} {t("place_order", locale)}
              </button>
            </>
          )}
        </div>
      )}

      {/* TAB 3: LIVE ORDERS & POST-PAYMENT RECEIPT */}
      {tab === "orders" && (
        <div className="p-4 space-y-4">
          <div className="flex items-center justify-between no-print">
            <h2 className="font-extrabold text-lg text-slate-900">
              {isPaid ? "Orders & Paid Receipt" : t("my_orders", locale)}
            </h2>
            <div className="flex gap-2">
              <button
                onClick={() => handleServiceRequest("WATER")}
                className="px-3 py-1.5 rounded-xl border border-slate-200 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                Water
              </button>
              <button
                onClick={() => handleServiceRequest("CUTLERY")}
                className="px-3 py-1.5 rounded-xl border border-slate-200 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                Cutlery
              </button>
            </div>
          </div>

          {!sessionData.orders?.length ? (
            <div className="py-14 text-center text-slate-500 text-sm">
              You haven&apos;t placed any orders yet.
            </div>
          ) : (
            <div className="space-y-3">
              {sessionData.orders.map((ord: any) => (
                <div key={ord.id} className="p-4 rounded-2xl border border-slate-200 bg-white space-y-2.5 shadow-sm no-print">
                  <div className="flex items-center justify-between">
                    <span className="font-extrabold font-mono text-sm text-slate-900">Order {ord.order_number}</span>
                    <span className="px-2.5 py-1 rounded-full text-[11px] font-bold bg-teal-50 text-teal-800 border border-teal-200">
                      {ord.status}
                    </span>
                  </div>
                  <div className="space-y-1 text-xs text-slate-600">
                    {ord.items.map((it: any) => (
                      <div key={it.id} className="flex justify-between">
                        <span>
                          {it.quantity}× {it.item_name} {it.variant_name ? `(${it.variant_name})` : ""}
                        </span>
                        <span className="font-semibold font-mono text-slate-800">
                          {formatMinorCurrency(it.line_total_minor, currency)}
                        </span>
                      </div>
                    ))}
                  </div>
                  <OrderStepper status={ord.status} />
                </div>
              ))}

              {/* Before payment: simple button to notify waiter; NO payment section here */}
              {!isPaid && (
                <div className="space-y-2 pt-1 no-print">
                  {billRequested || sessionData.status === "BILL_REQUESTED" || sessionData.status === "PAYMENT_PENDING" ? (
                    <div className="p-4 rounded-2xl bg-amber-50 border border-amber-200 text-amber-900 text-xs text-center leading-relaxed">
                      Your waiter has been notified for payment (Online / Cash / UPI / Card). Your digital receipt will appear here automatically once payment is completed.
                    </div>
                  ) : (
                    <button
                      onClick={() => handleServiceRequest("BILL_REQUEST")}
                      disabled={busy}
                      className="w-full py-3.5 rounded-2xl bg-slate-900 hover:bg-slate-800 text-white font-bold text-sm flex items-center justify-center gap-2 shadow-sm"
                    >
                      <Receipt className="w-4 h-4" /> {t("request_bill", locale)}
                    </button>
                  )}
                </div>
              )}

              {/* ONLY DISPLAY RECEIPT AFTER PAYMENT IS COMPLETED BY WAITER */}
              {isPaid && sessionData.bill && (
                <div className="p-5 rounded-3xl border-2 border-emerald-200 bg-white space-y-4 shadow-md">
                  <div className="p-3.5 rounded-2xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs font-bold flex items-center justify-between">
                    <span className="inline-flex items-center gap-1.5">
                      <CheckCircle2 className="w-4 h-4" /> Payment Completed
                    </span>
                    <span className="font-mono">{sessionData.bill.invoice_number}</span>
                  </div>

                  <div className="space-y-1.5 text-sm">
                    <div className="flex justify-between text-slate-600">
                      <span>Subtotal</span>
                      <span className="font-mono">{formatMinorCurrency(sessionData.bill.subtotal_minor, currency)}</span>
                    </div>
                    {sessionData.bill.discount_minor > 0 && (
                      <div className="flex justify-between text-emerald-700">
                        <span>Discount</span>
                        <span className="font-mono">-{formatMinorCurrency(sessionData.bill.discount_minor, currency)}</span>
                      </div>
                    )}
                    {sessionData.bill.service_charge_minor > 0 && (
                      <div className="flex justify-between text-slate-600">
                        <span>Service Charge</span>
                        <span className="font-mono">{formatMinorCurrency(sessionData.bill.service_charge_minor, currency)}</span>
                      </div>
                    )}
                    <div className="flex justify-between text-slate-600">
                      <span>GST ({sessionData.bill.tax_breakdown?.tax_rate_percent || "Tax"})</span>
                      <span className="font-mono">{formatMinorCurrency(sessionData.bill.tax_minor, currency)}</span>
                    </div>
                    <div className="flex justify-between font-extrabold text-base text-slate-900 pt-2.5 border-t border-slate-100">
                      <span>Total Paid</span>
                      <span className="font-mono">{formatMinorCurrency(sessionData.bill.paid_minor, currency)}</span>
                    </div>
                  </div>

                  {receipt?.hardware_printer_payload?.text_preview && (
                    <pre className="p-3.5 rounded-2xl bg-slate-950 text-emerald-300 text-[11px] font-mono overflow-x-auto">
                      {receipt.hardware_printer_payload.text_preview}
                    </pre>
                  )}

                  <button
                    type="button"
                    onClick={() => window.print()}
                    className="w-full py-2.5 rounded-xl border border-slate-300 hover:bg-slate-50 text-slate-800 text-xs font-bold inline-flex items-center justify-center gap-1.5 no-print"
                  >
                    <Printer className="w-4 h-4" /> Print / Save Digital Receipt
                  </button>

                  {qrState.restaurant.feedback_enabled && !fbDone && (
                    <form onSubmit={handleFeedback} className="pt-4 border-t border-slate-100 space-y-3 no-print">
                      <div className="text-sm font-bold text-slate-800">How was your dining experience?</div>
                      <div className="flex gap-2">
                        {[1, 2, 3, 4, 5].map((n) => (
                          <button
                            type="button"
                            key={n}
                            onClick={() => setRating(n)}
                            className={`p-2 rounded-xl border ${rating >= n ? "bg-amber-50 border-amber-300 text-amber-500" : "border-slate-200 text-slate-300"}`}
                          >
                            <Star className="w-5 h-5 fill-current" />
                          </button>
                        ))}
                      </div>
                      <textarea
                        value={fbComment}
                        onChange={(e) => setFbComment(e.target.value)}
                        placeholder="Share a quick note (optional)..."
                        rows={2}
                        className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm"
                      />
                      <button
                        type="submit"
                        disabled={busy}
                        className="w-full py-2.5 rounded-xl bg-slate-900 text-white text-sm font-bold"
                      >
                        Submit Feedback
                      </button>
                    </form>
                  )}
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* Floating Cart Pill on Menu Tab */}
      {tab === "menu" && cartCount > 0 && (
        <div className="fixed bottom-16 left-1/2 -translate-x-1/2 w-full max-w-xl px-4 pb-2 z-30 no-print">
          <button
            onClick={() => setTab("cart")}
            style={{ backgroundColor: brandColor }}
            className="w-full py-3 px-4 rounded-2xl text-white font-bold text-sm shadow-lg flex items-center justify-between"
          >
            <span>
              {cartCount} item{cartCount > 1 ? "s" : ""} · {formatMinorCurrency(cartTotalMinor, currency)}
            </span>
            <span>View Cart →</span>
          </button>
        </div>
      )}

      {/* Customization Modal */}
      {customizingItem && (
        <div className="fixed inset-0 z-50 bg-black/55 flex items-end sm:items-center justify-center p-0 sm:p-4 no-print">
          <div className="bg-white w-full max-w-md rounded-t-3xl sm:rounded-3xl p-5 space-y-4 max-h-[85vh] overflow-y-auto shadow-2xl">
            <div className="flex items-center justify-between">
              <h3 className="font-extrabold text-lg text-slate-900">{customizingItem.name}</h3>
              <button onClick={() => setCustomizingItem(null)} className="text-sm text-slate-500 font-semibold">
                Close
              </button>
            </div>
            {customizingItem.variants?.length > 0 && (
              <div className="space-y-2">
                <div className="text-xs font-bold uppercase text-slate-500">Choose Variant</div>
                {customizingItem.variants.map((v: any) => (
                  <label key={v.id} className="flex items-center justify-between p-3 rounded-xl border border-slate-200 text-sm cursor-pointer">
                    <span className="flex items-center gap-2 font-medium">
                      <input
                        type="radio"
                        name="variant"
                        checked={selVariantId === v.id}
                        onChange={() => setSelVariantId(v.id)}
                      />
                      {v.name}
                    </span>
                    <span className="font-mono font-semibold">
                      {v.price_delta_minor >= 0 ? "+" : ""}
                      {formatMinorCurrency(v.price_delta_minor, currency)}
                    </span>
                  </label>
                ))}
              </div>
            )}
            {customizingItem.addons?.length > 0 && (
              <div className="space-y-2">
                <div className="text-xs font-bold uppercase text-slate-500">Optional Add-ons</div>
                {customizingItem.addons.map((a: any) => (
                  <label key={a.id} className="flex items-center justify-between p-3 rounded-xl border border-slate-200 text-sm cursor-pointer">
                    <span className="flex items-center gap-2 font-medium">
                      <input
                        type="checkbox"
                        checked={selAddonIds.includes(a.id)}
                        onChange={(e) =>
                          setSelAddonIds((prev) =>
                            e.target.checked ? [...prev, a.id] : prev.filter((id) => id !== a.id)
                          )
                        }
                      />
                      {a.name}
                    </span>
                    <span className="font-mono font-semibold">+{formatMinorCurrency(a.price_minor, currency)}</span>
                  </label>
                ))}
              </div>
            )}
            <input
              value={itemNote}
              onChange={(e) => setItemNote(e.target.value)}
              placeholder="Special note for this dish..."
              className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm"
            />
            <button
              onClick={() => {
                const variant = customizingItem.variants?.find((v: any) => v.id === selVariantId);
                const addons = (customizingItem.addons || []).filter((a: any) => selAddonIds.includes(a.id));
                addItemToCart(customizingItem, variant, addons, itemNote);
                setCustomizingItem(null);
              }}
              style={{ backgroundColor: brandColor }}
              className="w-full py-3.5 rounded-2xl text-white font-extrabold text-sm shadow-md"
            >
              Add to Cart ·{" "}
              {formatMinorCurrency(
                (customizingItem.base_price_minor || 0) +
                  (customizingItem.variants?.find((v: any) => v.id === selVariantId)?.price_delta_minor || 0) +
                  (customizingItem.addons || [])
                    .filter((a: any) => selAddonIds.includes(a.id))
                    .reduce((s: number, a: any) => s + (a.price_minor || 0), 0),
                currency
              )}
            </button>
          </div>
        </div>
      )}

      {/* Bottom Mobile Navigation (3 clean tabs: Menu, Cart, Orders/Receipt) */}
      <nav
        aria-label="Customer Dining Navigation"
        className="fixed bottom-0 left-1/2 -translate-x-1/2 w-full max-w-xl bg-white/95 backdrop-blur-md border-t border-stone-200 grid grid-cols-3 z-30 no-print shadow-[0_-4px_20px_rgba(15,23,42,0.05)]"
      >
        {[
          { id: "menu", label: t("browse_menu", locale), icon: Utensils },
          { id: "cart", label: `${t("cart", locale)}${cartCount ? ` (${cartCount})` : ""}`, icon: ShoppingBag },
          {
            id: "orders",
            label: isPaid ? t("receipt", locale) : `${t("my_orders", locale)} (${sessionData.orders?.length || 0})`,
            icon: isPaid ? Receipt : ChefHat,
          },
        ].map((nav) => {
          const Icon = nav.icon;
          const active = tab === nav.id;
          return (
            <button
              key={nav.id}
              onClick={() => setTab(nav.id as any)}
              className={`py-3 flex flex-col items-center justify-center gap-1 text-xs font-extrabold min-h-[60px] ${
                active ? "text-teal-700" : "text-slate-400 hover:text-slate-700"
              }`}
            >
              <Icon className="w-5 h-5" />
              <span>{nav.label}</span>
            </button>
          );
        })}
      </nav>
    </div>
    </div>
  );
}
