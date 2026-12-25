import { and, eq, isNull, lt, or, sql } from "drizzle-orm";
import { db, schema } from "db";
import { actingFor } from "../lib/actor";
import { mapLimit } from "../lib/async";
import { badRequest, conflict, HttpError } from "../lib/errors";
import { logger } from "../lib/logger";
import { answeredSince, contextOf } from "./gate";
import { notify, notifyOnce } from "./notify";
import { autopilotApprove, ownMessage, type Message } from "./sequencer";
import { caughtUp } from "./sync";
import { generateEmail } from "./writer";

const MINUTE = 60_000;
const TRIES = 3;

/** Only one worker writes a given follow-up. A crashed attempt is picked up again after ten minutes. */
async function claim(id: string, now: Date): Promise<Message | null> {
  const [m] = await db
    .update(schema.messages)
    .set({ claimedAt: now, attempts: sql`${schema.messages.attempts} + 1` })
    .where(and(eq(schema.messages.id, id), eq(schema.messages.status, "planned"), or(isNull(schema.messages.claimedAt), lt(schema.messages.claimedAt, new Date(now.getTime() - 10 * MINUTE)))))
    .returning();
  return m ?? null;
}

const current = async (id: string) => (await db.select().from(schema.messages).where(eq(schema.messages.id, id)))[0] as Message | undefined;

/**
 * Write a planned follow-up now that its day is close: look for an answer first, then write it with the
 * earlier emails in hand. When the plan's AI emails are used up it comes from a template, so it can't
 * silently go missing.
 */
async function writeFollowup(m: Message, now: Date, opts: { look: boolean; wait?: boolean }): Promise<Message | null> {
  // Can't reach the mailbox? Write it anyway: nothing leaves without looking again
  if (opts.look) await caughtUp(m, now);
  const still = await current(m.id);
  if (still?.status !== "planned") return null; // they answered
  if (await answeredSince(still)) {
    await db.update(schema.messages).set({ status: "cancelled", error: "reply: already answered", claimedAt: null }).where(and(eq(schema.messages.id, m.id), eq(schema.messages.status, "planned")));
    return null;
  }
  const [user] = await db.select().from(schema.users).where(eq(schema.users.id, m.userId));
  const gen = await generateEmail(user, await contextOf(m, { wait: opts.wait }), { orTemplate: true });
  const [u] = await db
    .update(schema.messages)
    .set({
      body: gen.body,
      textBy: gen.source === "ai" ? "ai" : "template",
      evidence: gen.evidence,
      spamScore: gen.spam.score,
      spamHits: gen.spam.hits.map((h) => h.phrase),
      templateKey: `${gen.source}:${m.tone}:step${m.step}`,
      status: "pending_approval",
      claimedAt: null,
      attempts: 0,
      error: null,
    })
    .where(and(eq(schema.messages.id, m.id), eq(schema.messages.status, "planned")))
    .returning();
  return u ?? null;
}

/** The user wants to read it early. */
export async function writeNow(user: { id: string }, id: string): Promise<Message> {
  const m = await ownMessage(user.id, id);
  if (m.status !== "planned") throw badRequest("This follow-up is already written.");
  const now = new Date();
  if (!(await claim(id, now))) throw conflict("We're writing this one right now. Give it a moment.");
  try {
    const u = await writeFollowup(m, now, { look: false });
    if (!u) throw conflict("They answered in the meantime, so this follow-up isn't needed.");
    return u;
  } catch (e) {
    if (!(e instanceof HttpError)) await db.update(schema.messages).set({ claimedAt: null }).where(and(eq(schema.messages.id, id), eq(schema.messages.status, "planned")));
    throw e;
  }
}

/** Every follow-up whose day is close: a day ahead when the user approves it, half an hour on autopilot. */
export async function writeDueFollowups(now = new Date()): Promise<{ written: number; failed: number }> {
  const due = await db
    .select({ id: schema.messages.id, mode: schema.campaigns.mode })
    .from(schema.messages)
    .innerJoin(schema.campaigns, eq(schema.messages.campaignId, schema.campaigns.id))
    .innerJoin(schema.users, eq(schema.messages.userId, schema.users.id))
    .where(
      and(
        eq(schema.messages.status, "planned"),
        eq(schema.users.sendingPaused, false),
        sql`${schema.campaigns.status} <> 'paused'`,
        or(isNull(schema.messages.claimedAt), lt(schema.messages.claimedAt, new Date(now.getTime() - 10 * MINUTE))),
        sql`${schema.messages.scheduledAt} <= ${now.toISOString()}::timestamptz + case when ${schema.campaigns.mode} = 'autopilot' then interval '30 minutes' else interval '24 hours' end`,
      ),
    )
    .orderBy(schema.messages.scheduledAt)
    .limit(60);
  const toReview = new Map<string, number>();
  let written = 0;
  let failed = 0;
  await mapLimit(due, 4, async ({ id, mode }) => {
    const m = await claim(id, now);
    if (!m) return;
    try {
      // The last try makes do with what we have
      let u = await actingFor(m.userId, () => writeFollowup(m, now, { look: true, wait: m.attempts < TRIES }));
      if (!u) return;
      written++;
      if (mode === "autopilot") u = await autopilotApprove(u, now);
      if (u.status === "pending_approval") toReview.set(u.userId, (toReview.get(u.userId) ?? 0) + 1);
    } catch (e) {
      failed++;
      const message = e instanceof Error ? e.message : String(e);
      logger.warn("could not write a follow-up", { message: id, attempt: m.attempts, error: message });
      if (m.attempts < TRIES) return; // tried again in ten minutes
      const [held] = await db
        .update(schema.messages)
        .set({ status: "held", claimedAt: null, holdReasons: [{ code: "write_failed", message: `We couldn't write this follow-up (${message.slice(0, 200)}). Try again, or write it yourself.`, canConfirm: false }] })
        .where(and(eq(schema.messages.id, id), eq(schema.messages.status, "planned")))
        .returning();
      if (held) await notify(held.userId, { type: "attention", title: "A follow-up couldn't be written", body: `The one to ${held.toEmail} needs you.`, link: "/outreach?tab=attention" });
    }
  });
  for (const [userId, n] of toReview) await notifyOnce(userId, { type: "review", title: `${n} ${n === 1 ? "follow-up is" : "follow-ups are"} ready for your OK`, body: "Read them before their day comes.", link: "/outreach" });
  return { written, failed };
}
