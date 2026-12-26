import { and, eq, or, sql } from "drizzle-orm";
import { db, schema } from "db";
import type { Conn } from "./applications";

type Reason = (typeof schema.suppressions.$inferSelect)["reason"];

/** Rows that stop this user from writing to this address: their own list, plus everyone who opted out of Miso. */
export const suppressedFor = (userId: string, email: string) =>
  and(eq(schema.suppressions.email, email.trim().toLowerCase()), or(eq(schema.suppressions.userId, userId), eq(schema.suppressions.scope, "platform")));

/** Why this address is off limits, in words for the user, or null. */
export async function suppression(userId: string, email: string, q: Conn = db): Promise<{ reason: Reason; message: string } | null> {
  const rows = await q.select({ reason: schema.suppressions.reason }).from(schema.suppressions).where(suppressedFor(userId, email));
  if (!rows.length) return null;
  const reason = (["unsubscribe", "complaint", "manual", "bounce"] as const).find((r) => rows.some((x) => x.reason === r)) ?? rows[0].reason;
  const message = {
    unsubscribe: `${email} asked not to be emailed.`,
    complaint: `${email} complained about an email, so we don't write to them again.`,
    manual: `${email} is on your do-not-contact list.`,
    bounce: `An email to ${email} came back before, so another one would too.`,
  }[reason];
  return { reason, message };
}

export async function isSuppressed(userId: string, email: string, q: Conn = db) {
  return (await suppression(userId, email, q)) !== null;
}

/**
 * Never write to this address again. "platform" covers every Miso user and is for people who asked to be
 * left alone; bounces and the user's own list stay with that user. A wider block is never narrowed, and
 * "they asked" is never replaced by a reason the user could take back. No user: the sender's account is closed.
 */
export async function suppress(input: { userId: string | null; email: string; reason: Reason; scope?: "user" | "platform" }, q: Conn = db) {
  const { suppressions: s } = schema;
  const scope = input.scope ?? "user";
  const email = input.email.trim().toLowerCase();
  if (!input.userId && (await q.select({ id: s.id }).from(s).where(and(eq(s.email, email), eq(s.scope, "platform")))).length) return;
  await q
    .insert(s)
    .values({ userId: input.userId, email, reason: input.reason, scope })
    .onConflictDoUpdate({
      target: [s.email, s.userId],
      set: { reason: sql`case when ${s.scope} = 'platform' or ${s.reason} in ('unsubscribe', 'complaint') then ${s.reason} else excluded.reason end`, scope: sql`case when ${s.scope} = 'platform' then 'platform' else excluded.scope end` },
    });
}
