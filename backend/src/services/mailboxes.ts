import { effectiveDailyLimit, PLAN_LIMITS } from "shared";
import { and, eq, gt, inArray, lt, ne, sql } from "drizzle-orm";
import { db, schema } from "db";
import type { Conn } from "./applications";
import { OUT, outAt } from "./gate";
import type { EmailAccount } from "./mail/providers";
import { notify } from "./notify";
import type { PlanUser } from "./usage";

const MINUTE = 60_000;
const DAY = 86_400_000;

/** The same address can be connected to two Miso accounts; to Google or Microsoft it's one mailbox. */
export const fromMailbox = (account: Pick<EmailAccount, "email" | "provider">, q: Conn = db) =>
  inArray(schema.messages.emailAccountId, q.select({ id: schema.emailAccounts.id }).from(schema.emailAccounts).where(and(eq(schema.emailAccounts.email, account.email), eq(schema.emailAccounts.provider, account.provider))));

/** What this mailbox may send in 24 hours: the plan, the user's own limit, warm-up (by days it really sent) and health. */
export async function mailboxLimit(user: Pick<PlanUser, "plan">, account: EmailAccount, now = new Date(), q: Conn = db): Promise<number> {
  const m = schema.messages;
  const today = new Date(now);
  today.setUTCHours(0, 0, 0, 0);
  const [{ days }] = await q
    .select({ days: sql<number>`count(distinct (${m.sentAt} at time zone 'UTC')::date)::int` })
    .from(m)
    .where(and(fromMailbox(account, q), inArray(m.status, ["sent", "bounced"]), gt(m.sentAt, new Date(now.getTime() - 45 * DAY)), lt(m.sentAt, today)));
  return effectiveDailyLimit({ planLimit: PLAN_LIMITS[user.plan].dailySends, accountLimit: account.dailyLimit, warmupEnabled: account.warmupEnabled, warmupStartedAt: account.warmupStartedAt, sendingDays: days, healthScore: account.healthScore, now });
}

/** What may leave in 24 hours from these mailboxes together. */
export async function sendLimit(user: Pick<PlanUser, "plan">, accounts: EmailAccount[], now = new Date()): Promise<number> {
  const each = await Promise.all(accounts.map((a) => mailboxLimit(user, a, now)));
  return Math.min(each.reduce((a, b) => a + b, 0), PLAN_LIMITS[user.plan].dailySends);
}

/** Cold emails and follow-ups that left this mailbox in the last 24 hours. The user's own answers don't count. */
export async function sentLastDay(account: EmailAccount, now = new Date()): Promise<number> {
  const m = schema.messages;
  const [r] = await db.select({ n: sql<number>`count(*)::int` }).from(m).where(and(fromMailbox(account), ne(m.kind, "reply"), inArray(m.status, [...OUT]), gt(outAt, new Date(now.getTime() - DAY))));
  return r.n;
}

/** Emails that can't leave until this mailbox works again. */
export async function waitingIn(accountId: string): Promise<number> {
  const [r] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(schema.messages)
    .where(and(eq(schema.messages.emailAccountId, accountId), inArray(schema.messages.status, ["scheduled", "sending"])));
  return r?.n ?? 0;
}

/** The provider no longer lets us in. The queue stays as it is, and the user hears about it once. */
export async function markDisconnected(account: EmailAccount, message: string): Promise<void> {
  const [changed] = await db
    .update(schema.emailAccounts)
    .set({ status: "error", lastError: message.slice(0, 500) })
    .where(and(eq(schema.emailAccounts.id, account.id), inArray(schema.emailAccounts.status, ["active", "paused"])))
    .returning({ id: schema.emailAccounts.id });
  if (!changed) return;
  const n = await waitingIn(account.id);
  await notify(account.userId, { type: "mailbox", title: `Reconnect ${account.email}`, body: `${message}${n ? ` ${n} ${n === 1 ? "email is" : "emails are"} waiting and will go out once it's connected again.` : ""}`, link: "/settings" });
}

/** The provider asked us to slow down: wait as long as they say, and longer each time it happens. */
export async function coolDown(account: EmailAccount, now: Date, retryAfterSeconds?: number): Promise<Date> {
  const own = Math.min(6 * 60, 5 * 2 ** Math.min(account.cooldownCount, 10)) * MINUTE;
  const until = new Date(now.getTime() + Math.max(own, Math.min(retryAfterSeconds ?? 0, 2 * 86_400) * 1000));
  await db.update(schema.emailAccounts).set({ cooldownUntil: until, cooldownCount: sql`${schema.emailAccounts.cooldownCount} + 1` }).where(eq(schema.emailAccounts.id, account.id));
  return until;
}
