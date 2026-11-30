export interface QueuedOperation {
  id: string;
  path: string;
  method: "POST" | "PATCH" | "PUT" | "DELETE";
  body?: unknown;
  headers?: Record<string, string>;
  idempotencyKey: string;
  createdAt: string;
}

const OFFLINE_QUEUE_STORAGE_KEY = "dineos_offline_queue_v1";

export function generateIdempotencyKey(): string {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) {
    return crypto.randomUUID();
  }
  return `idem_${Date.now()}_${Math.random().toString(36).slice(2, 11)}`;
}

export function getQueuedOperations(): QueuedOperation[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(OFFLINE_QUEUE_STORAGE_KEY);
    return raw ? (JSON.parse(raw) as QueuedOperation[]) : [];
  } catch {
    return [];
  }
}

export function enqueueOfflineOperation(op: Omit<QueuedOperation, "id" | "createdAt">): QueuedOperation {
  const entry: QueuedOperation = {
    ...op,
    id: generateIdempotencyKey(),
    createdAt: new Date().toISOString(),
  };
  if (typeof window !== "undefined") {
    const list = getQueuedOperations();
    list.push(entry);
    window.localStorage.setItem(OFFLINE_QUEUE_STORAGE_KEY, JSON.stringify(list));
  }
  return entry;
}

export function clearQueuedOperation(id: string): void {
  if (typeof window === "undefined") return;
  const remaining = getQueuedOperations().filter((item) => item.id !== id);
  window.localStorage.setItem(OFFLINE_QUEUE_STORAGE_KEY, JSON.stringify(remaining));
}

export class ApiError extends Error {
  status: number;
  detail: string;
  code?: string;

  constructor(status: number, detail: string, code?: string) {
    super(detail);
    this.status = status;
    this.detail = detail;
    this.code = code;
  }
}

export interface ApiRequestOptions {
  method?: "GET" | "POST" | "PATCH" | "PUT" | "DELETE";
  body?: unknown;
  token?: string | null;
  sessionToken?: string | null;
  idempotencyKey?: string;
  allowOfflineQueue?: boolean;
  timeoutMs?: number;
}

export async function apiRequest<T>(
  baseUrl: string,
  path: string,
  options: ApiRequestOptions = {}
): Promise<T> {
  const {
    method = "GET",
    body,
    token,
    sessionToken,
    idempotencyKey,
    allowOfflineQueue = false,
    timeoutMs = 15000,
  } = options;

  const headers: Record<string, string> = {
    Accept: "application/json",
  };
  if (body !== undefined) {
    headers["Content-Type"] = "application/json";
  }
  if (token) {
    headers["Authorization"] = `Bearer ${token}`;
  }
  if (sessionToken) {
    headers["X-Session-Token"] = sessionToken;
  }
  const effectiveIdempotencyKey =
    idempotencyKey || (method !== "GET" ? generateIdempotencyKey() : undefined);
  if (effectiveIdempotencyKey) {
    headers["Idempotency-Key"] = effectiveIdempotencyKey;
  }

  // Never queue payment verification or table-availability-sensitive mutations offline
  const isNetworkOffline = typeof navigator !== "undefined" && navigator.onLine === false;
  if (isNetworkOffline && allowOfflineQueue && method !== "GET") {
    enqueueOfflineOperation({
      path,
      method,
      body,
      headers,
      idempotencyKey: effectiveIdempotencyKey!,
    });
    throw new ApiError(
      0,
      "You are offline. This action has not reached the server yet and has been safely queued to sync once reconnected.",
      "OFFLINE_QUEUED"
    );
  }

  let response: Response;
  const controller = typeof AbortController !== "undefined" ? new AbortController() : null;
  const timer = controller && timeoutMs > 0 ? setTimeout(() => controller.abort(), timeoutMs) : null;
  try {
    response = await fetch(`${baseUrl}${path}`, {
      method,
      headers,
      body: body !== undefined ? JSON.stringify(body) : undefined,
      signal: controller?.signal,
    });
  } catch (err: any) {
    if (timer) clearTimeout(timer);
    if (err?.name === "AbortError") {
      throw new ApiError(408, "Request timed out while waiting for the server. Please retry.", "TIMEOUT");
    }
    if (allowOfflineQueue && method !== "GET") {
      enqueueOfflineOperation({
        path,
        method,
        body,
        headers,
        idempotencyKey: effectiveIdempotencyKey!,
      });
      throw new ApiError(
        0,
        "Connection interrupted. This request was not confirmed by the server and has been safely queued for retry.",
        "OFFLINE_QUEUED"
      );
    }
    throw new ApiError(0, "Unable to reach the server. Please check your internet connection.", "NETWORK_ERROR");
  } finally {
    if (timer) clearTimeout(timer);
  }

  if (response.status === 204) {
    return undefined as T;
  }

  const text = await response.text();
  let parsed: any = null;
  try {
    parsed = text ? JSON.parse(text) : null;
  } catch {
    parsed = { detail: text };
  }

  if (!response.ok) {
    const detail =
      typeof parsed?.detail === "string"
        ? parsed.detail
        : Array.isArray(parsed?.detail)
        ? parsed.detail.map((d: any) => d.msg || JSON.stringify(d)).join("; ")
        : parsed?.message || `Request failed (${response.status})`;
    if (response.status === 401 && token && typeof window !== "undefined") {
      window.dispatchEvent(
        new CustomEvent("dineos:unauthorized", {
          detail: { path, message: detail },
        })
      );
    }
    throw new ApiError(response.status, detail, parsed?.code);
  }

  return parsed as T;
}

export async function flushOfflineQueue(
  baseUrl: string
): Promise<{ synced: number; conflicts: Array<{ id: string; error: string }> }> {
  const queue = getQueuedOperations();
  let synced = 0;
  const conflicts: Array<{ id: string; error: string }> = [];

  for (const op of queue) {
    try {
      const response = await fetch(`${baseUrl}${op.path}`, {
        method: op.method,
        headers: {
          "Content-Type": "application/json",
          ...(op.headers || {}),
          "Idempotency-Key": op.idempotencyKey,
        },
        body: op.body !== undefined ? JSON.stringify(op.body) : undefined,
      });
      if (response.ok) {
        clearQueuedOperation(op.id);
        synced += 1;
      } else if (response.status >= 400 && response.status < 500) {
        const errText = await response.text();
        clearQueuedOperation(op.id);
        conflicts.push({ id: op.id, error: errText || `Conflict (${response.status})` });
      }
    } catch {
      break; // Still offline
    }
  }

  return { synced, conflicts };
}
