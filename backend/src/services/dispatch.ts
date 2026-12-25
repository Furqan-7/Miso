import { isInSendWindow, PLAN_LIMITS, randomGapSeconds } from "shared";
import { and, asc, desc, eq, gt, inArray, isNotNull, isNull, lt, lte, ne, or, sql, type SQL } from "drizzle-orm";
import { db, schema } from "db";
import type { HoldReason } from "db/schema";
import { config, isLocal } from "../config";
import { needsCheck, recheckJob } from "../ingest/jobCheck";
import { mapLimit, retry } from "../lib/async";
import { encryptForLink } from "../lib/crypto";
import { fileName } from "../lib/fileName";
import { logger } from "../lib/logger";
import { readResume } from "../lib/storage";
import { advanceStage, logEvent, type Conn } from "./applications";
import { earlierEmails, factsFor, OUT, outAt, runGate, toHold, type Facts, type Message } from "./gate";
import { newMessageId, textToHtml, type OutgoingEmail } from "./mail/mime";
import { discardDraft, findSent, ProviderError, sendEmail, type EmailAccount, type SendOptions, type SendResult } from "./mail/providers";
import { coolDown, fromMailbox, mailboxLimit, markDisconnected } from "./mailboxes";
import { notifyOnce } from "./notify";
import { sendingSwitch } from "./platform";
import { attachedProof, linkedPage } from "./proof";
import { lockRecipient, lockUser, reserveFollowup, slotFor, UNDO_MS } from "./sequencer";
import { caughtUp } from "./sync";
import { countSend } from "./usage";

type User = typeof schema.users.$inferSelect;

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
/** "Send now" means now, not whenever the queue moves again. */
const SEND_NOW_LASTS = 2 * HOUR;
/** An email that went missing this many times needs a person to look. */
const MAX_LOST = 3;
const MAX_TRIES = 5;

export interface DispatchReport {
  sent: number;
  deferred: number;
  failed: number;
  cancelled: number;
  held: number;
}
type Outcome = keyof DispatchReport | "nothing";

const reasonOf = (e: unknown) => (e instanceof Error ? e.message : String(e));

// ------------------------------------------------------------------ what's due
/**
 * Emails whose time has come and that nothing stands in the way of. At most a handful per mailbox, so
 * one full or paused queue never keeps the others waiting.
 */
async function dueMessages(now: Date): Promise<{ id: string; userId: string }[]> {
  const { messages: m, users: u, emailAccounts: a, campaigns: c } = schema;
  const reply = eq(m.kind, "reply");
  const ranked = db
    .select({
      id: m.id,
      userId: m.userId,
      rank: sql<number>`row_number() over (partition by coalesce(${m.emailAccountId}, ${m.userId}) order by (${m.kind} = 'reply') desc, ${m.scheduledAt}, ${m.id})`.as("rank"),
    })
    .from(m)
    .innerJoin(u, eq(m.userId, u.id))
    .leftJoin(a, eq(m.emailAccountId, a.id))
    .leftJoin(c, eq(m.campaignId, c.id))
    .where(
      and(
        eq(m.status, "scheduled"),
        lte(m.scheduledAt, now),
        eq(u.sendingPaused, false),
        or(reply, isNull(c.id), ne(c.status, "paused")),
        or(
          isNull(a.id), // the mailbox is gone: the user has to hear about it
          and(
            // A mailbox that stopped on its own may still carry the user's personal answers
            or(eq(a.status, "active"), and(reply, eq(a.status, "paused"), isNotNull(a.pauseReason))),
            or(isNull(a.cooldownUntil), lte(a.cooldownUntil, now)),
            or(reply, isNull(a.nextSendAt), lte(a.nextSendAt, now)),
          ),
        ),
      ),
    )
    .as("ranked");
  return db.select({ id: ranked.id, userId: ranked.userId }).from(ranked).where(lte(ranked.rank, 5)).orderBy(asc(ranked.rank)).limit(500);
}

/**
 * Send what's due. Every email is locked, checked again as things stand at this moment, and marked as
 * "sending" before it leaves, so a crash, a second worker or a late click can't send it twice or too late.
 */
export async function dispatchDue(now = new Date(), opts: { minGapSeconds?: number; maxGapSeconds?: number } = {}): Promise<DispatchReport> {
  const started = Date.now();
  const clock = () => new Date(now.getTime() + Date.now() - started);
  const gap: [number, number] = [opts.minGapSeconds ?? 90, opts.maxGapSeconds ?? 420];
  const report: DispatchReport = { sent: 0, deferred: 0, failed: 0, cancelled: 0, held: 0 };
  const attention = new Set(await recoverStuck(clock()));
  if (!(await sendingSwitch()).off) {
    const queues = new Map<string, string[]>();
    for (const { id, userId } of await dueMessages(now)) queues.set(userId, [...(queues.get(userId) ?? []), id]);
    await mapLimit([...queues], 6, async ([userId, ids]) => {
      for (const id of ids) {
        const outcome = await sendOne(id, clock, gap).catch(async (e): Promise<Outcome> => {
          logger.error("could not process a due email", { message: id, error: e instanceof Error ? e.stack : String(e) });
          // Something is wrong with this one: step aside so the rest of the queue can go
          await db.update(schema.messages).set({ scheduledAt: new Date(clock().getTime() + 15 * MINUTE), error: reasonOf(e).slice(0, 500) }).where(and(eq(schema.messages.id, id), eq(schema.messages.status, "scheduled"))).catch(() => undefined);
          return "failed";
        });
        if (outcome !== "nothing") report[outcome]++;
        if (outcome === "held") attention.add(userId);
      }
    });
  }
  for (const userId of attention) await tellAboutHolds(userId);
  return report;
}

async function tellAboutHolds(userId: string) {
  const rows = await db
    .select({ to: schema.messages.toEmail, reasons: schema.messages.holdReasons })
    .from(schema.messages)
    .where(and(eq(schema.messages.userId, userId), eq(schema.messages.status, "held")))
    .orderBy(desc(schema.messages.createdAt))
    .limit(100);
  if (!rows.length) return;
  await notifyOnce(userId, {
    type: "attention",
    title: rows.length === 1 ? `Your email to ${rows[0].to} needs a look` : `${rows.length} emails need a look before they go`,
    body: rows[0].reasons[0]?.message ?? "",
    link: "/outreach?tab=attention",
  });
}

// ------------------------------------------------------------------ one email
interface Claim {
  m: Message;
  account: EmailAccount;
  user: User;
}

async function sendOne(id: string, clock: () => Date, gap: [number, number]): Promise<Outcome> {
  const [row] = await db
    .select({ m: schema.messages, account: schema.emailAccounts })
    .from(schema.messages)
    .leftJoin(schema.emailAccounts, eq(schema.messages.emailAccountId, schema.emailAccounts.id))
    .where(and(eq(schema.messages.id, id), eq(schema.messages.status, "scheduled")));
  if (!row) return "nothing";
  // An email that left a moment ago starts the pause before the next one: no need to look anything up yet
  if (row.m.kind !== "reply" && row.account?.nextSendAt && row.account.nextSendAt > clock()) return "deferred";
  const early = await askAround(row.m, row.account, clock());
  if (early) return early;
  const facts = await factsFor(row.m);
  const claim = await db.transaction((tx) => claimIfReady(tx, row.m, clock(), facts, gap));
  return typeof claim === "string" ? claim : deliver(claim, clock);
}

/** Questions that need the network, asked before anything is locked: is the job still up, have they answered? */
async function askAround(m: Message, account: EmailAccount | null, now: Date): Promise<Outcome | null> {
  if (m.attachResume && !(await readResume(m.userId))) {
    const reason: HoldReason = { code: "send_failed", message: "Your resume should be attached, but we don't have the file anymore. Upload it again on your profile, then approve this email once more.", canConfirm: false };
    await db.update(schema.messages).set({ ...HELD, holdReasons: [reason] }).where(and(eq(schema.messages.id, m.id), eq(schema.messages.status, "scheduled")));
    return "held";
  }
  if (m.kind === "reply") return null;
  if (m.applicationId) {
    const [r] = await db.select({ job: schema.jobs }).from(schema.applications).innerJoin(schema.jobs, eq(schema.applications.jobId, schema.jobs.id)).where(eq(schema.applications.id, m.applicationId));
    if (r && needsCheck(r.job, now)) await recheckJob(r.job, now);
  }
  if (account && !(await caughtUp(m, now))) {
    // A mailbox that has to wait keeps its queue as it is. Otherwise: better late than on top of an answer we haven't seen
    const [box] = await db.select().from(schema.emailAccounts).where(eq(schema.emailAccounts.id, account.id));
    const waits = !box || box.status !== "active" || (box.cooldownUntil && box.cooldownUntil > now);
    if (!waits) await db.update(schema.messages).set({ scheduledAt: (await slotFor(m, new Date(now.getTime() + 45 * MINUTE))).at }).where(and(eq(schema.messages.id, m.id), eq(schema.messages.status, "scheduled")));
    return "deferred";
  }
  return null;
}

const HELD = { status: "held" as const, approvedAt: null, approvedBy: null, sendNow: false, claimedAt: null };

/** The last look, with this user's and this recipient's emails locked. Either the email is ours to send now, or it says why not. */
async function claimIfReady(tx: Conn, seen: Message, now: Date, facts: Facts, gap: [number, number]): Promise<Claim | Outcome> {
  await lockUser(tx, seen.userId);
  await lockRecipient(tx, seen.toEmail);
  const [r] = await tx
    .select({ m: schema.messages, user: schema.users, account: schema.emailAccounts, campaign: schema.campaigns })
    .from(schema.messages)
    .innerJoin(schema.users, eq(schema.messages.userId, schema.users.id))
    .leftJoin(schema.emailAccounts, eq(schema.messages.emailAccountId, schema.emailAccounts.id))
    .leftJoin(schema.campaigns, eq(schema.messages.campaignId, schema.campaigns.id))
    .where(eq(schema.messages.id, seen.id))
    .for("update", { of: schema.messages });
  // Cancelled, taken back, moved or picked up by someone else in the meantime
  if (!r || r.m.status !== "scheduled" || !r.m.scheduledAt || r.m.scheduledAt > now) return "nothing";
  const { m, user, account, campaign } = r;
  const reply = m.kind === "reply";
  const set = (patch: Partial<typeof schema.messages.$inferInsert>) => tx.update(schema.messages).set(patch).where(eq(schema.messages.id, m.id));
  const later = async (at: Date): Promise<Outcome> => {
    await set({ scheduledAt: at });
    return "deferred";
  };

  if (user.sendingPaused || (!reply && campaign?.status === "paused") || (await sendingSwitch(tx)).off) return "deferred";
  if (!account || account.userId !== user.id) {
    await set({ ...HELD, holdReasons: [{ code: "no_mailbox", message: "The mailbox for this email isn't connected anymore. Approve it again to send it from another one.", canConfirm: false }] });
    return "held";
  }
  if (account.status !== "active" && !(reply && account.status === "paused" && account.pauseReason)) return "deferred";
  if (account.cooldownUntil && account.cooldownUntil > now) return "deferred";
  const undoUntil = (m.approvedAt?.getTime() ?? 0) + UNDO_MS;
  if (undoUntil > now.getTime()) return later(new Date(undoUntil));

  if (!reply) {
    if (account.nextSendAt && account.nextSendAt > now) return "deferred";
    const { tz, window, at } = await slotFor(m, now, tx);
    const rushed = m.sendNow && now.getTime() - (m.approvedAt?.getTime() ?? 0) < SEND_NOW_LASTS;
    if (!rushed && !isInSendWindow(tz, now, window)) return later(at);
    const free = await roomFrom(tx, user, account, now);
    if (free) return later((await slotFor(m, free, tx)).at);
  }

  const { issues, checks } = await runGate(m, { approvedBy: m.approvedAt ? m.approvedBy : null, now, q: tx, facts });
  const stop = issues.find((i) => i.action === "stop");
  if (stop) {
    await set({ status: "cancelled", error: stop.message, holdReasons: [], checks });
    if (m.applicationId) await logEvent(m.applicationId, "sequence_stopped", { reason: stop.message, cancelled: 1 }, tx);
    return "cancelled";
  }
  const open = issues.filter((i) => i.action !== "wait");
  if (open.length) {
    await set({ ...HELD, holdReasons: open.map(toHold), checks });
    return "held";
  }
  const until = issues.find((i) => i.until)?.until;
  if (until) return later((await slotFor(m, until, tx)).at);

  const [mine] = await tx
    .update(schema.messages)
    .set({ status: "sending", claimedAt: now, attempts: m.attempts + 1, checks, holdReasons: [], error: null, providerDraftId: null, rfcMessageId: m.rfcMessageId ?? newMessageId(account.email.split("@")[1] ?? "miso.local") })
    .where(and(eq(schema.messages.id, m.id), eq(schema.messages.status, "scheduled")))
    .returning();
  if (!mine) return "nothing";
  if (!reply) await tx.update(schema.emailAccounts).set({ nextSendAt: new Date(now.getTime() + randomGapSeconds(...gap) * 1000) }).where(eq(schema.emailAccounts.id, account.id));
  return { m: mine, account, user };
}

/**
 * The daily limits, counted over the last 24 hours: one for the user's plan across all their mailboxes,
 * one for this mailbox (warm-up and health included). Null = there's room, otherwise when there will be.
 */
async function roomFrom(tx: Conn, user: User, account: EmailAccount, now: Date): Promise<Date | null> {
  const m = schema.messages;
  const dayAgo = new Date(now.getTime() - DAY);
  const fullUntil = async (whose: SQL, limit: number): Promise<Date | null> => {
    const last = await tx
      .select({ at: outAt })
      .from(m)
      .where(and(whose, ne(m.kind, "reply"), inArray(m.status, [...OUT]), gt(outAt, dayAgo)))
      .orderBy(desc(outAt))
      .limit(Math.max(1, limit));
    if (last.length < limit) return null;
    return new Date((last[limit - 1]?.at ?? now).getTime() + DAY);
  };
  const planLimit = PLAN_LIMITS[user.plan].dailySends;
  const boxLimit = await mailboxLimit(user, account, now, tx);
  const times = [await fullUntil(eq(m.userId, user.id), planLimit), await fullUntil(fromMailbox(account, tx), boxLimit)].filter((d): d is Date => d !== null);
  return times.length ? new Date(Math.max(...times.map((d) => d.getTime()))) : null;
}

/**
 * How to get out of these emails. A laptop has no page for it, so the mail app writes to the sender's own mailbox,
 * where Miso finds it. The address goes along in the link, so that it still works once the sender has closed
 * their account.
 */
const wayOut = (m: Message, account: EmailAccount): Record<string, string> => {
  if (!isLocal()) return { "List-Unsubscribe": `<${config.API_URL}/api/t/u/${m.trackingId}/${encryptForLink(m.toEmail)}>`, "List-Unsubscribe-Post": "List-Unsubscribe=One-Click" };
  const [name, domain] = account.email.split("@");
  return { "List-Unsubscribe": `<mailto:${encodeURIComponent(name)}@${domain}?subject=unsubscribe%20${m.trackingId}>` };
};

/** Put the email together: who it's to, which conversation it belongs in, what's attached. */
async function compose({ m, account, user }: Claim): Promise<{ email: OutgoingEmail; opts: SendOptions }> {
  const [contact] = m.contactId ? await db.select().from(schema.contacts).where(eq(schema.contacts.id, m.contactId)) : [];
  const before = await earlierEmails(m);
  const last = before.at(-1);
  const [answered] = m.kind === "reply" && last ? await db.select().from(schema.replies).where(and(eq(schema.replies.messageId, last.id), eq(schema.replies.fromEmail, m.toEmail))).orderBy(desc(schema.replies.receivedAt)).limit(1) : [];
  // Conversation ids only mean something inside the mailbox they came from
  const sameBox = last?.emailAccountId === account.id;
  const answersTo = answered?.emailAccountId === account.id ? answered.providerMessageId : null;
  const file = m.attachResume ? await readResume(m.userId) : null;
  if (m.attachResume && !file) throw new Error("the resume file is gone");
  const page = await attachedProof(m);
  const reply = m.kind === "reply";
  return {
    email: {
      from: account.email,
      fromName: user.name,
      to: m.toEmail,
      toName: contact && contact.email?.toLowerCase() === m.toEmail.toLowerCase() ? contact.name : null,
      subject: m.subject,
      text: m.body,
      // Nobody can reach a laptop to say that an email was opened, so nothing is asked
      html: textToHtml(m.body, reply || isLocal() ? undefined : `${config.API_URL}/api/t/o/${m.trackingId}.gif`),
      messageId: m.rfcMessageId ?? undefined,
      inReplyTo: answered?.rfcMessageId ?? last?.rfcMessageId ?? null,
      references: [...before.map((b) => b.rfcMessageId), answered?.rfcMessageId].filter((x): x is string => Boolean(x)),
      headers: {
        "X-Miso-Id": m.trackingId,
        // Not on a personal answer in a conversation they're part of
        ...(reply ? {} : wayOut(m, account)),
      },
      attachments: [...(file ? [{ filename: fileName(`${user.name} Resume`, "Resume"), content: file }] : []), ...(page ? [{ filename: page.name, content: page.file }] : [])].map((a) => ({ ...a, contentType: "application/pdf" })),
    },
    opts: {
      threadId: sameBox ? (last?.providerThreadId ?? null) : null,
      replyToProviderMessageId: answersTo ?? (sameBox ? (last?.providerMessageId ?? null) : null),
      onDraft: async (d) => {
        await db
          .update(schema.messages)
          .set({ providerDraftId: d.providerDraftId, ...(d.threadId ? { providerThreadId: d.threadId } : {}), ...(d.rfcMessageId ? { rfcMessageId: d.rfcMessageId } : {}) })
          .where(and(eq(schema.messages.id, m.id), eq(schema.messages.status, "sending")));
      },
    },
  };
}

async function deliver(claim: Claim, clock: () => Date): Promise<Outcome> {
  const { m, account } = claim;
  let ready: Awaited<ReturnType<typeof compose>>;
  try {
    ready = await compose(claim);
  } catch (e) {
    return release(m, account, new ProviderError(`Couldn't put this email together: ${reasonOf(e)}`, "temporary"), clock());
  }
  let result: SendResult;
  try {
    result = await sendEmail(account, ready.email, ready.opts);
  } catch (e) {
    return release(m, account, e instanceof ProviderError ? e : new ProviderError(reasonOf(e), "unknown"), clock());
  }
  await markSent(m, result, result.sentAt ?? clock());
  if (account.cooldownCount) await db.update(schema.emailAccounts).set({ cooldownCount: 0, cooldownUntil: null }).where(eq(schema.emailAccounts.id, account.id)).catch(() => undefined);
  return "sent";
}

/**
 * It left. This has to land in the database, so it tries a few times; if it still can't, the email stays
 * "sending" and the next run finds it in the Sent folder. Nothing after this point can cause a second send.
 */
async function markSent(m: Message, r: SendResult, sentAt: Date): Promise<void> {
  const ids = { providerMessageId: r.providerMessageId, ...(r.threadId ? { providerThreadId: r.threadId } : {}), ...(r.rfcMessageId ? { rfcMessageId: r.rfcMessageId } : {}) };
  let sent: Message | undefined;
  try {
    [sent] = await retry(() =>
      db
        .update(schema.messages)
        .set({ ...ids, status: "sent", sentAt, proofSlug: linkedPage(m.body), providerDraftId: null, error: null, holdReasons: [] })
        // Also when somebody gave up on it in the meantime: we know better now
        .where(and(eq(schema.messages.id, m.id), inArray(schema.messages.status, ["sending", "scheduled", "held"])))
        .returning(),
    );
    // A bounce can be faster than we are
    if (!sent) await db.update(schema.messages).set(ids).where(eq(schema.messages.id, m.id));
  } catch (e) {
    logger.error("an email was sent but could not be marked as sent", { message: m.id, error: reasonOf(e) });
    return;
  }
  if (!sent) return;
  const quietly = async (what: string, fn: () => Promise<unknown>) => {
    try {
      await fn();
    } catch (e) {
      logger.warn(`after sending: ${what} failed`, { message: m.id, error: reasonOf(e) });
    }
  };
  if (sent.kind !== "reply") await quietly("counting", () => countSend(sent.userId, sentAt));
  if (sent.applicationId) {
    const appId = sent.applicationId;
    const what = sent.kind === "reply" ? "you answered" : sent.kind === "cold" ? "first email sent" : `follow-up ${sent.step} sent`;
    await quietly("moving the application", () => advanceStage(appId, "emailed", what));
    await quietly("logging", () => logEvent(appId, "email_sent", { messageId: sent.id, step: sent.step, kind: sent.kind, subject: sent.subject, to: sent.toEmail }));
  }
  await quietly("planning the follow-up", () => reserveFollowup(sent, sentAt)); // `ensureFollowups` repairs a miss
}

/** It didn't leave, or we can't tell. Decide what happens to the email, and to the mailbox. */
async function release(m: Message, account: EmailAccount, e: ProviderError, now: Date): Promise<Outcome> {
  logger.warn("an email did not go out", { message: m.id, kind: e.kind, attempt: m.attempts, error: e.message });
  // It may be out: leave it as "sending", and the next run looks in the Sent folder before anything else
  if (e.kind === "unknown") return "failed";
  const mine = and(eq(schema.messages.id, m.id), eq(schema.messages.status, "sending"), eq(schema.messages.claimedAt, m.claimedAt!));
  const [row] = await db.select({ draft: schema.messages.providerDraftId }).from(schema.messages).where(eq(schema.messages.id, m.id));
  const put = (patch: Partial<typeof schema.messages.$inferInsert>) => retry(() => db.update(schema.messages).set({ claimedAt: null, providerDraftId: null, error: e.message.slice(0, 500), ...patch }).where(mine));
  let outcome: Outcome = "deferred";
  if (e.kind === "rate_limited" || e.kind === "auth") {
    // The mailbox's problem, not this email's: it keeps its place in the queue
    await put({ status: "scheduled", attempts: m.attempts - 1 });
    if (e.kind === "auth") await markDisconnected(account, e.message);
    else await coolDown(account, now, e.retryAfterSeconds);
  } else if (e.kind === "temporary" && m.attempts < MAX_TRIES) {
    await put({ status: "scheduled", scheduledAt: new Date(now.getTime() + 15 * MINUTE * 2 ** (m.attempts - 1)) });
    outcome = "failed";
  } else {
    const message = e.kind === "rejected" ? `Your mail provider refused this email: ${e.message}` : `This email couldn't be sent after ${m.attempts} tries: ${e.message}`;
    await put({ ...HELD, holdReasons: [{ code: "send_failed", message: message.slice(0, 600), canConfirm: false }] });
    outcome = "held";
  }
  await discardDraft(account, row?.draft ?? null);
  return outcome;
}

// ------------------------------------------------------------------ after a crash
/**
 * Emails that were being sent when the worker stopped or the connection broke. Looks in the Sent folder
 * first: found means sent. Only when it's certainly not there does the email go back in the queue.
 * Returns the users who have to look at one themselves.
 */
export async function recoverStuck(now = new Date()): Promise<string[]> {
  const rows = await db
    .select({ m: schema.messages, account: schema.emailAccounts })
    .from(schema.messages)
    .leftJoin(schema.emailAccounts, eq(schema.messages.emailAccountId, schema.emailAccounts.id))
    .where(and(eq(schema.messages.status, "sending"), or(isNull(schema.messages.claimedAt), lt(schema.messages.claimedAt, new Date(now.getTime() - 2 * MINUTE)))))
    .orderBy(asc(schema.messages.claimedAt))
    .limit(100);
  const held: string[] = [];
  await mapLimit(rows, 4, async ({ m, account }) => {
    const age = m.claimedAt ? now.getTime() - m.claimedAt.getTime() : Number.POSITIVE_INFINITY;
    const mine = and(eq(schema.messages.id, m.id), eq(schema.messages.status, "sending"), m.claimedAt ? eq(schema.messages.claimedAt, m.claimedAt) : isNull(schema.messages.claimedAt));
    const askUser = async (why: string) => {
      const u = await db
        .update(schema.messages)
        .set({ status: "held", approvedAt: null, approvedBy: null, sendNow: false, holdReasons: [{ code: "unconfirmed_send", message: `${why} Look in your Sent folder. If it isn't there, approve it again.`, canConfirm: true }] })
        .where(mine)
        .returning({ id: schema.messages.id });
      if (u.length) held.push(m.userId);
    };
    if (!account) return askUser("The connection broke while this was being sent, and the mailbox isn't connected anymore, so we can't check if it left.");
    let found: SendResult | null | undefined; // undefined = we couldn't look
    if (account.status !== "error" && !(account.cooldownUntil && account.cooldownUntil > now)) {
      try {
        found = await findSent(account, { trackingId: m.trackingId, to: m.toEmail, rfcMessageId: m.rfcMessageId, providerDraftId: m.providerDraftId });
      } catch (e) {
        // Nobody can ever tell, so there's nothing to wait for
        if (e instanceof ProviderError && e.kind === "unknown") return askUser(`The connection broke while this was being sent. ${e.message}`);
        if (e instanceof ProviderError && e.kind === "auth") await markDisconnected(account, e.message);
        else if (e instanceof ProviderError && e.kind === "rate_limited") await coolDown(account, now, e.retryAfterSeconds);
        logger.warn("could not check the Sent folder", { message: m.id, error: reasonOf(e) });
      }
    }
    if (found) return markSent(m, found, found.sentAt ?? m.claimedAt ?? now);
    if (found === undefined) {
      if (age > DAY) await askUser("The connection broke while this was being sent, and we haven't been able to check if it left.");
      return;
    }
    if (age < 10 * MINUTE) return; // the Sent folder can be a little behind
    if (m.attempts >= MAX_LOST) return askUser(`This got lost ${m.attempts} times on its way to your mail provider.`);
    await db.update(schema.messages).set({ status: "scheduled", claimedAt: null, providerDraftId: null }).where(mine);
    await discardDraft(account, m.providerDraftId);
  });
  return [...new Set(held)];
}
