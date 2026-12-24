/**
 * services/api.ts
 *
 * All backend calls go through here. The browser calls /backend/* on this site and Next.js
 * proxies it to the Express API (see next.config.ts), so the session cookie is first-party.
 */

/** Same-origin path that next.config.ts proxies to the API. */
export const API_BASE = "/backend";

/** Fired on `window` after every request that changed something, so counts in the menu stay right. */
export const CHANGED = "miso:changed";

export class ApiError extends Error {
  constructor(public status: number, message: string, public details?: unknown) {
    super(message);
  }
}

/** Calls the API on this same site, so the session cookie goes along. Throws ApiError with the server's own words. */
export async function api<T = unknown>(path: string, init: RequestInit & { json?: unknown } = {}): Promise<T> {
  const { json, ...rest } = init;
  const res = await fetch(`${API_BASE}${path}`, {
    credentials: "include",
    ...rest,
    headers: { ...(json !== undefined ? { "content-type": "application/json" } : {}), ...(rest.headers ?? {}) },
    body: json !== undefined ? JSON.stringify(json) : rest.body,
  }).catch(() => {
    throw new ApiError(0, "Can't reach Miso. Check your connection and try again.");
  });
  const text = await res.text();
  const data = text ? (() => { try { return JSON.parse(text); } catch { return text; } })() : null;
  if (!res.ok) {
    if (res.status === 401 && typeof window !== "undefined" && !location.pathname.startsWith("/auth")) {
      window.location.href = new URL(`/auth/signin?next=${encodeURIComponent(location.pathname + location.search)}`, window.location.origin).toString();
      // The page is on its way out: nothing to show, and nothing should run after this
      return new Promise(() => undefined);
    }
    const said = (data as { error?: string } | null)?.error;
    throw new ApiError(res.status, said ?? (res.status >= 500 ? "Something went wrong on our side. Try again in a moment." : res.statusText), (data as { details?: unknown } | null)?.details);
  }
  if (rest.method && rest.method !== "GET" && typeof window !== "undefined") window.dispatchEvent(new Event(CHANGED));
  return data as T;
}

export const post = <T = unknown>(path: string, json?: unknown) => api<T>(path, { method: "POST", json: json ?? {} });
export const put = <T = unknown>(path: string, json: unknown) => api<T>(path, { method: "PUT", json });
export const patch = <T = unknown>(path: string, json: unknown) => api<T>(path, { method: "PATCH", json });
export const del = <T = unknown>(path: string) => api<T>(path, { method: "DELETE" });

export function errorMessage(e: unknown) {
  return e instanceof Error ? e.message : String(e);
}
