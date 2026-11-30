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
  ShieldCheck,
  Sparkles,
  UtensilsCrossed,
} from "lucide-react";
import { API_V1 } from "@/lib/config";
import { useAuth } from "@/lib/auth-context";

export function TopNav() {
  const { user, accessToken, logout, hasPermission, primaryRole } = useAuth();
  const pathname = usePathname();
  const router = useRouter();
  const [notifOpen, setNotifOpen] = useState(false);
  const [notifications, setNotifications] = useState<any[]>([]);

  const loadNotifications = useCallback(async () => {
    if (!accessToken || !hasPermission("notifications:read")) return;
    try {
      const data = await apiRequest<any[]>(API_V1, "/notifications", { token: accessToken });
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

  const unreadCount = notifications.filter((n) => !n.read_at).length;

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

  return (
    <header className="sticky top-0 z-30 bg-white/95 backdrop-blur-md border-b border-slate-200/80 shadow-[0_1px_2px_rgba(15,23,42,0.04)] no-print">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-4">
        <div className="flex items-center gap-5 overflow-x-auto">
          <Link href="/" className="flex items-center gap-2.5 shrink-0">
            {user?.restaurant?.logo_url ? (
              <img
                src={user.restaurant.logo_url}
                alt={user.restaurant.name}
                className="w-9 h-9 rounded-xl object-cover border border-slate-200"
              />
            ) : (
              <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-teal-600 to-emerald-800 text-white flex items-center justify-center shadow-sm">
                <UtensilsCrossed className="w-4 h-4" />
              </div>
            )}
            <div className="leading-tight">
              <span className="font-extrabold text-slate-900 text-base tracking-tight block">
                {user?.restaurant?.name || "DineOS"}
              </span>
              <span className="text-[11px] text-slate-500 font-medium block">
                {user?.restaurant ? "Powered by DineOS" : "Restaurant SaaS"}
              </span>
            </div>
          </Link>

          <nav aria-label="Primary Navigation" className="flex items-center gap-1">
            {navLinks.map((item) => {
              const Icon = item.icon;
              const active = pathname === item.href;
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-sm font-semibold whitespace-nowrap ${
                    active
                      ? "bg-teal-700 text-white shadow-sm"
                      : "text-slate-600 hover:bg-slate-100 hover:text-slate-900"
                  }`}
                >
                  <Icon className="w-4 h-4" />
                  {item.label}
                </Link>
              );
            })}
          </nav>
        </div>

        <div className="flex items-center gap-2.5 shrink-0">
          {hasPermission("notifications:read") && (
            <div className="relative">
              <button
                type="button"
                onClick={() => {
                  setNotifOpen((o) => !o);
                  if (!notifOpen) loadNotifications();
                }}
                className="relative p-2 rounded-xl border border-slate-200 hover:bg-slate-100 text-slate-600"
                aria-label="Notifications"
              >
                <Bell className="w-4 h-4" />
                {unreadCount > 0 && (
                  <span className="absolute -top-1 -right-1 min-w-[18px] h-[18px] px-1 rounded-full bg-rose-600 text-white text-[10px] font-bold flex items-center justify-center">
                    {unreadCount > 9 ? "9+" : unreadCount}
                  </span>
                )}
              </button>

              {notifOpen && (
                <div className="absolute right-0 mt-2 w-80 bg-white rounded-2xl border border-slate-200 shadow-xl z-50 overflow-hidden">
                  <div className="px-4 py-3 border-b border-slate-100 flex items-center justify-between">
                    <span className="font-bold text-sm text-slate-900">Notifications</span>
                    <span className="text-xs text-slate-500">{unreadCount} unread</span>
                  </div>
                  <div className="max-h-80 overflow-y-auto divide-y divide-slate-100">
                    {notifications.length === 0 ? (
                      <p className="p-6 text-center text-xs text-slate-500">No notifications yet.</p>
                    ) : (
                      notifications.slice(0, 15).map((n) => (
                        <div key={n.id} className={`p-3.5 text-xs ${n.read_at ? "bg-white" : "bg-teal-50/40"}`}>
                          <div className="flex items-start justify-between gap-2">
                            <span className="font-semibold text-slate-900">{n.title}</span>
                            {!n.read_at && (
                              <button
                                onClick={async () => {
                                  await apiRequest(API_V1, `/notifications/${n.id}/read`, {
                                    method: "POST",
                                    token: accessToken,
                                  });
                                  loadNotifications();
                                }}
                                className="text-teal-700 hover:text-teal-900 shrink-0"
                                title="Mark read"
                              >
                                <Check className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </div>
                          <p className="text-slate-600 mt-0.5">{n.body}</p>
                        </div>
                      ))
                    )}
                  </div>
                </div>
              )}
            </div>
          )}

          {user && (
            <div className="hidden md:block text-right leading-tight pl-1">
              <div className="text-sm font-semibold text-slate-900">{user.full_name}</div>
              <div className="text-[10px] uppercase tracking-wider text-teal-700 font-bold">
                {primaryRole?.replaceAll("_", " ")}
              </div>
            </div>
          )}
          <button
            onClick={handleLogout}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-sm font-semibold text-slate-600 hover:bg-rose-50 hover:text-rose-700 border border-transparent hover:border-rose-200"
            aria-label="Sign out"
          >
            <LogOut className="w-4 h-4" />
            <span className="hidden sm:inline">Sign Out</span>
          </button>
        </div>
      </div>
    </header>
  );
}
