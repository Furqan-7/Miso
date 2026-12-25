import { and, desc, eq, gte, inArray, isNull, sql } from "drizzle-orm";
import { Router } from "express";
import { z } from "zod";
import { config } from "../config";
import { db, schema } from "db";
import { me, requireAdmin } from "../lib/auth";
import { badRequest, notFound } from "../lib/errors";
import { notify } from "../services/notify";
import { heartbeats, sendingSwitch, setSendingSwitch, workerState } from "../services/platform";

/** For the people who run this Miso (ADMIN_EMAILS). Everybody else gets "not found". */
export const adminRouter = Router();
adminRouter.use(requireAdmin);

adminRouter.get("/overview", async (_req, res) => {
  const { aiUsage, users, organizations, messages } = schema;
  const day = (ago: number) => new Date(Date.now() - ago * 86_400_000).toISOString().slice(0, 10);
  const n = sql<number>`count(*)::int`;
  const dollars = sql<number>`(sum(${aiUsage.costMicros}) / 1000000)::float8`;
  const [days, byUser, pending, sends, [people]] = await Promise.all([
    db.select({ day: aiUsage.day, dollars, calls: sql<number>`sum(${aiUsage.calls})::int` }).from(aiUsage).where(gte(aiUsage.day, day(13))).groupBy(aiUsage.day).orderBy(aiUsage.day),
    db.select({ scope: aiUsage.scope, email: users.email, dollars, calls: sql<number>`sum(${aiUsage.calls})::int` }).from(aiUsage).leftJoin(users, sql`${users.id}::text = ${aiUsage.scope}`).where(eq(aiUsage.day, day(0))).groupBy(aiUsage.scope, users.email).orderBy(desc(sql`sum(${aiUsage.costMicros})`)).limit(10),
    db.select({ id: organizations.id, name: organizations.name, seats: organizations.seats, createdAt: organizations.createdAt, by: users.email }).from(organizations).leftJoin(users, eq(users.id, organizations.requestedByUserId)).where(isNull(organizations.approvedAt)).orderBy(organizations.createdAt),
    db.select({ status: messages.status, n }).from(messages).where(and(inArray(messages.status, ["sent", "bounced", "failed", "held"]), gte(sql`coalesce(${messages.sentAt}, ${messages.claimedAt}, ${messages.scheduledAt})`, sql`now() - interval '24 hours'`))).groupBy(messages.status),
    db.select({ total: n, week: sql<number>`count(*) filter (where ${users.createdAt} > now() - interval '7 days')::int` }).from(users),
  ]);
  res.json({
    sending: await sendingSwitch(),
    ai: { budget: config.AI_DAILY_BUDGET_USD, today: days.find((d) => d.day === day(0))?.dollars ?? 0, days, byUser },
    worker: { ...(await workerState()), tasks: await heartbeats() },
    organizations: pending,
    last24h: Object.fromEntries(sends.map((s) => [s.status, s.n])),
    users: people,
    mail: Boolean(config.RESEND_API_KEY),
  });
});

/** The one switch that stops every email on the platform. */
adminRouter.post("/sending", async (req, res) => {
  const { off, reason } = z.object({ off: z.boolean(), reason: z.string().trim().max(300).default("") }).parse(req.body);
  if (off && !reason) throw badRequest("Say why, so users know what's going on");
  await setSendingSwitch({ off, reason, by: me(req).email });
  res.json({ sending: await sendingSwitch() });
});

adminRouter.post("/orgs/:id/approve", async (req, res) => {
  const { organizations, users } = schema;
  const org = await db.transaction(async (tx) => {
    const [org] = await tx.update(organizations).set({ approvedAt: new Date() }).where(and(eq(organizations.id, req.params.id), isNull(organizations.approvedAt))).returning();
    if (!org) throw notFound("That request was already handled");
    await tx.update(users).set({ plan: "college" }).where(and(eq(users.orgId, org.id), eq(users.plan, "trial")));
    return org;
  });
  if (org.requestedByUserId) await notify(org.requestedByUserId, { type: "org", title: `${org.name} is approved`, body: `Everyone who joins gets the college plan, up to ${org.seats} people.`, link: "/org" });
  res.json({ ok: true });
});

adminRouter.post("/orgs/:id/decline", async (req, res) => {
  const { organizations, users } = schema;
  const org = await db.transaction(async (tx) => {
    const [org] = await tx.select().from(organizations).where(and(eq(organizations.id, req.params.id), isNull(organizations.approvedAt))).for("update");
    if (!org) throw notFound("That request was already handled");
    await tx.update(users).set({ orgId: null, orgRole: null }).where(eq(users.orgId, org.id));
    await tx.delete(organizations).where(eq(organizations.id, org.id));
    return org;
  });
  if (org.requestedByUserId) await notify(org.requestedByUserId, { type: "org", title: `We couldn't approve ${org.name}`, body: "Write to us if you think that's a mistake.", link: "/settings" }).catch(() => undefined);
  res.json({ ok: true });
});
