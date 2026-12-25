import { eq } from "drizzle-orm";
import request from "supertest";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { db, pool, schema } from "db";
import { after, DAY, HOUR, newUser, notices, quiet, type TestUser } from "./helpers";
import { bank, GOOD_PRICE, pays, stripePort, type Sub } from "./stripeServer";

const { createApp } = await import("../src/app");
const { config } = await import("../src/config");
const { stripe, stripeAt } = await import("../src/lib/stripe");
const { checkPayments, syncPlan } = await import("../src/services/billing");
const { systemOutbox } = await import("../src/services/systemMail");
const { trySpend } = await import("../src/services/usage");
const { tasks } = await import("../src/tasks");
Object.assign(stripeAt, { host: "127.0.0.1", port: stripePort, protocol: "http", maxNetworkRetries: 0 });
const app = createApp();

const open = () => Object.assign(config, { STRIPE_SECRET_KEY: "sk_test_pretend", STRIPE_WEBHOOK_SECRET: "whsec_pretend", STRIPE_PRICE_ID: "price_pro" });
beforeEach(async () => {
  await quiet();
  Object.assign(bank, { down: false, slow: 0, price: { ...GOOD_PRICE } });
  open();
});
afterAll(() => pool.end());

const planOf = async (u: TestUser) => (await db.select({ plan: schema.users.plan }).from(schema.users).where(eq(schema.users.id, u.id)))[0]?.plan;
const rowOf = async (u: TestUser) => (await db.select().from(schema.billing).where(eq(schema.billing.userId, u.id)))[0];
const screen = async (u: TestUser) => (await u.agent.get("/api/billing").expect(200)).body as { payments: boolean; freeSwitch: boolean; subscription: { status: string; renewsAt: string | null; endsAt: string | null; payBy: string | null } | null };
const secondsOf = (d: Date) => Math.floor(d.getTime() / 1000);
const mailsTo = (u: TestUser) => systemOutbox.filter((m) => m.to === u.email && !m.subject.startsWith("Confirm")).map((m) => m.subject);

async function checkout(u: TestUser) {
  const { url } = (await u.agent.post("/api/billing/checkout").expect(200)).body as { url: string };
  return bank.pages.find((p) => p.url === url)!;
}
/** A message, signed the way Stripe signs it. */
async function says(type: string, object: object, o: { secret?: string; at?: Date; change?: (body: string) => string } = {}) {
  const payload = JSON.stringify({ id: `evt_${Math.random()}`, object: "event", type, data: { object } }, null, 2);
  const signature = (await stripe()).webhooks.generateTestHeaderString({ payload, secret: o.secret ?? "whsec_pretend", timestamp: secondsOf(o.at ?? new Date()) });
  return request(app).post("/api/webhooks/stripe").set("content-type", "application/json; charset=utf-8").set("stripe-signature", signature).send(o.change ? o.change(payload) : payload);
}
/** Somebody with a paid plan. */
async function payer(): Promise<{ user: TestUser; sub: Sub }> {
  const user = await newUser(app);
  const page = await checkout(user);
  const sub = pays(page);
  expect((await says("checkout.session.completed", page)).status).toBe(200);
  expect(await planOf(user)).toBe("pro");
  return { user, sub };
}

describe("starting Pro", () => {
  it("goes through Stripe's page and only counts once it's paid", async () => {
    const user = await newUser(app, { name: "Asha Verma" });
    expect(await screen(user)).toMatchObject({ payments: true, freeSwitch: false, subscription: null });
    const page = await checkout(user);
    expect(page.asked).toMatchObject({ mode: "subscription", line_items: { 0: { price: "price_pro", quantity: "1" } }, client_reference_id: user.id });
    expect(page.asked.automatic_tax).toBeUndefined();
    expect(String(page.asked.success_url)).toBe(`${config.APP_URL}/settings?tab=plan&paid=1`);
    expect(bank.customers.at(-1)).toMatchObject({ email: user.email, metadata: { user: user.id } });

    await user.agent.post("/api/billing/refresh").expect(200); // came back without paying
    expect(await planOf(user)).toBe("trial");
    pays(page);
    await user.agent.post("/api/billing/refresh").expect(200); // Stripe's message isn't here yet
    expect(await planOf(user)).toBe("pro");
    const s = (await screen(user)).subscription!;
    expect(s).toMatchObject({ status: "active", endsAt: null, payBy: null });
    expect(Date.parse(s.renewsAt!)).toBeGreaterThan(Date.now() + 29 * DAY);
  });

  it("can't be had for free where people pay", async () => {
    const user = await newUser(app);
    await user.agent.post("/api/billing/plan").send({ plan: "pro" }).expect(403);
    expect(await planOf(user)).toBe("trial");
  });

  it("makes one plan, however often they click", async () => {
    const user = await newUser(app);
    const answers = await Promise.all([1, 2, 3].map(() => user.agent.post("/api/billing/checkout")));
    expect(answers.map((a) => a.status)).toEqual([200, 200, 200]);
    expect(bank.customers.filter((c) => c.email === user.email)).toHaveLength(1);
    const customer = (await rowOf(user)).customerId;
    const openPages = bank.pages.filter((p) => p.customer === customer && p.status === "open");
    expect(openPages).toHaveLength(1);

    pays(openPages[0]);
    const again = await user.agent.post("/api/billing/checkout");
    expect(again.status).toBe(409);
    expect(again.body.error).toMatch(/already have a plan/);
    expect(await planOf(user)).toBe("pro"); // it noticed the payment on the way
    expect(bank.pages.filter((p) => p.customer === customer && p.status === "open")).toHaveLength(0);
  });

  it("refuses to charge anything but the price our pages show", async () => {
    const user = await newUser(app);
    for (const wrong of [{ unit_amount: 1900 }, { currency: "eur" }, { active: false }, { recurring: { interval: "year", interval_count: 1 } }, { recurring: null }]) {
      bank.price = { ...GOOD_PRICE, id: `price_wrong_${JSON.stringify(wrong).length}`, ...wrong };
      config.STRIPE_PRICE_ID = String(bank.price.id);
      expect((await user.agent.post("/api/billing/checkout")).status).toBe(503);
    }
    expect(await rowOf(user)).toBeUndefined();
  });

  it("says so when Stripe doesn't answer, and works a minute later", async () => {
    const user = await newUser(app);
    bank.down = true;
    const res = await user.agent.post("/api/billing/checkout");
    expect([res.status, res.body.error]).toEqual([503, "The payment page didn't answer. Try again in a minute."]);
    bank.down = false;
    pays(await checkout(user));
    await user.agent.post("/api/billing/refresh").expect(200);
    expect(await planOf(user)).toBe("pro");
  });

  it("lets Stripe add taxes when that's switched on", async () => {
    config.STRIPE_TAX = true;
    try {
      expect((await checkout(await newUser(app))).asked).toMatchObject({ automatic_tax: { enabled: "true" }, customer_update: { address: "auto" } });
    } finally {
      config.STRIPE_TAX = false;
    }
  });

  it("is closed on a server without Stripe's keys", async () => {
    const user = await newUser(app);
    config.STRIPE_WEBHOOK_SECRET = undefined;
    expect(await screen(user)).toMatchObject({ payments: false, freeSwitch: true });
    await user.agent.post("/api/billing/checkout").expect(404);
    await user.agent.post("/api/billing/manage").expect(404);
    await request(app).post("/api/webhooks/stripe").send({}).expect(404);
    expect(await tasks.billing()).toHaveProperty("skipped");
  });
});

describe("messages from Stripe", () => {
  it("count only with Stripe's own signature on exactly these bytes, and only when they're fresh", async () => {
    const user = await newUser(app);
    const page = await checkout(user);
    pays(page);
    expect((await says("checkout.session.completed", page, { secret: "whsec_somebody_else" })).status).toBe(400);
    expect((await says("checkout.session.completed", page, { at: new Date(Date.now() - HOUR) })).status).toBe(400);
    expect((await says("checkout.session.completed", page, { change: (b) => b.replace("evt_", "evt-") })).status).toBe(400);
    expect((await request(app).post("/api/webhooks/stripe").send({ type: "checkout.session.completed" })).status).toBe(400);
    expect(await planOf(user)).toBe("trial");
    expect((await says("checkout.session.completed", page)).status).toBe(200);
    expect(await planOf(user)).toBe("pro");
  });

  it("only make us look: a late or repeated one changes nothing", async () => {
    const { user, sub } = await payer();
    const early = { ...sub, status: "incomplete" };
    expect((await says("customer.subscription.created", early)).status).toBe(200); // older news
    expect((await says("customer.subscription.deleted", { ...sub, status: "canceled" })).status).toBe(200); // not true
    expect(await planOf(user)).toBe("pro");
    await Promise.all([1, 2, 3, 4, 5, 6].map(() => says("invoice.paid", { object: "invoice", id: "in_1", customer: sub.customer })));
    expect(await planOf(user)).toBe("pro");
    expect(await notices(user)).toHaveLength(0);
  });

  it("come again when we couldn't look", async () => {
    const user = await newUser(app);
    const page = await checkout(user);
    pays(page);
    bank.down = true;
    expect((await says("checkout.session.completed", page)).status).toBe(500);
    bank.down = false;
    expect((await says("checkout.session.completed", page)).status).toBe(200);
    expect(await planOf(user)).toBe("pro");
  });

  it("about something else, or about nobody we know, do no harm", async () => {
    expect((await says("product.updated", { object: "product", id: "prod_1" })).status).toBe(200);
    expect((await says("customer.updated", { object: "customer", id: "cus_nobody" })).status).toBe(200);
    expect((await says("invoice.paid", { object: "invoice", id: "in_9", customer: "cus_nobody" })).status).toBe(200);
  });
});

describe("a card that fails", () => {
  it("leaves a week to pay, says so once, and then goes back to a trial without AI", async () => {
    const { user, sub } = await payer();
    sub.status = "past_due";
    await says("invoice.payment_failed", { object: "invoice", id: "in_2", customer: sub.customer });
    await says("customer.subscription.updated", sub);
    expect(await planOf(user)).toBe("pro");
    const s = (await screen(user)).subscription!;
    expect(s).toMatchObject({ status: "past_due", renewsAt: null });
    expect(Date.parse(s.payBy!)).toBeGreaterThan(Date.now() + 6.9 * DAY);
    expect(mailsTo(user)).toEqual(["Your payment for Miso didn't go through"]);

    const day = (n: number) => after(new Date(), n * DAY);
    await checkPayments(day(6));
    expect(await planOf(user)).toBe("pro");
    await checkPayments(day(7.1));
    expect(await planOf(user)).toBe("trial");
    expect(mailsTo(user)).toEqual(["Your payment for Miso didn't go through", "Your Pro plan has ended"]);
    expect(await trySpend({ id: user.id, plan: "trial" }, "ai_drafts")).toBe(false);

    await checkPayments(day(8));
    expect(mailsTo(user)).toHaveLength(2);
    sub.status = "active"; // the bank said yes after all
    await says("invoice.paid", { object: "invoice", id: "in_2", customer: sub.customer });
    expect(await planOf(user)).toBe("pro");
    expect((await rowOf(user)).pastDueSince).toBeNull();
  });

  it("that works again within the week changes nothing", async () => {
    const { user, sub } = await payer();
    sub.status = "past_due";
    await says("invoice.payment_failed", { object: "invoice", id: "in_3", customer: sub.customer });
    sub.status = "active";
    await says("invoice.paid", { object: "invoice", id: "in_3", customer: sub.customer });
    await checkPayments(after(new Date(), 9 * DAY));
    expect(await planOf(user)).toBe("pro");
    expect((await screen(user)).subscription).toMatchObject({ status: "active", payBy: null });
  });
});

describe("cancelling", () => {
  it("happens on Stripe's page, and Pro stays until the end of what they paid for", async () => {
    const { user, sub } = await payer();
    const { url } = (await user.agent.post("/api/billing/manage").expect(200)).body as { url: string };
    expect(url).toContain(sub.customer);
    await user.agent.post("/api/billing/manage").expect(200);
    expect(bank.portals).toHaveLength(1); // made once
    expect(bank.portals[0]).toMatchObject({ features: { subscription_cancel: { enabled: "true", mode: "at_period_end" }, subscription_update: { enabled: "false" }, payment_method_update: { enabled: "true" } } });

    sub.cancel_at_period_end = true;
    await user.agent.post("/api/billing/refresh").expect(200);
    const s = (await screen(user)).subscription!;
    expect(s.renewsAt).toBeNull();
    expect(Date.parse(s.endsAt!)).toBe(sub.items.data[0].current_period_end * 1000);
    expect(await planOf(user)).toBe("pro");

    sub.status = "canceled"; // and Stripe's message about it got lost
    expect((await checkPayments(after(new Date(), 20 * DAY))).checked).toBeGreaterThanOrEqual(0);
    expect(await planOf(user)).toBe("pro"); // nobody asked yet
    await checkPayments(after(new Date(), 30 * DAY + 2 * HOUR));
    expect(await planOf(user)).toBe("trial");
    expect(mailsTo(user)).toEqual(["Your Pro plan has ended"]);
    pays(await checkout(user)); // and back again
    await syncPlan(user.id);
    expect(await planOf(user)).toBe("pro");
  });

  it("somebody whose college uses Miso goes back to its plan, not to the trial", async () => {
    const { user, sub } = await payer();
    const [org] = await db.insert(schema.organizations).values({ name: "NIT Test", inviteCode: `nit-${user.id.slice(0, 8)}`, seats: 50, approvedAt: new Date() }).returning();
    await db.update(schema.users).set({ orgId: org.id, orgRole: "member" }).where(eq(schema.users.id, user.id));
    sub.status = "canceled";
    await says("customer.subscription.deleted", sub);
    expect(await planOf(user)).toBe("college");
    const res = await user.agent.post("/api/billing/checkout");
    expect([res.status, res.body.error]).toEqual([400, expect.stringMatching(/Your college provides your plan/)]);
  });

  it("nobody pays for an account that's gone", async () => {
    const { user, sub } = await payer();
    const bye = () => user.agent.post("/api/account/delete").send({ email: user.email, password: "supersecret1" });
    bank.down = true;
    const res = await bye();
    expect([res.status, res.body.error]).toEqual([503, expect.stringMatching(/nothing was deleted/)]);
    expect(await planOf(user)).toBe("pro"); // still here, and still signed in
    bank.down = false;
    await bye().expect(200);
    expect(sub.status).toBe("canceled");
    expect(await planOf(user)).toBeUndefined();
    expect((await says("customer.subscription.deleted", sub)).status).toBe(200);
  });

  it("an open payment page closes with the account", async () => {
    const user = await newUser(app);
    const page = await checkout(user);
    await user.agent.post("/api/account/delete").send({ email: user.email, password: "supersecret1" }).expect(200);
    expect(page.status).toBe("expired");
  });
});

it("a payment nobody told us about is found within two days", async () => {
  const user = await newUser(app);
  pays(await checkout(user));
  expect(await tasks.billing()).toMatchObject({ failed: 0 });
  expect(await planOf(user)).toBe("pro");
});

it("a slow Stripe doesn't hold up everybody else", async () => {
  const payers = await Promise.all(Array.from({ length: 12 }, () => newUser(app)));
  await Promise.all(payers.map((u) => checkout(u)));
  bank.slow = 700;
  const many = payers.map((u) => u.agent.post("/api/billing/refresh").then((r) => r.status));
  await new Promise((r) => setTimeout(r, 100));
  const start = Date.now();
  await payers[0].agent.get("/api/notifications").expect(200);
  expect(Date.now() - start).toBeLessThan(500);
  expect(new Set(await Promise.all(many))).toEqual(new Set([200]));
});

it("the take-along file says what we know about their payments", async () => {
  const { user, sub } = await payer();
  const mine = (await user.agent.get("/api/account/export").expect(200)).body as { payments: { customerId: string; status: string }[] };
  expect(mine.payments).toMatchObject([{ customerId: sub.customer, status: "active" }]);
});

vi.setConfig({ testTimeout: 20_000 });
