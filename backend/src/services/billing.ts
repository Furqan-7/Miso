import { PLAN_LIMITS } from "shared";
import { and, eq, gt, inArray, isNotNull, isNull, lt, or, sql } from "drizzle-orm";
import type Stripe from "stripe";
import { db, schema } from "db";
import { config, takesPayments } from "../config";
import type { SessionUser } from "../lib/auth";
import { lanes, mapLimit } from "../lib/async";
import { badRequest, conflict, HttpError, notFound } from "../lib/errors";
import { logger } from "../lib/logger";
import { stripe } from "../lib/stripe";
import { alertAdmins } from "./alerts";
import { notify } from "./notify";
import { sendSystemMail } from "./systemMail";
import { backToTrial } from "./usage";

/**
 * Paying for Pro. Stripe takes the card, sends the bills and tries again when one fails. We never see a card.
 * Whatever Stripe tells us, we ask it how things stand and copy that: messages come late, twice or in any order.
 */

const { billing, users } = schema;
type Row = typeof billing.$inferSelect;
const HOUR = 3_600_000;
const DAY = 24 * HOUR;
/** Pro stays this long while a payment is failing. */
export const GRACE_DAYS = 7;
const PAGE = "/settings?tab=plan";

const date = (seconds: number | null | undefined) => (seconds ? new Date(seconds * 1000) : null);
const idOf = (x: string | { id: string } | null | undefined) => (typeof x === "string" ? x : (x?.id ?? null));
const graceOver = (r: Pick<Row, "pastDueSince">) => new Date((r.pastDueSince?.getTime() ?? 0) + GRACE_DAYS * DAY);

/** They pay, or their bank is getting another chance. */
const LIVE = ["active", "trialing", "past_due"];
const RANK = [...LIVE, "unpaid", "paused", "incomplete"];
const rank = (s: Stripe.Subscription) => (RANK.includes(s.status) ? RANK.indexOf(s.status) : RANK.length);

function open() {
  if (!takesPayments()) throw notFound("Nobody can pay here yet");
}
const unreachable = (e: unknown) => {
  if (e instanceof HttpError) return e;
  logger.error("Stripe didn't do what we asked", { error: String(e) });
  return new HttpError(503, "The payment page didn't answer. Try again in a minute.");
};

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];
/** Each of these holds a database connection while Stripe answers, so a slow Stripe may not take them all. */
const few = lanes(4);
/** One at a time for each user, also across servers. What an older question found can't undo a newer answer. */
const alone = <T>(userId: string, work: (tx: Tx) => Promise<T>): Promise<T> =>
  few(() =>
    db.transaction(async (tx) => {
      await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${`billing:${userId}`}, 0))`);
      return work(tx);
    }),
  );

/** Everything they have with us at Stripe, the one that counts first. */
async function subscriptionsOf(customer: string): Promise<Stripe.Subscription[]> {
  const { data } = await (await stripe()).subscriptions.list({ customer, status: "all", limit: 100 });
  return data.sort((a, b) => rank(a) - rank(b) || b.created - a.created);
}

/** Copies how things stand at Stripe, and gives or takes Pro. */
export async function syncPlan(userId: string, now = new Date()): Promise<Row | null> {
  const [known] = await db.select().from(billing).where(eq(billing.userId, userId));
  if (!known) return null;
  let tell: { title: string; body: string } | null = null;
  const row = await alone(userId, async (tx) => {
    const [before] = await tx.select().from(billing).where(eq(billing.userId, userId));
    if (!before) return null;
    const [sub] = await subscriptionsOf(before.customerId);
    const periodEnd = date(sub && Math.max(...sub.items.data.map((i) => i.current_period_end)));
    const [after] = await tx
      .update(billing)
      .set({
        subscriptionId: sub?.id ?? null,
        status: sub?.status ?? null,
        periodEnd,
        endsAt: sub && LIVE.includes(sub.status) ? (date(sub.cancel_at) ?? (sub.cancel_at_period_end ? periodEnd : null)) : null,
        pastDueSince: sub?.status === "past_due" ? (before.pastDueSince ?? now) : null,
        updatedAt: now,
      })
      .where(eq(billing.userId, userId))
      .returning();
    const [user] = await tx.select({ plan: users.plan, orgId: users.orgId }).from(users).where(eq(users.id, userId));
    const pro = LIVE.includes(after.status ?? "") && !(after.pastDueSince && now > graceOver(after));
    if (pro && user.plan !== "pro") await tx.update(users).set({ plan: "pro" }).where(eq(users.id, userId));
    if (!pro && user.plan === "pro") {
      const [college] = user.orgId ? await tx.select({ ok: isNotNull(schema.organizations.approvedAt) }).from(schema.organizations).where(eq(schema.organizations.id, user.orgId)) : [];
      if (college?.ok) await tx.update(users).set({ plan: "college" }).where(eq(users.id, userId));
      else await backToTrial(userId, tx);
      tell = { title: "Your Pro plan has ended", body: `Your account is back on ${college?.ok ? "your college's plan" : "the trial"}. Everything you made is still there. You can start Pro again whenever you like.` };
    } else if (after.pastDueSince && !before.pastDueSince) {
      tell = { title: "Your payment for Miso didn't go through", body: `Check your card or pay the open bill by ${graceOver(after).toLocaleDateString("en-US", { month: "long", day: "numeric", timeZone: "UTC" })}. Until then you keep Pro. After that your account goes back to the trial.` };
    }
    return after;
  });
  if (tell) await say(userId, tell);
  return row;
}

/** About their money, so by email too, whatever they chose for other notices. */
async function say(userId: string, n: { title: string; body: string }) {
  await notify(userId, { type: "billing", ...n, link: PAGE });
  const [user] = await db.select({ email: users.email }).from(users).where(eq(users.id, userId));
  if (user) await sendSystemMail({ to: user.email, subject: n.title, text: n.body, button: { label: "See your plan", url: `${config.APP_URL}${PAGE}` } });
}

/** What the plan page shows about it. */
export async function paymentState(userId: string) {
  const [r] = await db.select().from(billing).where(eq(billing.userId, userId));
  if (!r?.status) return null;
  return { status: r.status, renewsAt: r.status === "active" && !r.endsAt ? r.periodEnd : null, endsAt: r.endsAt, payBy: r.pastDueSince ? graceOver(r) : null };
}

let checkedPrice: string | null = null;
/** Our pages say what Pro costs. Nobody may be charged anything else because of a wrong id in the settings. */
async function checkPrice(client: Stripe) {
  const id = config.STRIPE_PRICE_ID!;
  if (checkedPrice === id) return;
  const p = await client.prices.retrieve(id);
  const ours = PLAN_LIMITS.pro.priceMonthlyUsd * 100;
  if (!p.active || p.currency !== "usd" || p.unit_amount !== ours || p.recurring?.interval !== "month" || p.recurring.interval_count !== 1) {
    logger.error(`STRIPE_PRICE_ID isn't the price our pages show: ${ours / 100} dollars every month`, { price: id });
    throw new HttpError(503, "Paying isn't set up right on this server yet. Whoever runs it can see why in its log.");
  }
  checkedPrice = id;
}

async function customerOf(user: SessionUser, client: Stripe, tx: Tx): Promise<string> {
  const [known] = await tx.select().from(billing).where(eq(billing.userId, user.id));
  if (known) return known.customerId;
  const made = await client.customers.create({ email: user.email, name: user.name, metadata: { user: user.id } }, { idempotencyKey: `customer-${user.id}` });
  await tx.insert(billing).values({ userId: user.id, customerId: made.id });
  return made.id;
}

/** Stripe's page for starting Pro. Two open tabs can't make two plans: a new page closes the one before it. */
export async function checkoutPage(user: SessionUser): Promise<string> {
  open();
  if (user.plan === "college") throw badRequest("Your college provides your plan. Leave its group first if you'd rather pay yourself.");
  try {
    const client = await stripe();
    await checkPrice(client);
    const customer = await alone(user.id, (tx) => customerOf(user, client, tx));
    const url = await alone(user.id, async (tx) => {
      for (const s of (await client.checkout.sessions.list({ customer, status: "open", limit: 100 })).data) await client.checkout.sessions.expire(s.id);
      // After closing the old pages: one of them may have been paid just now
      if ((await subscriptionsOf(customer)).some((s) => LIVE.includes(s.status) || s.status === "unpaid" || s.status === "paused")) return null;
      const page = await client.checkout.sessions.create({
        mode: "subscription",
        customer,
        client_reference_id: user.id,
        line_items: [{ price: config.STRIPE_PRICE_ID, quantity: 1 }],
        subscription_data: { metadata: { user: user.id } },
        success_url: `${config.APP_URL}${PAGE}&paid=1`,
        cancel_url: `${config.APP_URL}${PAGE}`,
        ...(config.STRIPE_TAX ? { automatic_tax: { enabled: true }, billing_address_collection: "auto", customer_update: { address: "auto" } } : {}),
      });
      await tx.update(billing).set({ checkoutAt: new Date() }).where(eq(billing.userId, user.id));
      return page.url;
    });
    if (url) return url;
  } catch (e) {
    throw unreachable(e);
  }
  await syncPlan(user.id);
  throw conflict("You already have a plan with us. Open “Manage or cancel” to change it or to pay an open bill.");
}

/** What people may do on Stripe's page about their plan. Kept here, so that it's what our terms say. */
const PORTAL = {
  invoice_history: { enabled: true },
  payment_method_update: { enabled: true },
  customer_update: { enabled: true, allowed_updates: ["email", "name", "address", "tax_id"] },
  subscription_cancel: { enabled: true, mode: "at_period_end" },
  subscription_update: { enabled: false },
} satisfies Stripe.BillingPortal.ConfigurationCreateParams.Features;
const PORTAL_VERSION = "miso-1";

/** Stripe's page for cancelling, another card and the bills so far. */
export async function managePage(user: SessionUser): Promise<string> {
  open();
  const [row] = await db.select().from(billing).where(eq(billing.userId, user.id));
  if (!row) throw badRequest("You haven't paid for anything yet");
  try {
    const client = await stripe();
    const known = (await client.billingPortal.configurations.list({ active: true, limit: 100 })).data.find((c) => c.metadata?.miso === PORTAL_VERSION);
    const configuration =
      known ??
      (await client.billingPortal.configurations.create({
        features: PORTAL,
        business_profile: { privacy_policy_url: `${config.APP_URL}/privacy`, terms_of_service_url: `${config.APP_URL}/terms` },
        metadata: { miso: PORTAL_VERSION },
      }));
    return (await client.billingPortal.sessions.create({ customer: row.customerId, configuration: configuration.id, return_url: `${config.APP_URL}${PAGE}&paid=1` })).url;
  } catch (e) {
    throw unreachable(e);
  }
}

/** Reads a message that says it's from Stripe. Throws when its signature is wrong. */
export async function fromStripe(raw: Buffer, signature: string): Promise<Stripe.Event> {
  open();
  const client = await stripe();
  try {
    return client.webhooks.constructEvent(raw, signature, config.STRIPE_WEBHOOK_SECRET!);
  } catch {
    throw badRequest("This doesn't come from Stripe");
  }
}

/** Something happened with somebody's payments. If this throws, Stripe tells us again later. */
export async function stripeSays(event: Stripe.Event) {
  const about = event.data.object as { object: string; id?: string; customer?: string | { id: string } | null };
  const customer = about.object === "customer" ? (about.id ?? null) : idOf(about.customer);
  if (!customer) return;
  const [row] = await db.select({ userId: billing.userId }).from(billing).where(eq(billing.customerId, customer));
  if (row) await syncPlan(row.userId);
  else if (event.type === "checkout.session.completed" || event.type === "invoice.paid") {
    logger.error("somebody paid and we don't know who", { customer });
    await alertAdmins("payment_unknown", "A payment belongs to nobody", `Stripe took a payment from ${customer}, and no account here has that number. Look it up at Stripe, and cancel and refund it if the account is gone.`);
  }
}

/** Ask Stripe about everybody whose payments may have changed without us hearing of it. */
export async function checkPayments(now = new Date()) {
  const due = await db
    .select({ userId: billing.userId })
    .from(billing)
    .where(
      or(
        and(inArray(billing.status, LIVE), or(lt(billing.periodEnd, new Date(now.getTime() - HOUR)), lt(billing.endsAt, now), isNotNull(billing.pastDueSince))),
        and(or(isNull(billing.status), sql`${billing.status} not in ('active', 'trialing', 'past_due')`), gt(billing.checkoutAt, new Date(now.getTime() - 2 * DAY))),
      ),
    );
  let failed = 0;
  await mapLimit(due, 3, async ({ userId }) => {
    await syncPlan(userId, now).catch((e) => {
      failed++;
      logger.warn("couldn't ask Stripe about a plan", { user: userId, error: String(e) });
    });
  });
  return { checked: due.length, failed };
}

/** The account goes away. Whatever still costs them money ends now, or the account stays until it can. */
export async function stopPaying(userId: string) {
  const [row] = await db.select().from(billing).where(eq(billing.userId, userId));
  if (!row || (!config.STRIPE_SECRET_KEY && !LIVE.includes(row.status ?? ""))) return;
  try {
    const client = await stripe();
    await alone(userId, async () => {
      for (const s of (await client.checkout.sessions.list({ customer: row.customerId, status: "open", limit: 100 })).data) await client.checkout.sessions.expire(s.id);
      for (const s of await subscriptionsOf(row.customerId)) if (rank(s) < RANK.length) await client.subscriptions.cancel(s.id);
    });
  } catch (e) {
    logger.error("couldn't end a plan at Stripe", { user: userId, error: String(e) });
    throw new HttpError(503, "We couldn't end your Pro plan just now, so your account is still here and nothing was deleted. Try again in a minute.");
  }
}
