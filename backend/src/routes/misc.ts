import { PLAN_LIMITS, PLANS } from "shared";
import { desc, eq, sql } from "drizzle-orm";
import { Router } from "express";
import { z } from "zod";
import { me } from "../lib/auth";
import { config } from "../config";
import { db, schema } from "db";
import { badRequest, forbidden } from "../lib/errors";
import { aiAdvice, analyticsOverview, weeklyReport } from "../services/analytics";
import { isPushService } from "../services/notify";
import { backToTrial, usageSummary } from "../services/usage";

// ---------------------------------------------------------------- analytics
export const analyticsRouter = Router();
analyticsRouter.get("/overview", async (req, res) => {
  const { days } = z.object({ days: z.coerce.number().min(1).max(365).default(90) }).parse(req.query);
  res.json(await analyticsOverview(me(req).id, days));
});
analyticsRouter.get("/advice", async (req, res) => {
  res.json({ suggestions: await aiAdvice(me(req)) });
});
/** Looking at it sends nothing; asking for it does. */
analyticsRouter.get("/weekly-report", async (req, res) => {
  res.json({ report: await weeklyReport(me(req).id, { send: false }) });
});
analyticsRouter.post("/weekly-report", async (req, res) => {
  res.json({ report: await weeklyReport(me(req).id) });
});

// ---------------------------------------------------------------- notifications
export const notificationsRouter = Router();
notificationsRouter.get("/", async (req, res) => {
  const rows = await db.select().from(schema.notifications).where(eq(schema.notifications.userId, me(req).id)).orderBy(desc(schema.notifications.createdAt)).limit(50);
  res.json({ items: rows, unread: rows.filter((r) => !r.read).length });
});
notificationsRouter.post("/read-all", async (req, res) => {
  await db.update(schema.notifications).set({ read: true }).where(eq(schema.notifications.userId, me(req).id));
  res.json({ ok: true });
});
notificationsRouter.get("/vapid", (_req, res) => res.json({ publicKey: config.VAPID_PUBLIC_KEY ?? null }));

notificationsRouter.post("/push-subscribe", async (req, res) => {
  const user = me(req);
  const sub = z.object({ endpoint: z.url({ protocol: /^https$/ }).max(2000), keys: z.object({ p256dh: z.string().max(200), auth: z.string().max(100) }) }).parse(req.body);
  if (!isPushService(sub.endpoint)) throw badRequest("That isn't a browser's push service");
  const others = user.pushSubscriptions.filter((s) => (s as { endpoint: string }).endpoint !== sub.endpoint);
  // A browser shows one account's notifications: those of whoever turned them on last
  const { users } = schema;
  await db
    .update(users)
    .set({ pushSubscriptions: sql`coalesce((select jsonb_agg(s) from jsonb_array_elements(${users.pushSubscriptions}) s where s ->> 'endpoint' <> ${sub.endpoint}), '[]'::jsonb)` })
    .where(sql`${users.pushSubscriptions} @> ${JSON.stringify([{ endpoint: sub.endpoint }])}::jsonb`);
  await db.update(users).set({ pushSubscriptions: [...others, sub].slice(-10) }).where(eq(users.id, user.id));
  res.status(201).json({ ok: true });
});
notificationsRouter.put("/prefs", async (req, res) => {
  const body = z.object({ push: z.boolean(), whatsapp: z.boolean(), email: z.boolean(), phone: z.string().max(40).optional() }).parse(req.body);
  const { phone, ...prefs } = body;
  const number = phone?.replace(/[\s().-]/g, "");
  if (prefs.whatsapp && !/^\+[1-9]\d{6,14}$/.test(number ?? me(req).phone ?? "")) throw badRequest("Enter your number with the country code for WhatsApp, like +91 98765 43210");
  await db.update(schema.users).set({ notificationPrefs: prefs, ...(number !== undefined ? { phone: number || null } : {}) }).where(eq(schema.users.id, me(req).id));
  res.json({ ok: true });
});

// ---------------------------------------------------------------- billing / plans
export const billingRouter = Router();
billingRouter.get("/", async (req, res) => {
  const user = me(req);
  res.json({ plan: user.plan, plans: PLANS.filter((p) => p !== "local").map((p) => ({ id: p, ...PLAN_LIMITS[p] })), usage: await usageSummary(user) });
});
/**
 * Plan switch. In production, wire this to Stripe Checkout + webhooks; here it flips the plan directly
 * outside production so every feature can be tried.
 */
billingRouter.post("/plan", async (req, res) => {
  const user = me(req);
  const { plan } = z.object({ plan: z.enum(["trial", "pro"]) }).parse(req.body);
  if (config.NODE_ENV === "production") throw forbidden("Plan changes go through checkout in production");
  if (user.plan === "college") throw badRequest("Your plan is managed by your college");
  if (plan === "trial" && user.plan !== "trial") await backToTrial(user.id);
  if (plan === "pro") await db.update(schema.users).set({ plan }).where(eq(schema.users.id, user.id));
  res.json({ plan });
});
