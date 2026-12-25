import { PLAN_LIMITS, type Plan } from "shared";
import { and, eq, sql } from "drizzle-orm";
import { db, schema } from "db";
import { paymentRequired } from "../lib/errors";

export type Metric = "sends" | "ai_drafts" | "verifications" | "ai_actions" | "discoveries";
export type PlanUser = { id: string; plan: Plan };

export const dayKey = (d = new Date()) => d.toISOString().slice(0, 10);
export const monthKey = (d = new Date()) => d.toISOString().slice(0, 7);

const METRICS: Record<Metric, { per: "day" | "month"; label: string; limit: (l: (typeof PLAN_LIMITS)[Plan]) => number }> = {
  sends: { per: "day", label: "sends", limit: (l) => l.dailySends },
  ai_drafts: { per: "month", label: "AI drafts", limit: (l) => l.monthlyAiDrafts },
  verifications: { per: "month", label: "address checks", limit: (l) => l.emailVerificationsPerMonth },
  ai_actions: { per: "day", label: "AI actions", limit: (l) => l.aiActionsPerDay },
  discoveries: { per: "day", label: "job searches", limit: (l) => l.discoveriesPerDay },
};

const periodFor = (metric: Metric, d = new Date()) => (METRICS[metric].per === "day" ? dayKey(d) : monthKey(d));
export const limitFor = (plan: Plan, metric: Metric) => METRICS[metric].limit(PLAN_LIMITS[plan]);

export async function getUsage(userId: string, metric: Metric, d = new Date()): Promise<number> {
  const [row] = await db
    .select({ count: schema.usageCounters.count })
    .from(schema.usageCounters)
    .where(and(eq(schema.usageCounters.userId, userId), eq(schema.usageCounters.period, periodFor(metric, d)), eq(schema.usageCounters.metric, metric)));
  return row?.count ?? 0;
}

/** Count something. A negative `by` gives it back. */
export async function incrementUsage(userId: string, metric: Metric, by = 1, d = new Date()) {
  await db
    .insert(schema.usageCounters)
    .values({ userId, period: periodFor(metric, d), metric, count: Math.max(0, by) })
    .onConflictDoUpdate({
      target: [schema.usageCounters.userId, schema.usageCounters.period, schema.usageCounters.metric],
      set: { count: sql`greatest(0, ${schema.usageCounters.count} + ${by})` },
    });
}

function limitReached(plan: Plan, metric: Metric) {
  const m = METRICS[metric];
  return paymentRequired(`Your ${PLAN_LIMITS[plan].label} plan allows ${limitFor(plan, metric)} ${m.label} per ${m.per}. ${plan === "free" ? "Upgrade to Pro for more." : `It starts again ${m.per === "day" ? "tomorrow" : "next month"}.`}`);
}

/** Take from the plan's quota before doing the work. Several requests at once can't go over it. Throws 402 when it's used up. */
export async function spendQuota(user: PlanUser, metric: Metric, by = 1) {
  const limit = limitFor(user.plan, metric);
  if (by > limit) throw limitReached(user.plan, metric);
  const [row] = await db
    .insert(schema.usageCounters)
    .values({ userId: user.id, period: periodFor(metric), metric, count: by })
    .onConflictDoUpdate({
      target: [schema.usageCounters.userId, schema.usageCounters.period, schema.usageCounters.metric],
      set: { count: sql`${schema.usageCounters.count} + ${by}` },
      setWhere: sql`${schema.usageCounters.count} + ${by} <= ${limit}`,
    })
    .returning({ count: schema.usageCounters.count });
  if (!row) throw limitReached(user.plan, metric);
}

/** Throws 402 when the plan's quota for this metric is used up. */
export async function assertQuota(user: PlanUser, metric: Metric, needed = 1) {
  if ((await getUsage(user.id, metric)) + needed > limitFor(user.plan, metric)) throw limitReached(user.plan, metric);
}

export async function usageSummary(user: PlanUser) {
  const out: Record<string, { used: number; limit: number; period: string }> = {};
  for (const m of Object.keys(METRICS) as Metric[]) out[m] = { used: await getUsage(user.id, m), limit: limitFor(user.plan, m), period: METRICS[m].per };
  return out;
}
