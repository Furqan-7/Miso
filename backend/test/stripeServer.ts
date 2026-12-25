import { createServer } from "node:http";
import type { AddressInfo } from "node:net";

/**
 * A pretend Stripe on this computer. The real package talks to it, so the addresses, fields and answers it
 * checks are the ones Stripe would see.
 */
type Json = Record<string, unknown>;
export type Sub = { id: string; object: "subscription"; customer: string; status: string; created: number; cancel_at: number | null; cancel_at_period_end: boolean; items: { data: { current_period_end: number }[] }; metadata: Json };
type Page = { id: string; object: string; customer: string; status: "open" | "complete" | "expired"; url: string; asked: Json };

export const GOOD_PRICE = { id: "price_pro", object: "price", active: true, currency: "usd", unit_amount: 1200, recurring: { interval: "month", interval_count: 1 } };

export const bank = {
  customers: [] as { id: string; object: string; email: string; metadata: Json }[],
  pages: [] as Page[],
  subs: [] as Sub[],
  portals: [] as Json[],
  price: { ...GOOD_PRICE } as Json,
  /** Every request, like "POST /v1/customers". */
  asked: [] as string[],
  /** Stripe has a bad day. */
  down: false,
  /** Every answer takes this long. */
  slow: 0,
};
const answers = new Map<string, unknown>();
const seconds = (d: Date) => Math.floor(d.getTime() / 1000);
const mine = (url: URL) => (x: { customer: string }) => x.customer === url.searchParams.get("customer");

/** "a[b][0][c]=1" the way Stripe reads it. */
function form(body: string): Json {
  const out: Json = {};
  for (const [k, v] of new URLSearchParams(body)) {
    const path = k.replace(/\]/g, "").split("[");
    let at = out;
    path.forEach((p, i) => {
      if (i === path.length - 1) at[p] = v;
      else at = (at[p] ??= {}) as Json;
    });
  }
  return out;
}

function answer(method: string, url: URL, body: Json): unknown {
  const p = url.pathname.replace(/^\/v1\//, "");
  const list = (data: unknown[]) => ({ object: "list", data, has_more: false, url: url.pathname });
  if (method === "POST" && p === "customers") {
    const c = { id: `cus_${bank.customers.length + 1}_${Date.now()}`, object: "customer", email: String(body.email), metadata: (body.metadata ?? {}) as Json };
    bank.customers.push(c);
    return c;
  }
  if (method === "GET" && p.startsWith("prices/")) return p === `prices/${bank.price.id}` ? bank.price : null;
  if (p === "checkout/sessions" && method === "GET") return list(bank.pages.filter(mine(url)).filter((s) => s.status === url.searchParams.get("status")));
  if (p === "checkout/sessions") {
    const id = `cs_${bank.pages.length + 1}`;
    const s: Page = { id, object: "checkout.session", customer: String(body.customer), status: "open", url: `https://checkout.stripe.test/${id}`, asked: body };
    bank.pages.push(s);
    return s;
  }
  const expire = /^checkout\/sessions\/(\w+)\/expire$/.exec(p);
  if (expire) return Object.assign(bank.pages.find((s) => s.id === expire[1])!, { status: "expired" });
  if (p === "subscriptions" && method === "GET") return list(bank.subs.filter(mine(url)));
  if (method === "DELETE" && p.startsWith("subscriptions/")) return Object.assign(bank.subs.find((s) => p.endsWith(s.id))!, { status: "canceled" });
  if (p === "billing_portal/configurations" && method === "GET") return list(bank.portals);
  if (p === "billing_portal/configurations") {
    const c = { id: `bpc_${bank.portals.length + 1}`, object: "billing_portal.configuration", ...body };
    bank.portals.push(c);
    return c;
  }
  if (p === "billing_portal/sessions") return { id: "bps_1", object: "billing_portal.session", url: `https://billing.stripe.test/${String(body.customer)}?${String(body.configuration)}`, asked: body };
  return null;
}

/** Somebody typed their card number and pressed Pay. */
export function pays(page: Page, now = new Date()): Sub {
  if (page.status !== "open") throw new Error("This page is closed");
  page.status = "complete";
  const sub: Sub = { id: `sub_${bank.subs.length + 1}_${Date.now()}`, object: "subscription", customer: page.customer, status: "active", created: seconds(now), cancel_at: null, cancel_at_period_end: false, items: { data: [{ current_period_end: seconds(now) + 30 * 86_400 }] }, metadata: {} };
  bank.subs.push(sub);
  return sub;
}

const server = createServer((req, res) => {
  let body = "";
  req.on("data", (d) => (body += d));
  req.on("end", () => {
    const url = new URL(req.url!, "http://stripe.test");
    bank.asked.push(`${req.method} ${url.pathname}`);
    const say = (status: number, json: unknown) => setTimeout(() => res.writeHead(status, { "content-type": "application/json", "stripe-should-retry": "false" }).end(JSON.stringify(json)), bank.slow);
    if (bank.down) return say(500, { error: { type: "api_error", message: "Something went wrong" } });
    if (req.headers.authorization !== "Bearer sk_test_pretend") return say(401, { error: { type: "invalid_request_error", message: "Invalid API Key provided" } });
    const once = req.headers["idempotency-key"] as string | undefined;
    const known = once && answers.get(once);
    const result = known || answer(req.method!, url, form(body));
    if (once) answers.set(once, result);
    return result ? say(200, result) : say(404, { error: { type: "invalid_request_error", message: `No such thing: ${req.method} ${url.pathname}` } });
  });
});
await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
server.unref();
export const stripePort = (server.address() as AddressInfo).port;
