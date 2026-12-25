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
/** These end the session. Loading anything again after them would only ask the user to sign in. */
const LEAVING = ["/auth/logout", "/account/delete"];

export class ApiError extends Error {
  constructor(public status: number, message: string, public details?: unknown) {
    super(message);
  }
}

// Off to the sign-in page, once: a second redirect cuts off the first, and the window the browser
// opens for the extension's sign-in takes that for a page that failed to load
let leaving = false;
if (typeof window !== "undefined") window.addEventListener("pageshow", (e) => e.persisted && leaving && window.location.reload()); // back again with the Back button

/** The request itself. Throws ApiError with the server's own words when it says no. */
async function request(path: string, init: RequestInit & { json?: unknown }): Promise<Response> {
  const { json, ...rest } = init;
  const res = await fetch(`${API_BASE}${path}`, {
    credentials: "include",
    ...rest,
    headers: { ...(json !== undefined ? { "content-type": "application/json" } : {}), ...(rest.headers ?? {}) },
    body: json !== undefined ? JSON.stringify(json) : rest.body,
  }).catch(() => {
    throw new ApiError(0, "Can't reach Miso. Check your connection and try again.");
  });
  if (res.ok) return res;
  if (res.status === 401 && typeof window !== "undefined" && !/^\/(?:auth|open)\b/.test(location.pathname)) {
    if (!leaving) window.location.href = new URL(`/auth/signin?next=${encodeURIComponent(location.pathname + location.search)}`, window.location.origin).toString();
    leaving = true;
    // The page is on its way out: nothing to show, and nothing should run after this
    return new Promise(() => undefined);
  }
  const said = parse(await res.text()) as { error?: string; details?: unknown } | null;
  throw new ApiError(res.status, said?.error || unexplained(res.status), said?.details);
}

/** For an answer without words of its own: something between here and the API sent it. */
const unexplained = (status: number) =>
  status >= 500 ? "Something went wrong on our side. Try again in a moment." : status === 413 ? "That's too big to send." : `That didn't work (error ${status}). Try again in a moment.`;

function parse(text: string): unknown {
  try {
    return text ? JSON.parse(text) : null;
  } catch {
    return text;
  }
}

/** Calls the API on this same site, so the session cookie goes along. */
export async function api<T = unknown>(path: string, init: RequestInit & { json?: unknown } = {}): Promise<T> {
  const data = parse(await (await request(path, init)).text());
  if (init.method && init.method !== "GET" && !LEAVING.includes(path) && typeof window !== "undefined") window.dispatchEvent(new Event(CHANGED));
  return data as T;
}

/** Fetches a file and hands it to the browser to save, so a refusal shows up as a message and not as a broken page. */
export async function download(path: string, name: string): Promise<void> {
  const url = URL.createObjectURL(await (await request(path, {})).blob());
  Object.assign(document.createElement("a"), { href: url, download: name }).click();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

export const post = <T = unknown>(path: string, json?: unknown) => api<T>(path, { method: "POST", json: json ?? {} });
export const put = <T = unknown>(path: string, json: unknown) => api<T>(path, { method: "PUT", json });
export const patch = <T = unknown>(path: string, json: unknown) => api<T>(path, { method: "PATCH", json });
export const del = <T = unknown>(path: string) => api<T>(path, { method: "DELETE" });

const apiServer = () => (process.env.BACKEND_URL ?? "http://localhost:3001").replace(/\/+$/, "");

/** What people can do on this website now. `open`: sign up. `payments`: pay for Pro. */
export interface Online {
  open: boolean;
  payments: boolean;
}

/**
 * For the pages that offer the online version. Without an API behind the website there's nothing to sign up
 * for, and they say "coming soon". They are made again every five minutes; while the API doesn't answer, the
 * last ones stay.
 */
export async function onlineNow(): Promise<Online> {
  const production = process.env.NODE_ENV === "production";
  if (process.env.MISO_EDITION === "local" || (production && !process.env.BACKEND_URL)) return { open: false, payments: false };
  try {
    const res = await fetch(`${apiServer()}/api/health`, { next: { revalidate: 300 }, signal: AbortSignal.timeout(5000) });
    if (!res.ok) throw new Error(`The API answered ${res.status}`);
    const { ok, payments } = await res.json();
    return { open: ok === true, payments: payments === true };
  } catch (e) {
    if (production && process.env.NEXT_PHASE !== "phase-production-build") throw e;
    return { open: false, payments: false };
  }
}

/**
 * For public pages, which are drawn on the server and ask the API directly. null means there is no such page.
 * Any other trouble throws, so a visitor reads "try again" and not "this doesn't exist".
 */
export async function publicPage<T>(path: string): Promise<T | null> {
  // TEMPORARY: the test login's sample pages (see app/demo/answer.ts)
  if (process.env.DEMO_LOGIN) return ((await import("@/app/demo/answer")).demoAnswer(`/public/${path.split("?")[0]}`) as T | undefined) ?? null;
  if (process.env.MISO_EDITION === "local") return null; // nobody else can open a page on somebody's laptop
  const res = await fetch(`${apiServer()}/api/public/${path}`, { cache: "no-store" });
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`The API answered ${res.status}`);
  return res.json();
}

export function errorMessage(e: unknown) {
  return e instanceof Error ? e.message : String(e);
}
