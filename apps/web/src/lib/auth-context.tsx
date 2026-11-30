"use client";

import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";
import { apiRequest } from "@dineos/api-client";
import type { AuthUser } from "@dineos/shared-types";
import { API_V1 } from "./config";

interface RestaurantBrief {
  id: string;
  name: string;
  logo_url?: string | null;
  currency: string;
  onboarding_completed: boolean;
  onboarding_step: number;
}

export interface SessionUser extends AuthUser {
  restaurant?: RestaurantBrief | null;
}

interface AuthContextValue {
  user: SessionUser | null;
  accessToken: string | null;
  loading: boolean;
  setAuthSession: (accessToken: string, refreshToken: string, user: SessionUser) => void;
  refreshProfile: () => Promise<void>;
  logout: () => Promise<void>;
  hasPermission: (perm: string) => boolean;
  primaryRole: string | null;
}

const AuthContext = createContext<AuthContextValue | null>(null);

const TOKEN_KEY = "dineos_access_token";
const REFRESH_KEY = "dineos_refresh_token";
const USER_KEY = "dineos_user";

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<SessionUser | null>(null);
  const [accessToken, setAccessToken] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const refreshingRef = useRef<Promise<boolean> | null>(null);

  const setAuthSession = useCallback((token: string, refresh: string, nextUser: SessionUser) => {
    setAccessToken(token);
    setUser(nextUser);
    if (typeof window !== "undefined") {
      window.localStorage.setItem(TOKEN_KEY, token);
      window.localStorage.setItem(REFRESH_KEY, refresh);
      window.localStorage.setItem(USER_KEY, JSON.stringify(nextUser));
    }
  }, []);

  const clearSession = useCallback(() => {
    setAccessToken(null);
    setUser(null);
    if (typeof window !== "undefined") {
      window.localStorage.removeItem(TOKEN_KEY);
      window.localStorage.removeItem(REFRESH_KEY);
      window.localStorage.removeItem(USER_KEY);
    }
  }, []);

  const attemptSilentRefresh = useCallback(async (): Promise<boolean> => {
    if (typeof window === "undefined") return false;
    if (refreshingRef.current) return refreshingRef.current;

    const task = (async () => {
      const rt = window.localStorage.getItem(REFRESH_KEY);
      if (!rt) return false;
      try {
        const res = await apiRequest<{
          access_token: string;
          refresh_token: string;
          user: SessionUser;
        }>(API_V1, "/auth/refresh", {
          method: "POST",
          body: { refresh_token: rt },
          timeoutMs: 10000,
        });
        setAuthSession(res.access_token, res.refresh_token, res.user);
        return true;
      } catch {
        return false;
      } finally {
        refreshingRef.current = null;
      }
    })();

    refreshingRef.current = task;
    return task;
  }, [setAuthSession]);

  const refreshProfile = useCallback(async () => {
    if (typeof window === "undefined") return;
    const token = window.localStorage.getItem(TOKEN_KEY);
    const cachedUserRaw = window.localStorage.getItem(USER_KEY);
    if (!token) {
      setLoading(false);
      return;
    }
    setAccessToken(token);
    if (cachedUserRaw) {
      try {
        setUser(JSON.parse(cachedUserRaw) as SessionUser);
        setLoading(false);
      } catch {
        // Ignore corrupt cache and wait for /auth/me
      }
    }
    try {
      const me = await apiRequest<SessionUser>(API_V1, "/auth/me", { token, timeoutMs: 10000 });
      setUser(me);
      window.localStorage.setItem(USER_KEY, JSON.stringify(me));
    } catch (e: any) {
      if (e?.status === 401) {
        const refreshed = await attemptSilentRefresh();
        if (!refreshed) {
          clearSession();
        }
      } else if (!cachedUserRaw) {
        clearSession();
      }
    } finally {
      setLoading(false);
    }
  }, [attemptSilentRefresh, clearSession]);

  useEffect(() => {
    refreshProfile();
  }, [refreshProfile]);

  // Proactive silent refresh every 90 minutes so shift tablets (KDS/Waiter/POS) stay logged in smoothly
  useEffect(() => {
    if (!accessToken) return;
    const id = setInterval(() => {
      attemptSilentRefresh();
    }, 90 * 60 * 1000);
    return () => clearInterval(id);
  }, [accessToken, attemptSilentRefresh]);

  // Global 401 recovery: attempt silent refresh; if invalid/stale token, clear & route cleanly to /login
  useEffect(() => {
    if (typeof window === "undefined") return;
    const onUnauthorized = async (evt: Event) => {
      const detailMsg = (evt as CustomEvent)?.detail?.message || "";
      // If Vercel ephemeral DB warning is the reason, keep the clear diagnostic message visible on screen
      if (detailMsg.includes("persistent PostgreSQL")) {
        return;
      }
      const refreshed = await attemptSilentRefresh();
      if (!refreshed) {
        clearSession();
        const path = window.location.pathname;
        const isPublic =
          path === "/" ||
          path.startsWith("/login") ||
          path.startsWith("/q/") ||
          path.startsWith("/reserve/") ||
          path.startsWith("/invite/");
        if (!isPublic) {
          window.location.assign("/login?reason=session_expired");
        }
      }
    };
    window.addEventListener("dineos:unauthorized", onUnauthorized);
    return () => window.removeEventListener("dineos:unauthorized", onUnauthorized);
  }, [attemptSilentRefresh, clearSession]);

  const logout = useCallback(async () => {
    if (accessToken) {
      try {
        await apiRequest(API_V1, "/auth/logout", { method: "POST", token: accessToken, timeoutMs: 5000 });
      } catch {
        // Ignore network errors on logout
      }
    }
    clearSession();
  }, [accessToken, clearSession]);

  const hasPermission = useCallback(
    (perm: string) => Boolean(user?.permissions?.includes(perm)),
    [user]
  );

  const primaryRole = user?.roles?.[0]?.role || null;

  return (
    <AuthContext.Provider
      value={{
        user,
        accessToken,
        loading,
        setAuthSession,
        refreshProfile,
        logout,
        hasPermission,
        primaryRole,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error("useAuth must be used inside AuthProvider");
  }
  return ctx;
}

export function getHomeRouteForRole(role: string | null, onboardingCompleted = true): string {
  switch (role) {
    case "SAAS_SUPER_ADMIN":
    case "SAAS_SUPPORT_ADMIN":
      return "/admin";
    case "KITCHEN_MANAGER":
    case "KITCHEN_STAFF":
      return "/kds";
    case "WAITER":
    case "FLOOR_MANAGER":
      return "/waiter";
    case "CASHIER":
      return "/pos";
    case "RESTAURANT_OWNER":
      return onboardingCompleted ? "/dashboard" : "/onboarding";
    default:
      return "/dashboard";
  }
}
