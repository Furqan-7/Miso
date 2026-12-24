import type Anthropic from "@anthropic-ai/sdk";
import { eq, sql } from "drizzle-orm";
import { config } from "../config";
import { db, schema } from "db";
import { alertAdmins } from "../services/alerts";
import { actor } from "./actor";
import { logger } from "./logger";

const today = () => new Date().toISOString().slice(0, 10);

/** Dollars spent on AI since midnight UTC, on the whole platform. */
export async function aiSpentToday(): Promise<number> {
  const [r] = await db.select({ micros: sql<number>`coalesce(sum(${schema.aiUsage.costMicros}), 0)::float8` }).from(schema.aiUsage).where(eq(schema.aiUsage.day, today()));
  return r.micros / 1e6;
}

/** False once the day's budget is gone; callers then use their fallback, which never sends anything by itself. */
export async function withinAiBudget(): Promise<boolean> {
  return !config.AI_DAILY_BUDGET_USD || (await aiSpentToday()) < config.AI_DAILY_BUDGET_USD;
}

/** Everything the call used, also what a first model wrote before a second one took over. An estimate: a substitute model can cost a little more. */
export function tokensOf(usage: Anthropic.Beta.BetaUsage): { input: number; output: number } {
  const parts = usage.iterations?.length ? usage.iterations : [usage];
  let [input, output] = [0, 0];
  for (const p of parts) {
    input += p.input_tokens + (p.cache_creation_input_tokens ?? 0) + (p.cache_read_input_tokens ?? 0);
    output += p.output_tokens;
  }
  return { input, output };
}

export async function recordAiUse(usage: Anthropic.Beta.BetaUsage) {
  const { input, output } = tokensOf(usage);
  const costMicros = input * config.AI_PRICE_INPUT + output * config.AI_PRICE_OUTPUT; // dollars per million tokens = millionths of a dollar per token
  const { aiUsage: u } = schema;
  await db
    .insert(u)
    .values({ day: today(), scope: actor() ?? "system", calls: 1, inputTokens: input, outputTokens: output, costMicros })
    .onConflictDoUpdate({ target: [u.day, u.scope], set: { calls: sql`${u.calls} + 1`, inputTokens: sql`${u.inputTokens} + ${input}`, outputTokens: sql`${u.outputTokens} + ${output}`, costMicros: sql`${u.costMicros} + ${costMicros}` } });
  await warnAt(costMicros / 1e6);
}

/** One warning at 80% and one when it's used up. */
async function warnAt(added: number) {
  const budget = config.AI_DAILY_BUDGET_USD;
  if (!budget) return;
  const spent = await aiSpentToday();
  const crossed = [1, 0.8].find((part) => spent >= budget * part && spent - added < budget * part);
  if (!crossed) return;
  const title = crossed === 1 ? `AI is paused: today's $${budget} is used up` : `AI spending reached 80% of today's $${budget}`;
  logger.warn(title, { spent });
  await alertAdmins(crossed === 1 ? "ai_budget_out" : "ai_budget", title, crossed === 1 ? "New drafts use templates and wait for approval until midnight UTC. Raise AI_DAILY_BUDGET_USD to go on now." : `$${spent.toFixed(2)} so far. When it runs out, new drafts use templates and wait for approval.`);
}
