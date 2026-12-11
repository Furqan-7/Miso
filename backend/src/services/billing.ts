import { eq } from "drizzle-orm";
import Stripe from "stripe";
import { db, schema } from "db";
import { config, stripeEnabled } from "../config";
import { badRequest } from "../lib/errors";
import { logger } from "../lib/logger";
import { notify } from "./notify";

type UserRow = typeof schema.users.$inferSelect;

let client: Stripe | null = null;
export function stripe(): Stripe {
  if (!config.STRIPE_SECRET_KEY) throw badRequest("Billing isn't configured (set STRIPE_SECRET_KEY and STRIPE_PRICE_PRO)");
  client ??= new Stripe(config.STRIPE_SECRET_KEY, { maxNetworkRetries: 2, appInfo: { name: "JobPilot" } });
  return client;
}

async function ensureCustomer(user: UserRow): Promise<string> {
  if (user.stripeCustomerId) return user.stripeCustomerId;
  const customer = await stripe().customers.create({ email: user.email, name: user.name, metadata: { userId: user.id } }, { idempotencyKey: `customer-${user.id}` });
  await db.update(schema.users).set({ stripeCustomerId: customer.id }).where(eq(schema.users.id, user.id));
  return customer.id;
}

/** Hosted Stripe Checkout for the Pro subscription. */
export async function createCheckoutSession(user: UserRow): Promise<string> {
  if (!stripeEnabled()) throw badRequest("Billing isn't configured (set STRIPE_SECRET_KEY and STRIPE_PRICE_PRO)");
  if (user.plan === "college") throw badRequest("Your plan is managed by your college");
  if (user.plan === "pro" && user.stripeSubscriptionId) throw badRequest("You're already on Pro. Manage it from the billing portal.");
  const session = await stripe().checkout.sessions.create({
    mode: "subscription",
    customer: await ensureCustomer(user),
    client_reference_id: user.id,
    line_items: [{ price: config.STRIPE_PRICE_PRO!, quantity: 1 }],
    subscription_data: { metadata: { userId: user.id } },
    allow_promotion_codes: true,
    success_url: `${config.APP_URL}/settings?tab=plan&billing=success`,
    cancel_url: `${config.APP_URL}/settings?tab=plan&billing=cancelled`,
  });
  if (!session.url) throw new Error("Stripe returned no checkout URL");
  return session.url;
}

/** Stripe's customer portal: change card, see invoices, cancel. */
export async function createPortalSession(user: UserRow): Promise<string> {
  if (!user.stripeCustomerId) throw badRequest("No billing account yet. Upgrade first.");
  const session = await stripe().billingPortal.sessions.create({ customer: user.stripeCustomerId, return_url: `${config.APP_URL}/settings?tab=plan` });
  return session.url;
}

export async function cancelSubscriptionNow(subscriptionId: string) {
  if (!config.STRIPE_SECRET_KEY || config.OFFLINE) return;
  await stripe().subscriptions.cancel(subscriptionId);
}

const PAID = new Set<Stripe.Subscription.Status>(["active", "trialing", "past_due"]);

/** Make the user's plan match a subscription. Safe to call with any event order: it just copies state. */
export async function syncSubscription(sub: Stripe.Subscription): Promise<void> {
  const customerId = typeof sub.customer === "string" ? sub.customer : sub.customer.id;
  let [user] = await db.select().from(schema.users).where(eq(schema.users.stripeCustomerId, customerId));
  if (!user && sub.metadata?.userId) {
    [user] = await db.select().from(schema.users).where(eq(schema.users.id, sub.metadata.userId));
    if (user) await db.update(schema.users).set({ stripeCustomerId: customerId }).where(eq(schema.users.id, user.id));
  }
  if (!user) {
    logger.warn("stripe subscription for unknown customer", { customerId, subscription: sub.id });
    return;
  }
  // A different, older subscription ending must not downgrade someone who re-subscribed.
  if (user.stripeSubscriptionId && user.stripeSubscriptionId !== sub.id && !PAID.has(sub.status)) return;
  const paid = PAID.has(sub.status);
  const periodEnd = sub.items?.data?.[0]?.current_period_end;
  await db
    .update(schema.users)
    .set({
      stripeSubscriptionId: paid ? sub.id : null,
      subscriptionStatus: sub.status,
      currentPeriodEnd: periodEnd ? new Date(periodEnd * 1000) : null,
      // College seats are managed by the institution; never touch them from Stripe.
      ...(user.plan === "college" ? {} : { plan: paid ? "pro" : "free" }),
    })
    .where(eq(schema.users.id, user.id));
  if (user.plan !== "college" && paid !== (user.plan === "pro")) {
    await notify(user.id, paid
      ? { type: "billing", title: "You're on Pro", body: "Autopilot, bulk campaigns, A/B tests and higher limits are on.", link: "/settings?tab=plan" }
      : { type: "billing", title: "Your Pro plan has ended", body: "You're back on Free. Upgrade any time to turn Pro features back on.", link: "/settings?tab=plan" });
  }
}

async function subscriptionFrom(event: Stripe.Event, id: string, payload?: Stripe.Subscription): Promise<Stripe.Subscription> {
  // Re-read the latest state when we can, so late or out-of-order events can't apply stale data.
  if (!config.OFFLINE && config.STRIPE_SECRET_KEY) return stripe().subscriptions.retrieve(id);
  if (payload) return payload;
  throw new Error(`cannot load subscription ${id} for ${event.type}`);
}

/** Verify and handle one webhook delivery. Returns false when the event was already handled. */
export async function handleStripeWebhook(rawBody: Buffer, signatureHeader: string | undefined): Promise<boolean> {
  if (!config.STRIPE_WEBHOOK_SECRET) throw badRequest("Stripe webhooks aren't configured (set STRIPE_WEBHOOK_SECRET)");
  if (!signatureHeader) throw badRequest("Missing stripe-signature header");
  let event: Stripe.Event;
  try {
    event = await new Stripe(config.STRIPE_SECRET_KEY ?? "sk_unused").webhooks.constructEventAsync(rawBody, signatureHeader, config.STRIPE_WEBHOOK_SECRET);
  } catch (e) {
    throw badRequest(`Invalid Stripe signature: ${e instanceof Error ? e.message : String(e)}`);
  }
  const [seen] = await db.select().from(schema.stripeEvents).where(eq(schema.stripeEvents.id, event.id));
  if (seen) return false;

  switch (event.type) {
    case "checkout.session.completed": {
      const s = event.data.object;
      if (s.mode === "subscription" && s.subscription) {
        const customerId = typeof s.customer === "string" ? s.customer : s.customer?.id;
        if (s.client_reference_id && customerId) await db.update(schema.users).set({ stripeCustomerId: customerId }).where(eq(schema.users.id, s.client_reference_id));
        const subId = typeof s.subscription === "string" ? s.subscription : s.subscription.id;
        await syncSubscription(await subscriptionFrom(event, subId, typeof s.subscription === "string" ? undefined : s.subscription));
      }
      break;
    }
    case "customer.subscription.created":
    case "customer.subscription.updated":
    case "customer.subscription.deleted":
    case "customer.subscription.paused":
    case "customer.subscription.resumed": {
      const sub = event.data.object;
      await syncSubscription(event.type === "customer.subscription.deleted" ? sub : await subscriptionFrom(event, sub.id, sub));
      break;
    }
    case "invoice.payment_failed": {
      const inv = event.data.object;
      const customerId = typeof inv.customer === "string" ? inv.customer : inv.customer?.id;
      const [user] = customerId ? await db.select().from(schema.users).where(eq(schema.users.stripeCustomerId, customerId)) : [];
      if (user) await notify(user.id, { type: "billing", title: "Payment failed", body: "We couldn't charge your card for Pro. Update it in the billing portal to keep Pro.", link: "/settings?tab=plan" });
      break;
    }
    default:
      break;
  }
  await db.insert(schema.stripeEvents).values({ id: event.id, type: event.type }).onConflictDoNothing();
  return true;
}
