"use client";

import React from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  ChefHat,
  CreditCard,
  LayoutDashboard,
  LogOut,
  ShieldCheck,
  Sparkles,
  UtensilsCrossed,
  BellRing,
} from "lucide-react";
import { useAuth } from "@/lib/auth-context";

export function TopNav() {
  const { user, logout, hasPermission, primaryRole } = useAuth();
  const pathname = usePathname();
  const router = useRouter();

  const navLinks = [
    { href: "/dashboard", label: "Management", icon: LayoutDashboard, show: hasPermission("analytics:read") || hasPermission("menu:write") || hasPermission("restaurant:write") },
    { href: "/onboarding", label: "Setup Wizard", icon: Sparkles, show: hasPermission("restaurant:write") && user?.restaurant && !user.restaurant.onboarding_completed },
    { href: "/kds", label: "Kitchen (KDS)", icon: ChefHat, show: hasPermission("kitchen:read") },
    { href: "/waiter", label: "Waiter & Floor", icon: BellRing, show: hasPermission("waiter:read") },
    { href: "/pos", label: "POS & Billing", icon: CreditCard, show: hasPermission("billing:read") },
    { href: "/admin", label: "SaaS Admin", icon: ShieldCheck, show: hasPermission("saas:dashboard") || hasPermission("saas:support:manage") },
  ].filter((l) => l.show);

  const handleLogout = async () => {
    await logout();
    router.push("/login");
  };

  return (
    <header className="sticky top-0 z-30 bg-white border-b border-slate-200 no-print">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-4">
        <div className="flex items-center gap-6 overflow-x-auto">
          <Link href="/" className="flex items-center gap-2 shrink-0">
            <div className="w-9 h-9 rounded-xl bg-teal-700 text-white flex items-center justify-center shadow-sm">
              <UtensilsCrossed className="w-5 h-5" />
            </div>
            <div className="leading-tight">
              <span className="font-bold text-slate-900 text-base block">DineOS</span>
              {user?.restaurant?.name && (
                <span className="text-xs text-slate-500 block truncate max-w-[160px]">{user.restaurant.name}</span>
              )}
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
                  className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-sm font-medium whitespace-nowrap transition ${
                    active
                      ? "bg-teal-50 text-teal-800 border border-teal-200"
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

        <div className="flex items-center gap-3 shrink-0">
          {user && (
            <div className="hidden md:block text-right leading-tight">
              <div className="text-sm font-medium text-slate-800">{user.full_name}</div>
              <div className="text-[11px] uppercase tracking-wide text-teal-700 font-semibold">
                {primaryRole?.replaceAll("_", " ")}
              </div>
            </div>
          )}
          <button
            onClick={handleLogout}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-sm font-medium text-slate-600 hover:bg-rose-50 hover:text-rose-700 transition"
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
