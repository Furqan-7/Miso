import { PLAN_LIMITS, PLANS } from "shared";
import { eq } from "drizzle-orm";
import { Router, type Request, type Response } from "express";
import { z } from "zod";
import { db, schema } from "db";
import { config, takesPayments } from "../config";
import { me } from "../lib/auth";
import { badRequest, forbidden } from "../lib/errors";
import { limit } from "../lib/rateLimit";
import { checkoutPage, fromStripe, managePage, paymentState, stripeSays, syncPlan } from "../services/billing";
import { backToTrial, usageSummary } from "../services/usage";

export const billingRouter = Router();

/** Somebody trying things out on their own copy, where nobody can pay. */
const freeSwitch = () => config.NODE_ENV !== "production" && !takesPayments();

billingRouter.get("/", async (req, res) => {
  const user = me(req);
  res.json({
    plan: user.plan,
    plans: PLANS.filter((p) => p !== "local").map((p) => ({ id: p, ...PLAN_LIMITS[p] })),
    usage: await usageSummary(user),
    payments: takesPayments(),
    freeSwitch: freeSwitch(),
    subscription: await paymentState(user.id),
  });
});

const often = (userId: string) => limit("billing", userId, 20, 3_600_000);

billingRouter.post("/checkout", async (req, res) => {
  const user = me(req);
  await often(user.id);
  res.json({ url: await checkoutPage(user) });
});
billingRouter.post("/manage", async (req, res) => {
  const user = me(req);
  await often(user.id);
  res.json({ url: await managePage(user) });
});
/** Back from Stripe's page: don't wait for its message. */
billingRouter.post("/refresh", async (req, res) => {
  const user = me(req);
  await limit("billing-refresh", user.id, 60, 3_600_000);
  if (takesPayments()) await syncPlan(user.id);
  res.json({ ok: true });
});

/** Changes the plan without paying, to try things out. Never on a server for real people. */
billingRouter.post("/plan", async (req, res) => {
  const user = me(req);
  const { plan } = z.object({ plan: z.enum(["trial", "pro"]) }).parse(req.body);
  if (!freeSwitch()) throw forbidden("Plans change through the payment page");
  if (user.plan === "college") throw badRequest("Your plan is managed by your college");
  if (plan === "trial" && user.plan !== "trial") await backToTrial(user.id);
  if (plan === "pro") await db.update(schema.users).set({ plan }).where(eq(schema.users.id, user.id));
  res.json({ plan });
});

export type RawRequest = Request & { raw?: Buffer };

export async function stripeWebhook(req: RawRequest, res: Response) {
  await stripeSays(await fromStripe(req.raw ?? Buffer.alloc(0), req.get("stripe-signature") ?? ""));
  res.json({ received: true });
}
