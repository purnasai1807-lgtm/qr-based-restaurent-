const configuredApiUrl = process.env.NEXT_PUBLIC_API_URL?.trim().replace(/\/$/, "") || "";

// By default use same-origin `/api/v1` so Vercel Services top-level rewrites
// (and local standalone proxy) route requests cleanly on every deployment, preview, and phone.
export const API_BASE_URL = configuredApiUrl;
export const API_V1 = configuredApiUrl ? `${configuredApiUrl}/api/v1` : "/api/v1";

export function getWsBaseUrl(): string {
  const configuredWs = process.env.NEXT_PUBLIC_WS_URL?.trim().replace(/\/$/, "");
  if (configuredWs && !configuredWs.includes("127.0.0.1") && !configuredWs.includes("localhost")) {
    return configuredWs;
  }
  if (typeof window !== "undefined") {
    const proto = window.location.protocol === "https:" ? "wss:" : "ws:";
    const host = window.location.hostname;
    const port = window.location.port;
    // Only target port 8000 directly in standalone local/LAN mode (port 3000);
    // under `vercel dev` or deployed Vercel domains, use same-origin `/ws/*` rewrite.
    if (port === "3000" && (host === "localhost" || host === "127.0.0.1" || /^(192\.168\.|10\.|172\.)/.test(host))) {
      return `${proto}//${host}:8000`;
    }
    return `${proto}//${window.location.host}`;
  }
  return configuredWs || "";
}

export const WS_BASE_URL =
  process.env.NEXT_PUBLIC_WS_URL?.trim().replace(/\/$/, "") || "";
