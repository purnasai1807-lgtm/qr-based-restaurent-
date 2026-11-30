"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { apiRequest } from "@dineos/api-client";
import {
  Bell,
  BellRing,
  Check,
  ChefHat,
  CreditCard,
  LayoutDashboard,
  LogOut,
  Menu,
  ShieldCheck,
  Sparkles,
  UtensilsCrossed,
  X,
} from "lucide-react";
import { API_V1 } from "@/lib/config";
import { useAuth } from "@/lib/auth-context";

export function TopNav() {
  const { user, accessToken, logout, hasPermission, primaryRole } = useAuth();
  const pathname = usePathname();
  const router = useRouter();
  const [notifOpen, setNotifOpen] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [notifications, setNotifications] = useState<any[]>([]);

  const loadNotifications = useCallback(async () => {
    if (!accessToken || !hasPermission("notifications:read")) return;
    try {
      const data = await apiRequest<any[]>(API_V1, "/notifications", { token: accessToken, timeoutMs: 8000 });
      setNotifications(data);
    } catch {
      // ignore transient errors
    }
  }, [accessToken, hasPermission]);

  useEffect(() => {
    loadNotifications();
    const id = setInterval(loadNotifications, 30000);
    return () => clearInterval(id);
  }, [loadNotifications]);

  const unreadList = notifications.filter((n) => !n.read_at);
  const unreadCount = unreadList.length;

  const markAllRead = async () => {
    if (!accessToken || unreadList.length === 0) return;
    await Promise.all(
      unreadList.slice(0, 15).map((n) =>
        apiRequest(API_V1, `/notifications/${n.id}/read`, { method: "POST", token: accessToken }).catch(() => null)
      )
    );
    loadNotifications();
  };

  const navLinks = [
    {
      href: "/dashboard",
      label: "Management",
      icon: LayoutDashboard,
      show: hasPermission("analytics:read") || hasPermission("menu:write") || hasPermission("restaurant:write"),
    },
    {
      href: "/onboarding",
      label: "Setup Wizard",
      icon: Sparkles,
      show: hasPermission("restaurant:write") && user?.restaurant && !user.restaurant.onboarding_completed,
    },
    { href: "/kds", label: "Kitchen (KDS)", icon: ChefHat, show: hasPermission("kitchen:read") },
    { href: "/waiter", label: "Waiter & Floor", icon: BellRing, show: hasPermission("waiter:read") },
    { href: "/pos", label: "POS & Billing", icon: CreditCard, show: hasPermission("billing:read") },
    {
      href: "/admin",
      label: "SaaS Admin",
      icon: ShieldCheck,
      show: hasPermission("saas:dashboard") || hasPermission("saas:support:manage"),
    },
  ].filter((l) => l.show);

  const handleLogout = async () => {
    await logout();
    router.push("/login");
  };

  const isDarkRoute = pathname === "/kds";

  return (
    <header
      className={`sticky top-0 z-30 backdrop-blur-md border-b no-print ${
        isDarkRoute
          ? "bg-slate-950/90 border-slate-800/80 text-white"
          : "bg-white/90 border-stone-200/80 text-slate-900 shadow-[0_1px_3px_rgba(15,23,42,0.03)]"
      }`}
    >
      <div className="max-w-7xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-3">
        <div className="flex items-center gap-4 min-w-0">
          <Link href="/" className="flex items-center gap-2.5 shrink-0 group">
            {user?.restaurant?.logo_url ? (
              <img
                src={user.restaurant.logo_url}
                alt={user.restaurant.name}
                className="w-9 h-9 rounded-xl object-cover border border-stone-200 shadow-xs"
              />
            ) : (
              <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-teal-600 via-teal-700 to-emerald-900 text-white flex items-center justify-center shadow-sm group-hover:scale-105 transition">
                <UtensilsCrossed className="w-4 h-4" />
              </div>
            )}
            <div className="leading-tight min-w-0">
              <span className={`font-extrabold text-[15px] tracking-tight block truncate max-w-[160px] ${isDarkRoute ? "text-white" : "text-slate-900"}`}>
                {user?.restaurant?.name || "DineOS"}
              </span>
              <span className={`text-[10px] font-semibold uppercase tracking-wider block ${isDarkRoute ? "text-teal-400" : "text-teal-700"}`}>
                {user?.restaurant ? "Powered by DineOS" : "Hospitality OS"}
              </span>
            </div>
          </Link>

          {/* Desktop Navigation Pills */}
          <nav aria-label="Primary Navigation" className="hidden lg:flex items-center gap-1 ml-2">
            {navLinks.map((item) => {
              const Icon = item.icon;
              const active = pathname === item.href;
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-[13px] font-semibold whitespace-nowrap ${
                    active
                      ? isDarkRoute
                        ? "bg-amber-500 text-slate-950 shadow-sm"
                        : "bg-teal-700 text-white shadow-sm shadow-teal-900/15"
                      : isDarkRoute
                      ? "text-slate-300 hover:bg-slate-800 hover:text-white"
                      : "text-slate-600 hover:bg-stone-100 hover:text-slate-900"
                  }`}
                >
                  <Icon className="w-4 h-4" />
                  {item.label}
                </Link>
              );
            })}
          </nav>
        </div>

        {/* Right Controls */}
        <div className="flex items-center gap-2 shrink-0">
          {hasPermission("notifications:read") && (
            <div className="relative">
              <button
                type="button"
                onClick={() => {
                  setNotifOpen((o) => !o);
                  if (!notifOpen) loadNotifications();
                }}
                className={`relative p-2 rounded-xl border ${
                  isDarkRoute
                    ? "border-slate-700 bg-slate-900 text-slate-300 hover:bg-slate-800"
                    : "border-stone-200 bg-white text-slate-600 hover:bg-stone-100"
                }`}
                aria-label="Notifications"
              >
                <Bell className="w-4 h-4" />
                {unreadCount > 0 && (
                  <span className="absolute -top-1 -right-1 min-w-[18px] h-[18px] px-1 rounded-full bg-rose-600 text-white text-[10px] font-bold flex items-center justify-center ring-2 ring-white">
                    {unreadCount > 9 ? "9+" : unreadCount}
                  </span>
                )}
              </button>

              {notifOpen && (
                <>
                  <div className="fixed inset-0 z-40" onClick={() => setNotifOpen(false)} />
                  <div className="absolute right-0 mt-2 w-80 sm:w-96 bg-white text-slate-900 rounded-2xl border border-stone-200 shadow-2xl z-50 overflow-hidden animate-fade-up">
                    <div className="px-4 py-3 border-b border-stone-100 flex items-center justify-between bg-stone-50/70">
                      <div>
                        <span className="font-bold text-sm text-slate-900">Activity Alerts</span>
                        <span className="ml-2 text-xs text-slate-500">{unreadCount} unread</span>
                      </div>
                      {unreadCount > 0 && (
                        <button
                          onClick={markAllRead}
                          className="text-[11px] font-bold text-teal-700 hover:underline"
                        >
                          Mark all read
                        </button>
                      )}
                    </div>
                    <div className="max-h-80 overflow-y-auto divide-y divide-stone-100">
                      {notifications.length === 0 ? (
                        <p className="p-8 text-center text-xs text-slate-500">All clear — no notifications yet.</p>
                      ) : (
                        notifications.slice(0, 15).map((n) => (
                          <div key={n.id} className={`p-3.5 text-xs ${n.read_at ? "bg-white" : "bg-teal-50/40"}`}>
                            <div className="flex items-start justify-between gap-2">
                              <span className="font-bold text-slate-900">{n.title}</span>
                              {!n.read_at && (
                                <button
                                  onClick={async () => {
                                    await apiRequest(API_V1, `/notifications/${n.id}/read`, {
                                      method: "POST",
                                      token: accessToken,
                                    });
                                    loadNotifications();
                                  }}
                                  className="text-teal-700 hover:text-teal-900 shrink-0 p-1 rounded hover:bg-teal-100"
                                  title="Mark read"
                                >
                                  <Check className="w-3.5 h-3.5" />
                                </button>
                              )}
                            </div>
                            <p className="text-slate-600 mt-0.5 leading-relaxed">{n.body}</p>
                            {n.created_at && (
                              <div className="text-[10px] text-slate-400 mt-1">
                                {new Date(n.created_at).toLocaleString()}
                              </div>
                            )}
                          </div>
                        ))
                      )}
                    </div>
                  </div>
                </>
              )}
            </div>
          )}

          {user && (
            <div className="hidden md:flex items-center gap-2.5 pl-1">
              <div className="w-8 h-8 rounded-full bg-gradient-to-br from-teal-600 to-emerald-800 text-white text-xs font-extrabold flex items-center justify-center">
                {(user.full_name || "U").slice(0, 2).toUpperCase()}
              </div>
              <div className="text-left leading-tight">
                <div className={`text-xs font-bold ${isDarkRoute ? "text-white" : "text-slate-900"}`}>
                  {user.full_name}
                </div>
                <div className={`text-[10px] uppercase tracking-wider font-bold ${isDarkRoute ? "text-amber-400" : "text-teal-700"}`}>
                  {primaryRole?.replaceAll("_", " ")}
                </div>
              </div>
            </div>
          )}

          <button
            onClick={handleLogout}
            className={`hidden sm:inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold border ${
              isDarkRoute
                ? "border-slate-700 text-slate-300 hover:bg-rose-500/20 hover:text-rose-300 hover:border-rose-500/40"
                : "border-stone-200 text-slate-600 hover:bg-rose-50 hover:text-rose-700 hover:border-rose-200"
            }`}
            aria-label="Sign out"
          >
            <LogOut className="w-3.5 h-3.5" />
            Sign Out
          </button>

          {/* Mobile Menu Toggle */}
          <button
            type="button"
            onClick={() => setMobileMenuOpen((v) => !v)}
            className={`lg:hidden p-2 rounded-xl border ${
              isDarkRoute ? "border-slate-700 text-slate-200" : "border-stone-200 text-slate-700"
            }`}
            aria-label="Toggle navigation menu"
          >
            {mobileMenuOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
          </button>
        </div>
      </div>

      {/* Mobile Navigation Drawer */}
      {mobileMenuOpen && (
        <div
          className={`lg:hidden border-t px-4 py-3 space-y-1.5 animate-fade-up ${
            isDarkRoute ? "bg-slate-950 border-slate-800" : "bg-white border-stone-200"
          }`}
        >
          {navLinks.map((item) => {
            const Icon = item.icon;
            const active = pathname === item.href;
            return (
              <Link
                key={item.href}
                href={item.href}
                onClick={() => setMobileMenuOpen(false)}
                className={`flex items-center gap-2.5 px-3.5 py-2.5 rounded-xl text-sm font-semibold ${
                  active
                    ? "bg-teal-700 text-white"
                    : isDarkRoute
                    ? "text-slate-300 hover:bg-slate-800"
                    : "text-slate-700 hover:bg-stone-100"
                }`}
              >
                <Icon className="w-4 h-4" />
                {item.label}
              </Link>
            );
          })}
          <button
            onClick={handleLogout}
            className="w-full flex items-center gap-2.5 px-3.5 py-2.5 rounded-xl text-sm font-semibold text-rose-600 hover:bg-rose-50"
          >
            <LogOut className="w-4 h-4" /> Sign Out
          </button>
        </div>
      )}
    </header>
  );
}
