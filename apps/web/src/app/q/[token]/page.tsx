"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import { useParams } from "next/navigation";
import { apiRequest, generateIdempotencyKey } from "@dineos/api-client";
import { formatMinorCurrency } from "@dineos/ui";
import {
  Bell,
  CheckCircle2,
  ChefHat,
  Clock,
  CreditCard,
  KeyRound,
  Loader2,
  Minus,
  Plus,
  Receipt,
  Search,
  ShoppingBag,
  Sparkles,
  Star,
  Utensils,
  AlertTriangle,
} from "lucide-react";
import { API_V1, WS_BASE_URL } from "@/lib/config";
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

export default function CustomerQrPage() {
  const params = useParams<{ token: string }>();
  const qrToken = params?.token || "";

  const [loading, setLoading] = useState(true);
  const [qrState, setQrState] = useState<any>(null);
  const [sessionToken, setSessionToken] = useState<string | null>(null);
  const [sessionData, setSessionData] = useState<any>(null);
  const [menu, setMenu] = useState<any>(null);
  const [tab, setTab] = useState<"menu" | "cart" | "orders" | "bill">("menu");

  // Search & filter
  const [search, setSearch] = useState("");
  const [dietFilter, setDietFilter] = useState<string>("ALL");
  const [selectedCatId, setSelectedCatId] = useState<string | null>(null);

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

  // Feedback & Payment
  const [rating, setRating] = useState(5);
  const [fbComment, setFbComment] = useState("");
  const [fbDone, setFbDone] = useState(false);
  const [receipt, setReceipt] = useState<any>(null);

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
        if (m.categories?.length && !selectedCatId) {
          setSelectedCatId(m.categories[0].id);
        }
      } catch (e: any) {
        if (e?.status === 401 || e?.status === 410) {
          window.localStorage.removeItem(storageKey);
          setSessionToken(null);
          setSessionData(null);
        }
      }
    },
    [qrToken, storageKey, selectedCatId]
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

  // Real-time WebSocket updates for active dining session
  const wsUrl = sessionToken ? `${WS_BASE_URL}/ws/session/${sessionToken}` : null;
  const { connected: wsConnected } = useRealtimeSocket(wsUrl, () => {
    if (sessionToken) fetchSessionAndMenu(sessionToken);
  });

  const handleStartSession = async () => {
    setBusy(true);
    setError(null);
    try {
      const res = await apiRequest<{ session_token: string }>(API_V1, `/public/qr/${qrToken}/start-session`, {
        method: "POST",
        body: { guest_count: guestCount, guest_name: guestName || undefined },
      });
      window.localStorage.setItem(storageKey, res.session_token);
      setSessionToken(res.session_token);
      await fetchSessionAndMenu(res.session_token);
      await resolveQr();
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
      await fetchSessionAndMenu(res.session_token);
      await resolveQr();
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
      await fetchSessionAndMenu(res.session_token);
      await resolveQr();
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
          special_instructions: orderNote || undefined,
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
    try {
      await apiRequest(API_V1, "/public/sessions/service-requests", {
        method: "POST",
        sessionToken,
        body: { request_type: type },
      });
      if (type === "BILL_REQUEST") {
        await apiRequest(API_V1, "/public/sessions/request-bill", {
          method: "POST",
          sessionToken,
        });
        await fetchSessionAndMenu(sessionToken);
        setTab("bill");
        showToast("Your bill is ready!");
      } else {
        showToast("Staff has been notified!");
      }
    } catch (e: any) {
      setError(e?.detail || "Could not send request.");
    } finally {
      setBusy(false);
    }
  };

  const handleLoadReceipt = async () => {
    if (!sessionToken) return;
    try {
      const r = await apiRequest<any>(API_V1, "/public/sessions/receipt", { sessionToken });
      setReceipt(r);
    } catch {
      // ignore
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
        body: { rating, comment: fbComment || undefined },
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
      <div className="min-h-screen flex flex-col items-center justify-center bg-slate-50 text-slate-600 gap-3">
        <Loader2 className="w-8 h-8 animate-spin text-teal-700" />
        <p className="text-sm font-medium">Loading your table...</p>
      </div>
    );
  }

  if (!qrState) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-50 p-6">
        <div className="max-w-sm w-full bg-white rounded-2xl border border-slate-200 p-6 text-center shadow-sm">
          <AlertTriangle className="w-10 h-10 text-amber-500 mx-auto mb-3" />
          <h1 className="text-lg font-bold text-slate-900">QR Code Unavailable</h1>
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
      <div className="min-h-screen bg-slate-50 flex flex-col items-center justify-center p-4">
        <div className="max-w-md w-full bg-white rounded-3xl border border-slate-200 shadow-sm overflow-hidden">
          <div className="p-6 text-white text-center" style={{ backgroundColor: brandColor }}>
            <div className="w-12 h-12 rounded-2xl bg-white/20 flex items-center justify-center mx-auto mb-3">
              <Utensils className="w-6 h-6" />
            </div>
            <h1 className="text-2xl font-bold">{qrState.restaurant.name}</h1>
            <p className="text-sm text-white/90 mt-1">
              {qrState.branch.name} · {qrState.floor.name} · <strong>{qrState.table.name}</strong>
            </p>
          </div>

          <div className="p-6 space-y-5">
            {error && (
              <div role="alert" className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-sm">
                {error}
              </div>
            )}

            {qrState.experience === "READY_TO_START" && (
              <div className="space-y-4">
                <div className="text-center">
                  <span className="inline-block px-3 py-1 rounded-full bg-emerald-50 text-emerald-700 text-xs font-semibold">
                    Table Ready
                  </span>
                  <p className="text-sm text-slate-600 mt-2">
                    Welcome! Browse our digital menu and order directly from your phone.
                  </p>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-600 uppercase mb-1.5">
                    How many guests?
                  </label>
                  <div className="flex items-center justify-center gap-4">
                    <button
                      type="button"
                      onClick={() => setGuestCount((c) => Math.max(1, c - 1))}
                      className="w-11 h-11 rounded-full border border-slate-300 flex items-center justify-center"
                      aria-label="Decrease guests"
                    >
                      <Minus className="w-4 h-4" />
                    </button>
                    <span className="text-2xl font-bold w-10 text-center">{guestCount}</span>
                    <button
                      type="button"
                      onClick={() => setGuestCount((c) => Math.min(qrState.table.capacity || 20, c + 1))}
                      className="w-11 h-11 rounded-full border border-slate-300 flex items-center justify-center"
                      aria-label="Increase guests"
                    >
                      <Plus className="w-4 h-4" />
                    </button>
                  </div>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-600 uppercase mb-1">
                    Your Name (Optional)
                  </label>
                  <input
                    value={guestName}
                    onChange={(e) => setGuestName(e.target.value)}
                    placeholder="Guest"
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm"
                  />
                </div>
                <button
                  onClick={handleStartSession}
                  disabled={busy}
                  style={{ backgroundColor: brandColor }}
                  className="w-full py-3.5 rounded-xl text-white font-bold text-base shadow-sm flex items-center justify-center gap-2"
                >
                  {busy && <Loader2 className="w-5 h-5 animate-spin" />}
                  Start Dining &amp; View Menu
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
                    placeholder="e.g. RSV-ABC123"
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm uppercase text-center font-mono"
                  />
                  <button
                    type="submit"
                    disabled={busy}
                    className="w-full py-3 rounded-xl bg-slate-900 text-white font-semibold text-sm"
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
                  className="w-full py-3 rounded-xl text-white font-semibold text-sm"
                >
                  Join Table Session
                </button>
              </form>
            )}

            {qrState.experience === "TABLE_CLEANING" && (
              <div className="p-4 rounded-2xl bg-slate-100 text-slate-700 text-center text-sm">
                <Sparkles className="w-8 h-8 mx-auto mb-2 text-slate-500" />
                {qrState.message}
              </div>
            )}
          </div>
        </div>
      </div>
    );
  }

  // Active Dining Mobile-First Interface
  const filteredCategories = (menu?.categories || []).map((cat: any) => ({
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
    <div className="min-h-screen bg-slate-50 pb-24 max-w-xl mx-auto shadow-sm bg-white relative">
      {/* Sticky Brand Header */}
      <header className="sticky top-0 z-20 text-white px-4 py-3.5 shadow-sm" style={{ backgroundColor: brandColor }}>
        <div className="flex items-center justify-between gap-2">
          <div>
            <h1 className="font-bold text-base leading-tight">{qrState.restaurant.name}</h1>
            <p className="text-xs text-white/85">
              {qrState.table.name} ({qrState.table.code}) · Table PIN: <strong className="font-mono">{sessionData.join_pin}</strong>
            </p>
          </div>
          <div className="flex items-center gap-1.5">
            <span
              className={`w-2 h-2 rounded-full ${wsConnected ? "bg-emerald-300" : "bg-amber-300"}`}
              title={wsConnected ? "Live updates connected" : "Reconnecting"}
            />
            <button
              onClick={() => handleServiceRequest("CALL_WAITER")}
              disabled={busy}
              className="px-3 py-1.5 rounded-full bg-white/20 hover:bg-white/30 text-xs font-semibold inline-flex items-center gap-1"
            >
              <Bell className="w-3.5 h-3.5" /> Waiter
            </button>
          </div>
        </div>
      </header>

      {toast && (
        <div className="fixed top-16 left-1/2 -translate-x-1/2 z-40 px-4 py-2 rounded-full bg-slate-900 text-white text-xs font-semibold shadow-lg">
          {toast}
        </div>
      )}
      {error && (
        <div className="m-3 p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs">
          {error}
        </div>
      )}

      {/* TAB 1: MENU */}
      {tab === "menu" && (
        <div className="p-4 space-y-4">
          <div className="flex items-center gap-2 bg-slate-100 rounded-xl px-3 py-2.5">
            <Search className="w-4 h-4 text-slate-400" />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search dishes..."
              className="flex-1 bg-transparent text-sm outline-none"
            />
          </div>

          {qrState.restaurant.veg_filter_enabled && (
            <div className="flex gap-2 overflow-x-auto pb-1">
              {[
                { id: "ALL", label: "All" },
                { id: "VEG", label: "🟢 Veg" },
                { id: "NON_VEG", label: "🔴 Non-Veg" },
                { id: "VEGAN", label: "🌱 Vegan" },
              ].map((f) => (
                <button
                  key={f.id}
                  onClick={() => setDietFilter(f.id)}
                  className={`px-3 py-1.5 rounded-full text-xs font-semibold whitespace-nowrap border transition ${
                    dietFilter === f.id
                      ? "bg-slate-900 text-white border-slate-900"
                      : "bg-white text-slate-700 border-slate-200"
                  }`}
                >
                  {f.label}
                </button>
              ))}
            </div>
          )}

          {filteredCategories.every((c: any) => c.items.length === 0) ? (
            <div className="text-center py-12 text-slate-500 text-sm">
              No matching menu items found.
            </div>
          ) : (
            filteredCategories.map(
              (cat: any) =>
                cat.items.length > 0 && (
                  <section key={cat.id} className="space-y-3">
                    <h2 className="font-bold text-slate-900 text-base pt-2 border-t border-slate-100 first:border-t-0">
                      {cat.name}
                    </h2>
                    <div className="space-y-3">
                      {cat.items.map((item: any) => (
                        <div
                          key={item.id}
                          className={`p-3.5 rounded-2xl border flex items-start justify-between gap-3 ${
                            item.is_available ? "bg-white border-slate-200" : "bg-slate-50 border-slate-200 opacity-60"
                          }`}
                        >
                          <div className="flex-1 min-w-0">
                            <div className="flex items-center gap-1.5">
                              <span
                                className={`w-2.5 h-2.5 rounded-full ${
                                  item.dietary_type === "NON_VEG" ? "bg-rose-600" : "bg-emerald-600"
                                }`}
                              />
                              <h3 className="font-semibold text-slate-900 text-sm">{item.name}</h3>
                            </div>
                            {item.description && (
                              <p className="text-xs text-slate-500 mt-1 line-clamp-2">{item.description}</p>
                            )}
                            <div className="mt-2 flex items-center gap-3 text-xs">
                              <span className="font-bold text-slate-900 text-sm">
                                {formatMinorCurrency(item.base_price_minor, currency)}
                              </span>
                              <span className="text-slate-400">~{item.prep_time_minutes} min</span>
                              {!item.is_available && (
                                <span className="text-rose-600 font-semibold">Out of stock</span>
                              )}
                            </div>
                          </div>
                          <button
                            disabled={!item.is_available}
                            onClick={() => {
                              if (item.variants?.length > 0 || item.addons?.length > 0) {
                                setCustomizingItem(item);
                                setSelVariantId(item.variants?.find((v: any) => v.is_default)?.id || item.variants?.[0]?.id);
                                setSelAddonIds([]);
                                setItemNote("");
                              } else {
                                addItemToCart(item);
                              }
                            }}
                            style={{ backgroundColor: item.is_available ? brandColor : undefined }}
                            className="px-4 py-2 rounded-xl text-white disabled:bg-slate-300 text-xs font-bold shrink-0 min-h-[40px]"
                          >
                            + Add
                          </button>
                        </div>
                      ))}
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
          <h2 className="font-bold text-lg text-slate-900">Your Cart</h2>
          {cart.length === 0 ? (
            <div className="py-12 text-center text-slate-500 text-sm">
              Your cart is empty. Browse the menu to add dishes!
            </div>
          ) : (
            <>
              <div className="space-y-3">
                {cart.map((line) => {
                  const unit = line.base_price_minor + line.variant_delta_minor + line.addons_total_minor;
                  return (
                    <div key={line.key} className="p-3.5 rounded-2xl border border-slate-200 flex items-center justify-between gap-3">
                      <div className="min-w-0">
                        <div className="font-semibold text-sm text-slate-900">{line.name}</div>
                        {line.variant_name && <div className="text-xs text-slate-500">Variant: {line.variant_name}</div>}
                        {line.addon_names.length > 0 && (
                          <div className="text-xs text-slate-500">Add-ons: {line.addon_names.join(", ")}</div>
                        )}
                        {line.special_instructions && (
                          <div className="text-xs italic text-amber-700">&ldquo;{line.special_instructions}&rdquo;</div>
                        )}
                        <div className="text-sm font-bold text-slate-900 mt-1">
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
                        <span className="font-bold w-6 text-center text-sm">{line.quantity}</span>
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
                <label className="block text-xs font-semibold text-slate-600 mb-1">Kitchen Instructions (Optional)</label>
                <input
                  value={orderNote}
                  onChange={(e) => setOrderNote(e.target.value)}
                  placeholder="Less spicy, serve together..."
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm"
                />
              </div>

              <div className="p-4 rounded-2xl bg-slate-50 border border-slate-200 flex items-center justify-between">
                <span className="text-sm font-medium text-slate-600">Estimated Subtotal</span>
                <span className="text-lg font-extrabold text-slate-900">{formatMinorCurrency(cartTotalMinor, currency)}</span>
              </div>

              <button
                onClick={handlePlaceOrder}
                disabled={busy}
                style={{ backgroundColor: brandColor }}
                className="w-full py-3.5 rounded-xl text-white font-bold text-base shadow-sm flex items-center justify-center gap-2"
              >
                {busy && <Loader2 className="w-4 h-4 animate-spin" />} Confirm &amp; Place Order
              </button>
            </>
          )}
        </div>
      )}

      {/* TAB 3: LIVE ORDERS */}
      {tab === "orders" && (
        <div className="p-4 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="font-bold text-lg text-slate-900">Your Orders</h2>
            <div className="flex gap-2">
              <button
                onClick={() => handleServiceRequest("WATER")}
                className="px-3 py-1.5 rounded-lg border border-slate-200 text-xs font-semibold text-slate-700"
              >
                💧 Water
              </button>
              <button
                onClick={() => handleServiceRequest("CUTLERY")}
                className="px-3 py-1.5 rounded-lg border border-slate-200 text-xs font-semibold text-slate-700"
              >
                🍴 Cutlery
              </button>
            </div>
          </div>

          {!sessionData.orders?.length ? (
            <div className="py-12 text-center text-slate-500 text-sm">
              You haven&apos;t placed any orders yet.
            </div>
          ) : (
            <div className="space-y-3">
              {sessionData.orders.map((ord: any) => (
                <div key={ord.id} className="p-4 rounded-2xl border border-slate-200 bg-white space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="font-bold text-sm text-slate-900">Order {ord.order_number}</span>
                    <span className="px-2.5 py-1 rounded-full text-xs font-bold bg-teal-50 text-teal-800 border border-teal-200">
                      {ord.status}
                    </span>
                  </div>
                  <div className="space-y-1 text-xs text-slate-600">
                    {ord.items.map((it: any) => (
                      <div key={it.id} className="flex justify-between">
                        <span>
                          {it.quantity}× {it.item_name} {it.variant_name ? `(${it.variant_name})` : ""}
                        </span>
                        <span className="font-medium text-slate-800">
                          {formatMinorCurrency(it.line_total_minor, currency)}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              ))}
              <button
                onClick={() => handleServiceRequest("BILL_REQUEST")}
                disabled={busy}
                className="w-full py-3 rounded-xl bg-slate-900 text-white font-semibold text-sm flex items-center justify-center gap-2"
              >
                <Receipt className="w-4 h-4" /> Request &amp; View Bill
              </button>
            </div>
          )}
        </div>
      )}

      {/* TAB 4: BILL & RECEIPT */}
      {tab === "bill" && (
        <div className="p-4 space-y-4">
          <h2 className="font-bold text-lg text-slate-900">Bill &amp; Payment</h2>
          {!sessionData.bill ? (
            <div className="p-6 rounded-2xl border border-slate-200 text-center space-y-3">
              <p className="text-sm text-slate-600">Ready to wrap up? Generate your table bill anytime.</p>
              <button
                onClick={() => handleServiceRequest("BILL_REQUEST")}
                disabled={busy || !sessionData.orders?.length}
                style={{ backgroundColor: brandColor }}
                className="px-5 py-2.5 rounded-xl text-white font-semibold text-sm disabled:opacity-50"
              >
                Generate Bill Now
              </button>
            </div>
          ) : (
            <div className="p-5 rounded-2xl border border-slate-200 bg-white space-y-3">
              <div className="flex items-center justify-between border-b border-slate-100 pb-3">
                <div>
                  <div className="text-xs text-slate-500">Invoice</div>
                  <div className="font-bold text-sm">{sessionData.bill.invoice_number}</div>
                </div>
                <span
                  className={`px-3 py-1 rounded-full text-xs font-bold ${
                    sessionData.bill.status === "PAID"
                      ? "bg-emerald-100 text-emerald-800"
                      : "bg-amber-100 text-amber-800"
                  }`}
                >
                  {sessionData.bill.status}
                </span>
              </div>
              <div className="space-y-1.5 text-sm">
                <div className="flex justify-between text-slate-600">
                  <span>Subtotal</span>
                  <span>{formatMinorCurrency(sessionData.bill.subtotal_minor, currency)}</span>
                </div>
                {sessionData.bill.discount_minor > 0 && (
                  <div className="flex justify-between text-emerald-700">
                    <span>Discount</span>
                    <span>-{formatMinorCurrency(sessionData.bill.discount_minor, currency)}</span>
                  </div>
                )}
                {sessionData.bill.service_charge_minor > 0 && (
                  <div className="flex justify-between text-slate-600">
                    <span>Service Charge</span>
                    <span>{formatMinorCurrency(sessionData.bill.service_charge_minor, currency)}</span>
                  </div>
                )}
                <div className="flex justify-between text-slate-600">
                  <span>GST ({sessionData.bill.tax_breakdown?.tax_rate_percent || "Tax"})</span>
                  <span>{formatMinorCurrency(sessionData.bill.tax_minor, currency)}</span>
                </div>
                <div className="flex justify-between font-extrabold text-base text-slate-900 pt-2 border-t border-slate-100">
                  <span>Grand Total</span>
                  <span>{formatMinorCurrency(sessionData.bill.total_minor, currency)}</span>
                </div>
                <div className="flex justify-between text-xs text-slate-500">
                  <span>Paid / Balance</span>
                  <span>
                    {formatMinorCurrency(sessionData.bill.paid_minor, currency)} /{" "}
                    <strong>{formatMinorCurrency(sessionData.bill.balance_minor, currency)}</strong>
                  </span>
                </div>
              </div>

              {sessionData.bill.status !== "PAID" ? (
                <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-900">
                  To settle this bill via Cash, Card, or Razorpay Test UPI, ask your cashier/waiter or pay at the counter POS.
                </div>
              ) : (
                <div className="space-y-3">
                  <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs font-semibold flex items-center gap-2">
                    <CheckCircle2 className="w-4 h-4" /> Payment confirmed! Thank you for dining with us.
                  </div>
                  <button
                    onClick={handleLoadReceipt}
                    className="w-full py-2.5 rounded-xl border border-slate-300 text-sm font-semibold"
                  >
                    View Digital Receipt
                  </button>
                </div>
              )}

              {receipt && (
                <pre className="p-3 rounded-xl bg-slate-900 text-emerald-300 text-[11px] font-mono overflow-x-auto">
                  {receipt.hardware_printer_payload?.text_preview}
                </pre>
              )}

              {qrState.restaurant.feedback_enabled && !fbDone && (
                <form onSubmit={handleFeedback} className="pt-4 border-t border-slate-100 space-y-3">
                  <div className="text-sm font-semibold text-slate-800">How was your experience?</div>
                  <div className="flex gap-2">
                    {[1, 2, 3, 4, 5].map((n) => (
                      <button
                        type="button"
                        key={n}
                        onClick={() => setRating(n)}
                        className={`p-2 rounded-lg border ${rating >= n ? "bg-amber-50 border-amber-300 text-amber-500" : "border-slate-200 text-slate-300"}`}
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
                    className="w-full py-2.5 rounded-xl bg-slate-900 text-white text-sm font-semibold"
                  >
                    Submit Feedback
                  </button>
                </form>
              )}
            </div>
          )}
        </div>
      )}

      {/* Customization Modal */}
      {customizingItem && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-end sm:items-center justify-center p-0 sm:p-4">
          <div className="bg-white w-full max-w-md rounded-t-3xl sm:rounded-3xl p-5 space-y-4 max-h-[85vh] overflow-y-auto">
            <div className="flex items-center justify-between">
              <h3 className="font-bold text-lg text-slate-900">{customizingItem.name}</h3>
              <button onClick={() => setCustomizingItem(null)} className="text-sm text-slate-500">
                Close
              </button>
            </div>
            {customizingItem.variants?.length > 0 && (
              <div className="space-y-2">
                <div className="text-xs font-semibold uppercase text-slate-500">Choose Variant</div>
                {customizingItem.variants.map((v: any) => (
                  <label key={v.id} className="flex items-center justify-between p-2.5 rounded-xl border border-slate-200 text-sm">
                    <span className="flex items-center gap-2">
                      <input
                        type="radio"
                        name="variant"
                        checked={selVariantId === v.id}
                        onChange={() => setSelVariantId(v.id)}
                      />
                      {v.name}
                    </span>
                    <span className="font-medium">
                      {v.price_delta_minor >= 0 ? "+" : ""}
                      {formatMinorCurrency(v.price_delta_minor, currency)}
                    </span>
                  </label>
                ))}
              </div>
            )}
            {customizingItem.addons?.length > 0 && (
              <div className="space-y-2">
                <div className="text-xs font-semibold uppercase text-slate-500">Optional Add-ons</div>
                {customizingItem.addons.map((a: any) => (
                  <label key={a.id} className="flex items-center justify-between p-2.5 rounded-xl border border-slate-200 text-sm">
                    <span className="flex items-center gap-2">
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
                    <span className="font-medium">+{formatMinorCurrency(a.price_minor, currency)}</span>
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
              className="w-full py-3 rounded-xl text-white font-bold text-sm"
            >
              Add to Cart
            </button>
          </div>
        </div>
      )}

      {/* Bottom Mobile Navigation */}
      <nav
        aria-label="Customer Dining Navigation"
        className="fixed bottom-0 left-1/2 -translate-x-1/2 w-full max-w-xl bg-white border-t border-slate-200 grid grid-cols-4 z-30"
      >
        {[
          { id: "menu", label: "Menu", icon: Utensils },
          { id: "cart", label: `Cart${cartCount ? ` (${cartCount})` : ""}`, icon: ShoppingBag },
          { id: "orders", label: `Orders (${sessionData.orders?.length || 0})`, icon: ChefHat },
          { id: "bill", label: "Bill", icon: CreditCard },
        ].map((nav) => {
          const Icon = nav.icon;
          const active = tab === nav.id;
          return (
            <button
              key={nav.id}
              onClick={() => setTab(nav.id as any)}
              className={`py-3 flex flex-col items-center justify-center gap-1 text-xs font-semibold min-h-[56px] ${
                active ? "text-teal-700" : "text-slate-500"
              }`}
            >
              <Icon className="w-5 h-5" />
              <span>{nav.label}</span>
            </button>
          );
        })}
      </nav>
    </div>
  );
}
