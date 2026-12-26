import { checkSpam, isReviewSample, nextSendTime, OPEN_MESSAGE_STATUSES, recheckFacts, type GateCode, type GateIssue, type SendWindow, type SentenceCheck, type Tone } from "shared";
import { and, asc, desc, eq, gt, inArray, isNull, notExists, or, sql } from "drizzle-orm";
import { db, schema } from "db";
import { randomToken } from "../lib/crypto";
import { badRequest, conflict, HttpError, notFound } from "../lib/errors";
import { logEvent, upsertApplication, type Conn } from "./applications";
import { visibleContact } from "./contacts";
import { answeredSince, contextOf, earlierEmails, factsFor, runGate, sendingHours, toHold, type Message } from "./gate";
import type { EmailAccount } from "./mail/providers";
import { suppression } from "./suppression";
import { type GeneratedEmail, generateEmail, jobAtCompany, loadEmailContext } from "./writer";

export type { Message } from "./gate";
type User = typeof schema.users.$inferSelect;
type Campaign = typeof schema.campaigns.$inferSelect;

const DAY = 86_400_000;
/** Every approved email waits this long, so a slip can be taken back. */
export const UNDO_MS = 5 * 60_000;
/** Waiting for the user. */
const WAITING = ["draft", "pending_approval", "held"] as const;
/** The user can still change these ("failed" never left). */
const REVIEWABLE = [...WAITING, "failed"] as const;
const isReviewable = (s: Message["status"]) => (REVIEWABLE as readonly string[]).includes(s);
/** We lost track of this one while sending. That doubt stays until the user settles it, whatever else changes. */
const mayHaveLeft = (m: Message) => m.holdReasons.filter((h) => h.code === "unconfirmed_send");

// ------------------------------------------------------------------ mailboxes
/** The healthiest mailbox that can send now. If none can, one that's paused or disconnected: the email then waits for it. */
export async function defaultAccount(userId: string): Promise<EmailAccount | null> {
  const rows = await db.select().from(schema.emailAccounts).where(eq(schema.emailAccounts.userId, userId)).orderBy(desc(schema.emailAccounts.healthScore), asc(schema.emailAccounts.createdAt));
  const rank = (a: EmailAccount) => (a.status === "active" ? (a.cooldownUntil && a.cooldownUntil > new Date() ? 1 : 0) : a.status === "paused" ? 2 : 3);
  return rows.toSorted((a, b) => rank(a) - rank(b))[0] ?? null;
}

/** Only ever hand out a mailbox to the person who connected it. */
export async function ownAccount(userId: string, accountId: string, q: Conn = db): Promise<EmailAccount> {
  const [a] = await q.select().from(schema.emailAccounts).where(and(eq(schema.emailAccounts.id, accountId), eq(schema.emailAccounts.userId, userId)));
  if (!a) throw notFound("Mailbox not found");
  return a;
}

// ------------------------------------------------------------------ messages
export async function ownMessage(userId: string, id: string): Promise<Message> {
  const [m] = await db.select().from(schema.messages).where(and(eq(schema.messages.id, id), eq(schema.messages.userId, userId)));
  if (!m) throw notFound("Message not found");
  return m;
}

const STATE: Record<Message["status"], string> = {
  draft: "still a draft",
  planned: "not written yet",
  pending_approval: "waiting for your OK",
  held: "on hold",
  scheduled: "already queued. Undo it first",
  sending: "being sent right now",
  sent: "already sent",
  bounced: "already sent, and it came back",
  failed: "marked as failed",
  cancelled: "cancelled",
};
const tooLate = (m: Pick<Message, "status">) => conflict(`This email is ${STATE[m.status]}.`);

const written = (gen: GeneratedEmail) => ({
  body: gen.body,
  subjectVariants: gen.subjects,
  textBy: gen.source === "ai" ? ("ai" as const) : ("template" as const),
  evidence: gen.evidence,
  spamScore: gen.spam.score,
  spamHits: gen.spam.hits.map((h) => h.phrase),
  attachProof: gen.attachProof,
});

export interface DraftInput {
  contactId: string;
  jobId?: string | null;
  tone?: Tone;
  campaignId?: string | null;
  variant?: "A" | "B" | null;
  emailAccountId?: string | null;
}

/** Create a first email for a contact (optionally tied to a job/campaign). It always waits for a yes. */
export async function draftEmail(user: User, input: DraftInput): Promise<Message> {
  const contact = await visibleContact(user.id, input.contactId);
  if (!contact.email) throw badRequest("This contact has no email address yet. Run the email finder first.");
  if (contact.emailStatus === "invalid") throw badRequest("This address doesn't exist, so the email would come back.");
  if (contact.leftAt) throw badRequest(`${contact.name} doesn't work there anymore. Pick someone else.`);
  const toEmail = contact.email.trim().toLowerCase();
  const off = await suppression(user.id, toEmail);
  if (off) throw badRequest(off.message);
  if (input.emailAccountId) await ownAccount(user.id, input.emailAccountId);
  const job = input.jobId ? await jobAtCompany(user.id, input.jobId, contact.companyId) : null;
  const app = await upsertApplication({ userId: user.id, companyId: contact.companyId, jobId: input.jobId, contactId: contact.id, campaignId: input.campaignId, roleTitle: job?.title });
  const tone = input.tone ?? "casual";
  const fits = (m: Message) => !input.tone || m.tone === input.tone;

  // Clicking "Write" twice shouldn't leave two emails to the same person in the queue
  const waiting = (q: Conn = db) =>
    q
      .select()
      .from(schema.messages)
      .where(and(eq(schema.messages.applicationId, app.id), eq(schema.messages.contactId, contact.id), eq(schema.messages.kind, "cold"), inArray(schema.messages.status, [...WAITING])))
      .orderBy(desc(schema.messages.createdAt))
      .limit(1);
  const [open] = await waiting();
  if (open) return fits(open) ? open : regenerateMessage(user, open.id, tone);

  const [campaign] = input.campaignId ? await db.select({ includeResume: schema.campaigns.includeResume }).from(schema.campaigns).where(eq(schema.campaigns.id, input.campaignId)) : [];
  const gen = await generateEmail(user, await loadEmailContext(user.id, contact.id, { jobId: input.jobId, tone, includeLink: campaign?.includeResume ?? true }));
  const account = input.emailAccountId ? null : await defaultAccount(user.id);
  return db.transaction(async (tx) => {
    await lockUser(tx, user.id);
    const [already] = await waiting(tx);
    if (already) return already;
    const [msg] = await tx
      .insert(schema.messages)
      .values({
        userId: user.id,
        applicationId: app.id,
        campaignId: input.campaignId ?? null,
        contactId: contact.id,
        emailAccountId: input.emailAccountId ?? account?.id ?? null,
        toEmail,
        subject: input.variant === "B" && gen.subjects[1] ? gen.subjects[1] : gen.subject,
        ...written(gen),
        variant: input.variant ?? null,
        tone,
        templateKey: `${gen.source}:${tone}:step0`,
        status: "pending_approval",
        trackingId: randomToken(12),
      })
      .returning();
    await logEvent(app.id, "draft_created", { messageId: msg.id, step: 0 }, tx);
    return msg;
  });
}

/** One thing at a time per user: sending, approving and drafting can't trip over each other. */
export const lockUser = (tx: Conn, userId: string) => tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${`user:${userId}`}, 0))`);
export const lockRecipient = (tx: Conn, email: string) => tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${`to:${email.toLowerCase()}`}, 0))`);

/** Write it again, for a message the user hasn't approved yet. */
export async function regenerateMessage(user: User, id: string, tone?: Tone): Promise<Message> {
  const m = await ownMessage(user.id, id);
  if (m.kind === "reply") throw badRequest("This is your own answer. Edit it instead.");
  if (!isReviewable(m.status)) throw tooLate(m);
  const gen = await generateEmail(user, await contextOf(m, { tone }));
  const [u] = await db
    .update(schema.messages)
    .set({ ...written(gen), subject: m.kind === "followup" ? m.subject : gen.subject, tone: tone ?? m.tone, templateKey: `${gen.source}:${tone ?? m.tone}:step${m.step}`, status: "pending_approval", edited: false, confirmed: [], holdReasons: mayHaveLeft(m), error: null })
    .where(and(eq(schema.messages.id, m.id), inArray(schema.messages.status, [...REVIEWABLE])))
    .returning();
  if (!u) throw tooLate(await ownMessage(user.id, id));
  return u;
}

export interface MessageEdits {
  subject?: string;
  body?: string;
  /** False = send it without the page made for this company. */
  attachProof?: boolean;
}

/** What changes with the text: the checks on it, and any "send anyway" the user gave for the old version. */
async function editsFor(m: Message, edits: MessageEdits) {
  const subject = edits.subject?.trim() || m.subject;
  const body = edits.body?.trim() ? edits.body : m.body;
  const attachProof = m.attachProof && edits.attachProof !== false;
  if (subject === m.subject && body === m.body && attachProof === m.attachProof) return null;
  const spam = checkSpam(subject, body);
  let evidence: SentenceCheck[] = [];
  if (body === m.body) evidence = m.evidence;
  else if (m.kind !== "reply") evidence = recheckFacts(body, await contextOf(m), m.evidence);
  return { subject, body, attachProof, evidence, spamScore: spam.score, spamHits: spam.hits.map((h) => h.phrase), edited: true, confirmed: [] as GateCode[] };
}

export async function editMessage(user: User, id: string, edits: MessageEdits): Promise<Message> {
  const m = await ownMessage(user.id, id);
  if (!isReviewable(m.status) && m.status !== "scheduled") throw tooLate(m);
  const patch = await editsFor(m, edits);
  if (!patch) return m;
  let next: Partial<typeof schema.messages.$inferInsert> = { holdReasons: mayHaveLeft(m), ...(m.status === "held" ? { status: "pending_approval" } : {}) };
  if (m.status === "scheduled") {
    // Already approved: the new text gets the same check, and its own few minutes to change your mind
    const now = new Date();
    const issues = (await runGate({ ...m, ...patch }, { approvedBy: "user", now, confirmed: [] })).issues.filter((i) => i.action !== "wait");
    next = issues.length
      ? { status: "pending_approval", approvedAt: null, approvedBy: null, holdReasons: issues.map(toHold) }
      : { approvedAt: now, approvedBy: "user", scheduledAt: new Date(Math.max(m.scheduledAt?.getTime() ?? 0, now.getTime() + UNDO_MS)), holdReasons: [] };
  }
  const [u] = await db.update(schema.messages).set({ ...patch, ...next }).where(and(eq(schema.messages.id, m.id), eq(schema.messages.status, m.status))).returning();
  if (!u) throw tooLate(await ownMessage(user.id, id));
  return u;
}

// ------------------------------------------------------------------ scheduling
/** The next good moment for this email on the recipient's clock. */
export async function slotFor(m: Pick<Message, "contactId" | "campaignId" | "userId">, notBefore: Date, q: Conn = db): Promise<{ at: Date; tz: string; window: SendWindow }> {
  const [contact] = m.contactId ? await q.select().from(schema.contacts).where(eq(schema.contacts.id, m.contactId)) : [];
  const [company] = contact ? await q.select().from(schema.companies).where(eq(schema.companies.id, contact.companyId)) : [];
  const [campaign] = m.campaignId ? await q.select({ window: schema.campaigns.sendWindow }).from(schema.campaigns).where(eq(schema.campaigns.id, m.campaignId)) : [];
  const [profile] = await q.select({ tz: schema.profiles.timezone }).from(schema.profiles).where(eq(schema.profiles.userId, m.userId));
  const hours = sendingHours({ contactTz: contact?.timezone, company, senderTz: profile?.tz }, campaign?.window);
  return { ...hours, at: nextSendTime(hours.tz, notBefore, hours.window, 25) };
}

const later = (...dates: (Date | null | undefined)[]) => new Date(Math.max(...dates.map((d) => d?.getTime() ?? 0)));

export interface ApproveInput {
  subject?: string;
  body?: string;
  sendNow?: boolean;
  /** Doubts the user has read and accepts for this text. */
  confirm?: ConfirmCode[];
}
export type ConfirmCode = GateCode | "unconfirmed_send";

/** Anything that stands between this email and "approved", as an error the app can show. */
function refuse(issues: GateIssue[], doubts: { code: ConfirmCode; message: string }[]): void {
  const hard = issues.filter((i) => i.action === "stop" || i.action === "fix");
  if (hard.length) throw badRequest(hard.map((i) => i.message).join(" "), { issues: hard });
  const ask = [...doubts, ...issues.filter((i) => i.action === "confirm")].map((i) => ({ code: i.code, message: i.message }));
  if (ask.length) throw conflict(ask.map((i) => i.message).join(" "), { needsConfirmation: ask });
}

/**
 * The user says yes. The email is checked first, then waits at least five minutes (undo) and otherwise
 * for a good hour on the recipient's clock.
 */
export async function approveMessage(user: User, id: string, input: ApproveInput = {}): Promise<Message> {
  const m = await ownMessage(user.id, id);
  if (m.status === "planned") throw badRequest("This follow-up isn't written yet. Choose \"Write it now\" to read it first.");
  if (!isReviewable(m.status)) throw tooLate(m);
  const own = m.emailAccountId ? await ownAccount(user.id, m.emailAccountId).catch(() => null) : null;
  // A first email can leave from any mailbox that works. A follow-up stays with its conversation, a campaign with its choice
  const fixed = m.kind !== "cold" || Boolean(m.campaignId);
  const mailbox = (fixed || own?.status === "active" ? own : null) ?? (await defaultAccount(user.id));
  if (!mailbox) throw badRequest("Connect a Gmail or Outlook account before sending.");
  const edits = await editsFor(m, input);
  const now = new Date();
  const next: Message = { ...m, ...(edits ?? {}) };
  const facts = await factsFor(next);
  next.evidence = facts.evidence; // what the user says yes to is what's true now
  const said = input.confirm ?? [];
  const confirmed = [...new Set([...next.confirmed, ...said.filter((c): c is GateCode => c !== "unconfirmed_send")])];
  const { issues } = await runGate(next, { approvedBy: "user", now, confirmed, facts });
  refuse(issues, said.includes("unconfirmed_send") ? [] : mayHaveLeft(m).map((h) => ({ code: "unconfirmed_send", message: h.message })));

  const earliest = later(new Date(now.getTime() + UNDO_MS), issues.find((i) => i.action === "wait")?.until);
  // Follow-ups keep their day-3/7/14 slot; approving early must not send them early.
  const planned = m.kind === "followup" && m.scheduledAt && m.scheduledAt > earliest ? m.scheduledAt : null;
  // Answers go out right away, unless the user asked for a better hour
  const rush = input.sendNow ?? m.kind === "reply";
  const scheduledAt = rush ? earliest : (planned ?? (await slotFor(m, earliest)).at);
  const [u] = await db
    .update(schema.messages)
    .set({
      ...(edits ?? {}),
      evidence: next.evidence,
      emailAccountId: mailbox.id,
      status: "scheduled",
      scheduledAt,
      sendNow: rush,
      approvedAt: now,
      approvedBy: "user",
      confirmed,
      holdReasons: [],
      attempts: 0,
      claimedAt: null,
      providerDraftId: null,
      error: null,
    })
    .where(and(eq(schema.messages.id, m.id), eq(schema.messages.status, m.status)))
    .returning();
  if (!u) throw tooLate(await ownMessage(user.id, id));
  return u;
}

/** Approve everything that's ready. What needs a closer look stays, with the reason. */
export async function approveAll(user: User): Promise<{ approved: number; needsLook: { id: string; to: string; reason: string }[] }> {
  const pending = await db.select().from(schema.messages).where(and(eq(schema.messages.userId, user.id), eq(schema.messages.status, "pending_approval"))).orderBy(asc(schema.messages.createdAt));
  const out = { approved: 0, needsLook: [] as { id: string; to: string; reason: string }[] };
  for (const m of pending) {
    try {
      await approveMessage(user, m.id);
      out.approved++;
    } catch (e) {
      if (!(e instanceof HttpError)) throw e;
      if (e.status === 400 && /^Connect a/.test(e.message)) throw e; // the same for all of them
      out.needsLook.push({ id: m.id, to: m.toEmail, reason: e.message });
    }
  }
  return out;
}

/** Take an approval back. Works until the moment the email is handed over. */
export async function undoApproval(user: User, id: string): Promise<Message> {
  const m = await ownMessage(user.id, id);
  if (m.status !== "scheduled") throw tooLate(m);
  // "Send now" on a follow-up moved it forward; give it its own day back
  const slot = m.kind === "followup" ? await followupSlot(m) : null;
  const [u] = await db
    .update(schema.messages)
    .set({ status: "pending_approval", approvedAt: null, approvedBy: null, sendNow: false, scheduledAt: slot, claimedAt: null })
    .where(and(eq(schema.messages.id, m.id), eq(schema.messages.status, "scheduled")))
    .returning();
  if (!u) throw tooLate(await ownMessage(user.id, id));
  return u;
}

export async function cancelMessage(user: User, id: string): Promise<Message> {
  const [u] = await db
    .update(schema.messages)
    .set({ status: "cancelled", error: "cancelled by you", holdReasons: [] })
    .where(and(eq(schema.messages.id, id), eq(schema.messages.userId, user.id), inArray(schema.messages.status, [...OPEN_MESSAGE_STATUSES])))
    .returning();
  if (!u) throw tooLate(await ownMessage(user.id, id));
  return u;
}

/**
 * Cancel the automatic emails still waiting for an application, or only the ones to one person.
 * Answers the user wrote themselves are never touched.
 */
export async function stopSequence(target: { applicationId?: string | null; userId?: string; toEmail?: string }, reason: string, q: Conn = db): Promise<number> {
  const where = target.toEmail && target.userId ? and(eq(schema.messages.userId, target.userId), eq(schema.messages.toEmail, target.toEmail.toLowerCase())) : target.applicationId ? eq(schema.messages.applicationId, target.applicationId) : null;
  if (!where) return 0;
  const cancelled = await q
    .update(schema.messages)
    .set({ status: "cancelled", error: reason, holdReasons: [] })
    .where(and(where, inArray(schema.messages.kind, ["cold", "followup"]), inArray(schema.messages.status, [...OPEN_MESSAGE_STATUSES])))
    .returning({ applicationId: schema.messages.applicationId });
  for (const applicationId of new Set(cancelled.map((c) => c.applicationId))) {
    if (applicationId) await logEvent(applicationId, "sequence_stopped", { reason, cancelled: cancelled.filter((c) => c.applicationId === applicationId).length }, q);
  }
  return cancelled.length;
}

// ------------------------------------------------------------------ autopilot
/**
 * Autopilot says yes on the user's behalf, but only when every check passes. Anything in doubt, the
 * first email and every tenth one wait for the user instead.
 */
export async function autopilotApprove(m: Message, now = new Date()): Promise<Message> {
  if (m.status !== "pending_approval") return m;
  let sample = m.sample;
  if (m.kind === "cold" && !sample) {
    const [n] = await db
      .select({ c: sql<number>`count(*)::int` })
      .from(schema.messages)
      .where(and(eq(schema.messages.userId, m.userId), eq(schema.messages.kind, "cold"), or(eq(schema.messages.approvedBy, "autopilot"), eq(schema.messages.sample, true))));
    sample = isReviewSample(n.c);
  }
  const issues = (await runGate(m, { approvedBy: "autopilot", now })).issues;
  const holds = issues.filter((i) => i.action !== "wait").map(toHold);
  const account = m.emailAccountId ?? (await defaultAccount(m.userId))?.id;
  if (!account) holds.push({ code: "no_mailbox", message: "Connect a Gmail or Outlook account first.", canConfirm: false });
  const earliest = later(new Date(now.getTime() + UNDO_MS), issues.find((i) => i.action === "wait")?.until);
  const patch =
    sample || holds.length
      ? { sample, holdReasons: holds }
      : {
          status: "scheduled" as const,
          emailAccountId: account,
          approvedAt: now,
          approvedBy: "autopilot" as const,
          scheduledAt: m.kind === "followup" && m.scheduledAt && m.scheduledAt > earliest ? m.scheduledAt : (await slotFor(m, earliest)).at,
          sendNow: false,
          holdReasons: [],
          attempts: 0,
          claimedAt: null,
          error: null,
        };
  const [u] = await db.update(schema.messages).set(patch).where(and(eq(schema.messages.id, m.id), eq(schema.messages.status, "pending_approval"))).returning();
  return u ?? m;
}

/** The user switched a campaign between "I approve each one" and autopilot. */
export async function applyCampaignMode(campaign: Campaign): Promise<void> {
  if (campaign.mode === "autopilot") {
    const pending = await db.select().from(schema.messages).where(and(eq(schema.messages.campaignId, campaign.id), eq(schema.messages.status, "pending_approval"))).orderBy(asc(schema.messages.createdAt));
    for (const m of pending) await autopilotApprove(m);
  } else {
    // What autopilot queued hasn't been seen by the user yet
    await db
      .update(schema.messages)
      .set({ status: "pending_approval", approvedAt: null, approvedBy: null })
      .where(and(eq(schema.messages.campaignId, campaign.id), eq(schema.messages.status, "scheduled"), eq(schema.messages.approvedBy, "autopilot")));
  }
}

// ------------------------------------------------------------------ follow-ups
/** The day this follow-up belongs to, counted from the first email. */
async function followupSlot(m: Message, q: Conn = db): Promise<Date | null> {
  const [first] = await earlierEmails(m, q);
  const [campaign] = m.campaignId ? await q.select().from(schema.campaigns).where(eq(schema.campaigns.id, m.campaignId)) : [];
  const step = campaign?.sequence[m.step];
  if (!first?.sentAt || !step) return m.scheduledAt;
  return (await slotFor(m, new Date(first.sentAt.getTime() + step.dayOffset * DAY), q)).at;
}

/**
 * Put the next follow-up on the calendar as soon as an email is out. Only the date is fixed now; the
 * text is written shortly before, when we know what happened in between. One per email, however often this runs.
 */
export async function reserveFollowup(sent: Message, now = new Date(), q: Conn = db): Promise<Message | null> {
  if (sent.kind === "reply" || !sent.campaignId || !sent.applicationId || !sent.contactId || !sent.sentAt) return null;
  const [campaign] = await q.select().from(schema.campaigns).where(eq(schema.campaigns.id, sent.campaignId));
  const next = campaign?.sequence[sent.step + 1];
  if (!campaign || !next) return null;
  const [taken] = await q.select({ id: schema.messages.id }).from(schema.messages).where(and(eq(schema.messages.parentId, sent.id), eq(schema.messages.kind, "followup"))).limit(1);
  if (taken || (await answeredSince(sent, q)) || (await suppression(sent.userId, sent.toEmail, q))) return null;
  const [contact] = await q.select().from(schema.contacts).where(eq(schema.contacts.id, sent.contactId));
  if (!contact || contact.leftAt || contact.emailStatus === "invalid") return null;
  const first = (await earlierEmails(sent, q))[0] ?? sent;
  const day = new Date((first.sentAt ?? sent.sentAt).getTime() + next.dayOffset * DAY);
  if (now.getTime() - day.getTime() > 7 * DAY) return null; // too late to be a follow-up
  const [row] = await q
    .insert(schema.messages)
    .values({
      userId: sent.userId,
      applicationId: sent.applicationId,
      campaignId: campaign.id,
      contactId: sent.contactId,
      emailAccountId: sent.emailAccountId,
      toEmail: sent.toEmail,
      step: sent.step + 1,
      kind: "followup",
      parentId: sent.id,
      subject: `Re: ${first.subject.replace(/^(?:re:\s*)+/i, "")}`,
      body: "",
      tone: campaign.tone,
      templateKey: `planned:${campaign.tone}:step${sent.step + 1}`,
      status: "planned",
      scheduledAt: (await slotFor(sent, later(day, now), q)).at,
      providerThreadId: sent.providerThreadId,
      trackingId: randomToken(12),
    })
    .onConflictDoNothing()
    .returning();
  return row ?? null;
}

/** Repair: any sent email whose next step never made it onto the calendar. */
export async function ensureFollowups(now = new Date()): Promise<number> {
  const child = db.select({ one: sql`1` }).from(sql`${schema.messages} as f`).where(sql`f.parent_id = ${schema.messages.id} and f.kind = 'followup'`);
  const rows = await db
    .select({ m: schema.messages })
    .from(schema.messages)
    .innerJoin(schema.campaigns, eq(schema.messages.campaignId, schema.campaigns.id))
    .where(
      and(
        eq(schema.messages.status, "sent"),
        inArray(schema.messages.kind, ["cold", "followup"]),
        gt(schema.messages.sentAt, new Date(now.getTime() - 60 * DAY)),
        isNull(schema.messages.repliedAt),
        sql`jsonb_array_length(${schema.campaigns.sequence}) > ${schema.messages.step} + 1`,
        notExists(child),
      ),
    )
    .limit(500);
  let n = 0;
  for (const { m } of rows) if (await reserveFollowup(m, now)) n++;
  return n;
}

/** The user changed the days of a sequence: move what isn't written yet, drop steps that no longer exist. */
export async function replanFollowups(campaign: Campaign): Promise<void> {
  const planned = await db.select().from(schema.messages).where(and(eq(schema.messages.campaignId, campaign.id), eq(schema.messages.status, "planned")));
  for (const m of planned) {
    const at = campaign.sequence[m.step] ? await followupSlot(m) : null;
    await db
      .update(schema.messages)
      .set(at ? { scheduledAt: later(at, new Date()) } : { status: "cancelled", error: "step removed from the sequence" })
      .where(and(eq(schema.messages.id, m.id), eq(schema.messages.status, "planned")));
  }
  await ensureFollowups();
}

/** The user's own stop button. Waits its turn, so once it answers, nothing more leaves. */
export async function setPaused(userId: string, paused: boolean) {
  await db.transaction(async (tx) => {
    await lockUser(tx, userId);
    await tx.update(schema.users).set({ sendingPaused: paused }).where(eq(schema.users.id, userId));
  });
}
