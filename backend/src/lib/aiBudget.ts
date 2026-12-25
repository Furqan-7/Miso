import { PLAN_LIMITS } from "shared";
import { and, eq, gte, sql, type SQL } from "drizzle-orm";
import { isLocal } from "../config";
import { db, schema } from "db";
import { aiPrice, dailyAiLimit, tellOwner } from "../services/aiSettings";
import { actor } from "./actor";
import type { Connection } from "./ai";
import { logger } from "./logger";

const { aiUsage: u } = schema;
const usd = (n: number) => `$${n.toFixed(2)}`;

/** A server counts days in UTC. A laptop has a day of its own. */
const today = () => (isLocal() ? new Date().toLocaleDateString("en-CA") : new Date().toISOString().slice(0, 10));

/** Dollars spent on AI, on the days `when` picks, by everybody or by one person. */
async function spent(when: SQL | undefined, who?: string): Promise<number> {
  const [r] = await db.select({ micros: sql<number>`coalesce(sum(${u.costMicros}), 0)::float8` }).from(u).where(and(when, who ? eq(u.scope, who) : undefined));
  return r.micros / 1e6;
}

/** Dollars spent on AI since midnight, by everybody on this Miso. */
export const aiSpentToday = () => spent(eq(u.day, today()));

/** One person's AI against the stop of their plan. */
async function withinOwnStop(): Promise<boolean> {
  const id = actor();
  if (!id || isLocal()) return true;
  const [user] = await db.select({ plan: schema.users.plan }).from(schema.users).where(eq(schema.users.id, id));
  if (!user) return true;
  const { aiCostStopUsd, aiPer } = PLAN_LIMITS[user.plan];
  return (await spent(aiPer === "month" ? gte(u.day, `${today().slice(0, 7)}-01`) : undefined, id)) < aiCostStopUsd;
}

/** False once the day's budget is gone, or one person's stop is reached; callers then use their fallback, which never sends anything by itself. */
export async function withinAiBudget(): Promise<boolean> {
  const limit = await dailyAiLimit();
  return (!limit || (await aiSpentToday()) < limit) && (await withinOwnStop());
}

/** Count what a call cost. An estimate: a substitute model can cost a little more. */
export async function recordAiUse({ input, output }: { input: number; output: number }, to: Pick<Connection, "provider" | "model">) {
  const price = aiPrice(to);
  const costMicros = input * price.input + output * price.output; // dollars per million tokens = millionths of a dollar per token
  await db
    .insert(u)
    .values({ day: today(), scope: actor() ?? "system", calls: 1, inputTokens: input, outputTokens: output, costMicros })
    .onConflictDoUpdate({ target: [u.day, u.scope], set: { calls: sql`${u.calls} + 1`, inputTokens: sql`${u.inputTokens} + ${input}`, outputTokens: sql`${u.outputTokens} + ${output}`, costMicros: sql`${u.costMicros} + ${costMicros}` } });
  await warnAt(costMicros / 1e6);
}

/** One warning at 80% and one when it's used up. */
async function warnAt(added: number) {
  const limit = await dailyAiLimit();
  if (!limit) return;
  const now = await aiSpentToday();
  const crossed = [1, 0.8].find((part) => now >= limit * part && now - added < limit * part);
  if (!crossed) return;
  const out = crossed === 1;
  const title = out ? `AI is paused: today's $${limit} is used up` : `AI spending reached 80% of today's $${limit}`;
  logger.warn(title, { spent: now });
  const goOn = isLocal() ? "New emails come from templates and wait for approval until tomorrow. Raise the limit in Settings to go on now." : "New drafts use templates and wait for approval until midnight UTC. Raise AI_DAILY_BUDGET_USD to go on now.";
  await tellOwner({ type: out ? "ai_budget_out" : "ai_budget", title, body: out ? goOn : `${usd(now)} so far. When it runs out, new drafts use templates and wait for approval.` });
}
