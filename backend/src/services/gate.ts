import {
  autopilotStatus,
  checkSend,
  DEFAULT_SEND_WINDOW,
  gateChecklist,
  knownTimezone,
  pickTimezone,
  recheckFacts,
  type AutopilotStatus,
  type CheckLine,
  type EmailStatus,
  type GateInput,
  type GateIssue,
  type SendWindow,
  type SentenceCheck,
  type Tone,
} from "shared";
import { and, desc, eq, gt, gte, inArray, isNull, ne, or, sql } from "drizzle-orm";
import { db, schema } from "db";
import type { HoldReason } from "db/schema";
import { badRequest } from "../lib/errors";
import type { Conn } from "./applications";
import { attachedPage } from "./proof";
import { suppression } from "./suppression";
import { textsOf } from "./texts";
import { allowedLinks, badMoment, type LoadedContext, loadEmailContext } from "./writer";

export type Message = typeof schema.messages.$inferSelect;
type Company = typeof schema.companies.$inferSelect;

/** When an email counts as "out": it left, bounced, or is on its way. */
export const OUT = ["sending", "sent", "bounced"] as const;
export const outAt = sql<Date>`coalesce(${schema.messages.sentAt}, ${schema.messages.claimedAt})`.mapWith(schema.messages.sentAt);

/** Has the user earned autopilot? Looks at their latest approved first emails. */
export async function autopilotOf(userId: string, q: Conn = db): Promise<AutopilotStatus> {
  const rows = await q
    .select({ edited: schema.messages.edited, status: schema.messages.status })
    .from(schema.messages)
    .where(and(eq(schema.messages.userId, userId), eq(schema.messages.kind, "cold"), eq(schema.messages.approvedBy, "user"), inArray(schema.messages.status, ["sent", "bounced"])))
    .orderBy(desc(schema.messages.sentAt))
    .limit(30);
  return autopilotStatus({ approved: rows.length, edited: rows.filter((r) => r.edited).length, bounced: rows.filter((r) => r.status === "bounced").length });
}

/**
 * The recipient's clock. When nobody told us where they are we use the sender's, and when that isn't
 * known either, hours that are working time in most places.
 */
export function sendingHours(who: { contactTz?: string | null; company?: Pick<Company, "timezone" | "location"> | null; senderTz?: string | null }, window?: SendWindow | null): { tz: string; window: SendWindow } {
  const tz = pickTimezone(who.contactTz, who.company?.timezone, knownTimezone(who.company?.location), who.senderTz);
  if (tz) return { tz, window: window ?? DEFAULT_SEND_WINDOW };
  return { tz: "UTC", window: { startHour: 13, endHour: 17, weekdaysOnly: true, preferredHour: 14 } };
}

/** The emails this one continues, first one first. Follows the chain, so another person's thread never gets in. */
export async function earlierEmails(m: Pick<Message, "parentId">, q: Conn = db): Promise<Message[]> {
  const out: Message[] = [];
  for (let id = m.parentId; id && out.length < 10; ) {
    const [p] = await q.select().from(schema.messages).where(eq(schema.messages.id, id));
    if (!p) break;
    out.unshift(p);
    id = p.parentId;
  }
  return out;
}

/**
 * A real answer from this person, or in this application, that this email doesn't know about. For a follow-up
 * that's anything since the first email; for a first email anything that came, or that we only read, after it was written.
 */
export async function answeredSince(msg: Pick<Message, "userId" | "applicationId" | "contactId" | "toEmail" | "createdAt" | "kind" | "parentId">, q: Conn = db): Promise<boolean> {
  const [first] = msg.kind === "followup" ? await earlierEmails(msg, q) : [];
  const since = first?.sentAt ?? first?.claimedAt ?? msg.createdAt;
  const [r] = await q
    .select({ id: schema.replies.id })
    .from(schema.replies)
    .leftJoin(schema.messages, eq(schema.replies.messageId, schema.messages.id))
    .where(
      and(
        eq(schema.replies.userId, msg.userId),
        ne(schema.replies.category, "out_of_office"),
        or(gte(schema.replies.receivedAt, since), gte(schema.replies.createdAt, since)),
        or(
          msg.applicationId ? eq(schema.replies.applicationId, msg.applicationId) : undefined,
          msg.contactId ? eq(schema.messages.contactId, msg.contactId) : undefined,
          eq(sql`lower(${schema.replies.fromEmail})`, msg.toEmail.toLowerCase()),
        ),
      ),
    )
    .limit(1);
  return Boolean(r);
}

const DAY = 86_400_000;

/** Several Miso users can pick the same founder. One stranger a day and three a week is the most anyone gets. */
export async function recipientBusy(userId: string, email: string, now: Date, q: Conn = db): Promise<GateInput["recipientBusy"]> {
  const rows = await q
    .select({ at: outAt })
    .from(schema.messages)
    .where(and(eq(schema.messages.toEmail, email.toLowerCase()), ne(schema.messages.userId, userId), eq(schema.messages.kind, "cold"), inArray(schema.messages.status, [...OUT]), gt(outAt, new Date(now.getTime() - 7 * DAY))))
    .orderBy(desc(outAt));
  if (rows.length >= 3) {
    const until = new Date(rows[2].at.getTime() + 7 * DAY);
    return { until, message: `${email} already heard from ${rows.length} Miso users this week, so this one waits until ${until.toISOString().slice(0, 10)}. Somebody else at the company may answer sooner.` };
  }
  const until = rows[0] ? new Date(rows[0].at.getTime() + DAY) : null;
  return until && until > now ? { until, message: `Another Miso user wrote to ${email} in the last day. This one waits so they don't get two at once.` } : null;
}

/**
 * What the writer needs to know about this message: the job, the emails before it, the tone. `wait`: when the
 * mailbox can't tell us right now what the first email said, give up, because there's time to ask again.
 */
export async function contextOf(m: Message, o: { tone?: Tone; includeLink?: boolean; wait?: boolean } = {}): Promise<LoadedContext> {
  if (!m.contactId) throw badRequest("This contact was removed, so there's nobody to write to.");
  // We can find out later that a job is at another company with the same name. Then it has no place in here
  const [job] = m.applicationId
    ? await db
        .select({ id: schema.jobs.id })
        .from(schema.applications)
        .innerJoin(schema.jobs, eq(schema.applications.jobId, schema.jobs.id))
        .innerJoin(schema.contacts, eq(schema.contacts.id, m.contactId))
        .where(and(eq(schema.applications.id, m.applicationId), or(isNull(schema.jobs.companyId), eq(schema.jobs.companyId, schema.contacts.companyId))))
    : [];
  const [campaign] = m.campaignId ? await db.select({ includeResume: schema.campaigns.includeResume }).from(schema.campaigns).where(eq(schema.campaigns.id, m.campaignId)) : [];
  const before = m.kind === "followup" ? await earlierEmails(m) : [];
  const texts = await textsOf(before);
  if (o.wait && texts.some((t) => typeof t !== "string" && t.later)) throw new Error("your mailbox didn't answer when we looked up the email before it");
  return loadEmailContext(m.userId, m.contactId, {
    jobId: job?.id,
    tone: o.tone ?? (m.tone as Tone),
    step: m.step,
    includeLink: o.includeLink ?? campaign?.includeResume ?? true,
    previous: before.length ? { subject: before[0].subject, body: texts.filter((t) => typeof t === "string").join("\n\n---\n\n") } : undefined,
  });
}

export interface Facts {
  /** The user's and the company's own links, for telling a wrong link from a right one. */
  links: string[];
  evidence: SentenceCheck[];
}

/** What this email may say and link to, as of now: an introduction can be declined, a page taken down, a resume corrected. */
export async function factsFor(m: Message): Promise<Facts> {
  if (!m.contactId) return { links: [], evidence: m.evidence };
  const ctx = await contextOf(m, { includeLink: true });
  return { links: allowedLinks(ctx), evidence: m.kind === "reply" ? m.evidence : recheckFacts(m.body, ctx, m.evidence) };
}

export interface GateOptions {
  approvedBy: GateInput["approvedBy"];
  now?: Date;
  q?: Conn;
  /** Looked up when left out. */
  facts?: Facts;
  /** For text the user is changing right now. */
  confirmed?: GateInput["confirmed"];
}

/** Gather everything the last check needs to know, as it is right now. */
export async function gateInput(msg: Message, opts: GateOptions): Promise<GateInput> {
  const q = opts.q ?? db;
  const now = opts.now ?? new Date();
  const to = msg.toEmail.trim().toLowerCase();
  const [contact] = msg.contactId ? await q.select().from(schema.contacts).where(eq(schema.contacts.id, msg.contactId)) : [];
  const [app] = msg.applicationId ? await q.select().from(schema.applications).where(eq(schema.applications.id, msg.applicationId)) : [];
  const companyId = contact?.companyId ?? app?.companyId;
  const [company] = companyId ? await q.select().from(schema.companies).where(eq(schema.companies.id, companyId)) : [];
  const [job] = app?.jobId ? await q.select({ title: schema.jobs.title, closedAt: schema.jobs.closedAt, openAt: schema.jobs.openAt, companyId: schema.jobs.companyId }).from(schema.jobs).where(eq(schema.jobs.id, app.jobId)) : [];
  const [campaign] = msg.campaignId ? await q.select({ mode: schema.campaigns.mode }).from(schema.campaigns).where(eq(schema.campaigns.id, msg.campaignId)) : [];
  const sameAddress = contact?.email?.toLowerCase() === to;
  const reply = msg.kind === "reply";
  const others = reply
    ? []
    : await q
        .selectDistinct({ name: schema.companies.name })
        .from(schema.applications)
        .innerJoin(schema.companies, eq(schema.applications.companyId, schema.companies.id))
        .where(and(eq(schema.applications.userId, msg.userId), companyId ? ne(schema.companies.id, companyId) : undefined))
        .limit(300);
  const [earlier] =
    msg.kind === "cold"
      ? await q
          .select({ at: outAt })
          .from(schema.messages)
          .where(and(eq(schema.messages.userId, msg.userId), eq(schema.messages.toEmail, to), eq(schema.messages.kind, "cold"), ne(schema.messages.id, msg.id), inArray(schema.messages.status, [...OUT])))
          .orderBy(desc(outAt))
          .limit(1)
      : [];
  const facts = opts.facts ?? (await factsFor(msg));
  // "Send anyway" was about what the user saw back then. What stopped being true since is a new question
  const seen = new Set(msg.evidence.filter((e) => e.status === "not_found").map((e) => e.sentence));
  const news = facts.evidence.filter((e) => e.status === "not_found" && !seen.has(e.sentence));
  const confirmed = (opts.confirmed ?? msg.confirmed).filter((c) => c !== "unsupported_claim" || !news.length);
  return {
    kind: msg.kind,
    subject: msg.subject,
    body: msg.body,
    toEmail: msg.toEmail,
    approvedBy: opts.approvedBy,
    autopilotUnlocked: campaign?.mode === "autopilot" && (await autopilotOf(msg.userId, q)).unlocked,
    textBy: msg.textBy,
    // An answer can come from another address than the one we wrote to
    contactName: contact && (!reply || sameAddress) ? contact.name : null,
    companyName: company?.name ?? null,
    jobTitle: job?.title ?? app?.roleTitle ?? null,
    otherCompanies: others.map((o) => o.name),
    emailStatus: (sameAddress ? contact!.emailStatus : "unknown") as EmailStatus,
    emailPublished: sameAddress && contact!.emailSource === "published",
    jobElsewhere: Boolean(job?.companyId && companyId && job.companyId !== companyId),
    jobClosed: job?.closedAt ? `The job post for ${job.title} was taken down (we noticed on ${job.closedAt.toISOString().slice(0, 10)}).` : null,
    jobUnconfirmed: !job || job.closedAt || (job.openAt && now.getTime() - job.openAt.getTime() < 3 * DAY) ? null : job.openAt ? `Their page last confirmed it on ${job.openAt.toISOString().slice(0, 10)}.` : "We couldn't confirm it on their own page.",
    troublingNews: company ? badMoment(company, now) : null,
    evidence: news.length ? news : facts.evidence,
    allowedLinks: facts.links,
    attached: msg.attachResume || (await attachedPage(msg, q)) !== null,
    optedOut: (await suppression(msg.userId, to, q))?.message ?? null,
    replied: reply ? false : await answeredSince(msg, q),
    lastFirstEmailAt: earlier?.at ?? null,
    recipientBusy: msg.kind === "cold" ? await recipientBusy(msg.userId, to, now, q) : null,
    confirmed,
  };
}

export async function runGate(msg: Message, opts: GateOptions): Promise<{ issues: GateIssue[]; checks: CheckLine[] }> {
  const input = await gateInput(msg, opts);
  const issues = checkSend(input);
  return { issues, checks: gateChecklist(input, issues) };
}

export const toHold = (i: GateIssue): HoldReason => ({ code: i.code, message: i.message, canConfirm: i.action === "confirm" });
