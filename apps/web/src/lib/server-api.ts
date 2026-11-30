/**
 * Runtime server-side client for calling the internal `api` service from Next.js
 * Server Components and Route Handlers via the Vercel Service binding (`API_URL`).
 *
 * IMPORTANT: Service bindings resolve at runtime inside functions only —
 * never call these helpers during build time or inside Edge/Routing Middleware.
 */

export function getInternalApiBaseUrl(): string {
  // Vercel Services injects `API_URL` via the `web -> api` binding in vercel.json.
  const boundUrl = process.env.API_URL?.trim();
  if (boundUrl) {
    return boundUrl.endsWith("/") ? boundUrl : `${boundUrl}/`;
  }
  // Fallback for standalone local development outside `vercel dev` / Vercel.
  const localUrl = (process.env.BACKEND_INTERNAL_URL || "http://127.0.0.1:8000").trim();
  return localUrl.endsWith("/") ? localUrl : `${localUrl}/`;
}

export async function fetchInternalApi(path: string, init?: RequestInit): Promise<Response> {
  const cleanPath = path.replace(/^\/+/, "");
  const targetUrl = new URL(cleanPath, getInternalApiBaseUrl());
  return fetch(targetUrl, {
    ...init,
    cache: init?.cache ?? "no-store",
  });
}
