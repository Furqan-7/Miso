import { PLAN_LIMITS, type Plan, type PlanLimits } from "shared";
import { and, eq, sql } from "drizzle-orm";
import { db, schema } from "db";
import { HttpError, paymentRequired } from "../lib/errors";
import type { Conn } from "./applications";
import { notifyOnce } from "./notify";

export type Metric = "sends" | "ai_drafts" | "verifications" | "ai_actions" | "discoveries";
export type PlanUser = { id: string; plan: Plan };
type Per = "day" | "month" | "ever";

const METRICS: Record<Metric, { per: (l: PlanLimits) => Per; label: string; limit: (l: PlanLimits) => number }> = {
  sends: { per: () => "day", label: "sends", limit: (l) => l.dailySends },
  ai_drafts: { per: (l) => l.aiPer, label: "AI emails", limit: (l) => l.aiEmails },
  verifications: { per: () => "month", label: "address checks", limit: (l) => l.emailVerificationsPerMonth },
  ai_actions: { per: (l) => l.aiPer, label: "other AI jobs", limit: (l) => l.aiActions },
  discoveries: { per: () => "day", label: "job searches", limit: (l) => l.discoveriesPerDay },
};
const limitFor = (plan: Plan, metric: Metric) => METRICS[metric].limit(PLAN_LIMITS[plan]);
const perOf = (plan: Plan, metric: Metric) => METRICS[metric].per(PLAN_LIMITS[plan]);

const key = (per: Per, d = new Date()) => (per === "ever" ? "ever" : d.toISOString().slice(0, per === "day" ? 10 : 7));
const { usageCounters: u } = schema;
const row = [u.userId, u.period, u.metric];

/** An email went out. For the usage page only: what may still go out is counted from the emails themselves. */
export async function countSend(userId: string, at: Date) {
  await db.insert(u).values({ userId, period: key("day", at), metric: "sends", count: 1 }).onConflictDoUpdate({ target: row, set: { count: sql`${u.count} + 1` } });
}

function limitReached(plan: Plan, metric: Metric) {
  const { label } = METRICS[metric];
  const [limit, per] = [limitFor(plan, metric), perOf(plan, metric)];
  if (per === "ever") return paymentRequired(`Your trial's ${limit} ${label} are used up. Pro has ${limitFor("pro", metric)} a month.`);
  if (plan === "trial") return paymentRequired(`The trial allows ${limit} ${label} a ${per}. Upgrade to Pro for more.`);
  return paymentRequired(`Your ${PLAN_LIMITS[plan].label} plan allows ${limit} ${label} a ${per}. It starts again ${per === "day" ? "tomorrow" : "next month"}.`);
}

/** Take from the plan's quota before doing the work. Several requests at once can't go over it. Throws 402 when it's used up. */
export async function spendQuota(user: PlanUser, metric: Metric, by = 1) {
  const limit = limitFor(user.plan, metric);
  if (by > limit) throw limitReached(user.plan, metric);
  const [taken] = await db
    .insert(u)
    .values({ userId: user.id, period: key(perOf(user.plan, metric)), metric, count: by })
    .onConflictDoUpdate({ target: row, set: { count: sql`${u.count} + ${by}` }, setWhere: sql`${u.count} + ${by} <= ${limit}` })
    .returning({ count: u.count });
  if (!taken) throw limitReached(user.plan, metric);
}

/** For work that has another way when the quota is used up. False = take that way. */
export const trySpend = (user: PlanUser, metric: Metric): Promise<boolean> =>
  spendQuota(user, metric).then(
    () => true,
    (e) => {
      if (e instanceof HttpError && e.status === 402) return false;
      throw e;
    },
  );

/** Said once: from here on, follow-ups come from templates. */
export async function tellUsedUp(user: PlanUser) {
  const { aiEmails, aiPer } = PLAN_LIMITS[user.plan];
  const [title, body] =
    aiPer === "ever"
      ? [`Your trial's ${aiEmails} AI emails are used up`, `Follow-ups now come from templates and wait for your OK. Pro has ${PLAN_LIMITS.pro.aiEmails} AI emails a month.`]
      : [`This month's ${aiEmails} AI emails are used up`, "Follow-ups come from templates and wait for your OK until next month."];
  await notifyOnce(user.id, { type: "ai_used_up", title, body, link: "/settings?tab=plan" }, 30 * 24, false);
}

/** It wasn't needed after all, for example because the AI didn't answer. */
export async function giveBack(user: PlanUser, metric: Metric) {
  await db
    .update(u)
    .set({ count: sql`greatest(0, ${u.count} - 1)` })
    .where(and(eq(u.userId, user.id), eq(u.period, key(perOf(user.plan, metric))), eq(u.metric, metric)));
}

export async function usageSummary(user: PlanUser) {
  const used = await db.select().from(u).where(eq(u.userId, user.id));
  return Object.fromEntries(
    (Object.keys(METRICS) as Metric[]).map((metric) => {
      const per = perOf(user.plan, metric);
      return [metric, { used: used.find((r) => r.metric === metric && r.period === key(per))?.count ?? 0, limit: limitFor(user.plan, metric), period: per }];
    }),
  );
}

/** A paid plan is over. They know Miso by now, so the trial that comes back has no AI left to try. */
export async function backToTrial(userId: string, q: Conn = db) {
  await q.update(schema.users).set({ plan: "trial" }).where(eq(schema.users.id, userId));
  const used = (["ai_drafts", "ai_actions"] as const).map((metric) => ({ userId, period: "ever", metric, count: limitFor("trial", metric) }));
  await q.insert(u).values(used).onConflictDoUpdate({ target: row, set: { count: sql`greatest(${u.count}, excluded.count)` } });
}
