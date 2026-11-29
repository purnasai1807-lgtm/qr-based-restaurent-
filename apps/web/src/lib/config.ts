const configuredApiUrl = process.env.NEXT_PUBLIC_API_URL?.trim().replace(/\/$/, "") || "";

// By default use same-origin `/api/v1` (proxied by Next.js rewrites to the FastAPI backend).
// This guarantees real mobile phones on Wi-Fi LAN, tunnels, or production domains NEVER fail on 127.0.0.1.
export const API_BASE_URL = configuredApiUrl;
export const API_V1 = configuredApiUrl ? `${configuredApiUrl}/api/v1` : "/api/v1";

export function getWsBaseUrl(): string {
  const configuredWs = process.env.NEXT_PUBLIC_WS_URL?.trim().replace(/\/$/, "");
  if (configuredWs && !configuredWs.includes("127.0.0.1") && !configuredWs.includes("localhost")) {
    return configuredWs;
  }
  if (typeof window !== "undefined") {
    const proto = window.location.protocol === "https:" ? "wss:" : "ws:";
    if (window.location.hostname === "localhost" || window.location.hostname === "127.0.0.1" || /^(192\.168\.|10\.|172\.)/.test(window.location.hostname)) {
      return `${proto}//${window.location.hostname}:8000`;
    }
    return `${proto}//${window.location.host}`;
  }
  return configuredWs || "ws://127.0.0.1:8000";
}

export const WS_BASE_URL =
  process.env.NEXT_PUBLIC_WS_URL?.trim().replace(/\/$/, "") || "ws://127.0.0.1:8000";
