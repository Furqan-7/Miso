import {
  brakeReason,
  classifyReplyHeuristic,
  inboxHealthScore,
  isValidEmailAddress,
  cleanPersonName,
  OPEN_MESSAGE_STATUSES,
  parseReturnDate,
  REPLY_CATEGORIES,
  singleLine,
  stripQuoted,
  SURE_ENOUGH,
  tidyText,
  unsubscribeMail,
  type ReplyCategory,
  type Tone,
} from "shared";
import { and, desc, eq, gte, inArray, isNotNull, isNull, lte, ne, or, sql } from "drizzle-orm";
import { z } from "zod";
import { aiStructured } from "../lib/llm";
import { untrusted, UNTRUSTED_RULE } from "../lib/untrusted";
import { db, schema } from "db";
import { logger } from "../lib/logger";
import { readResume } from "../lib/storage";
import { advanceStage, logEvent } from "./applications";
import { slotFor, stopSequence, type Message } from "./sequencer";
import { isSuppressed, suppress } from "./suppression";
import { addressOf, type EmailAccount, type InboundMessage } from "./mail/providers";
import { notify } from "./notify";
import { textsOf, withText } from "./texts";
import { loadEmailContext, suggestReply } from "./writer";

const DAY = 86_400_000;

// ------------------------------------------------------------------ what did they say?
const ClassifySchema = z.object({
  category: z.enum(REPLY_CATEGORIES),
  confidence: z.number().min(0).max(1),
  asksForAvailability: z.boolean(),
  angry: z.boolean().describe("True only when they're upset: call it spam, threaten to report, swear"),
  leftCompany: z.boolean().describe("True when the person no longer works there"),
  returnDate: z.string().nullable().describe("For out_of_office: the day they're back as YYYY-MM-DD, or null"),
  referral: z.object({ name: z.string().optional(), email: z.string().optional() }).nullable(),
  summary: z.string().describe("One plain sentence for the job seeker, under 20 words"),
});

export interface ReplyReading {
  category: ReplyCategory;
  confidence: number;
  asksForAvailability: boolean;
  angry: boolean;
  leftCompany: boolean;
  returnDate: Date | null;
  referral?: { name?: string; email?: string };
  summary: string;
  source: "ai" | "fallback";
}

const EMAIL_IN_TEXT = /(?<![\w.+-])[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g;

/** Read a reply. The rules decide on opt-outs: guessing wrong there means writing to somebody who said no. */
export async function classifyReply(subject: string, body: string, now = new Date()): Promise<ReplyReading> {
  // The "Unsubscribe" button of a mail app, on an email that left from a laptop. There's nothing to interpret
  if (unsubscribeMail(subject)) return { category: "opted_out", confidence: 0.99, asksForAvailability: false, angry: false, leftCompany: false, returnDate: null, summary: "They pressed “Unsubscribe”.", source: "fallback" };
  const h = classifyReplyHeuristic(subject, body);
  const text = stripQuoted(body);
  const { data, source } = await aiStructured({
    task: "classify_reply",
    schema: ClassifySchema,
    system: `Classify a reply to a job seeker's cold email.
Categories:
- opted_out: asks not to be emailed again, to be removed, to unsubscribe, or calls it spam. Choose this even when they also say no to the role.
- interested: wants to talk, next steps, an interview.
- rejected: no role, not a fit, not hiring.
- referral: points to another person or address to write to.
- out_of_office: an automatic message (holiday, leave, left the company, "we received your email"). A person who says they're away and also answers ("back Monday, let's talk then") has answered: choose what they say.
- asked_for_resume: asks for a CV, portfolio or more information. Also when they want to talk too.
- other: anything else, or unclear. When you aren't sure, choose other with a low confidence.
Ignore quoted earlier messages.
${UNTRUSTED_RULE}`,
    prompt: untrusted("their reply", `Subject: ${subject}\n\n${text.slice(0, 5000)}`),
    effort: "low",
    maxTokens: 2000,
    fallback: () => {
      const email = text.match(EMAIL_IN_TEXT)?.[0];
      return { category: h.category, confidence: h.confidence, asksForAvailability: h.asksForAvailability, angry: h.angry, leftCompany: h.leftCompany, returnDate: null, referral: h.category === "referral" && email ? { email } : null, summary: singleLine(text, 160) };
    },
  });
  const sureOptOut = h.category === "opted_out" && h.confidence >= 0.9;
  const said = data.returnDate ? new Date(`${data.returnDate}T00:00:00Z`) : null;
  const returnDate = said && !Number.isNaN(said.getTime()) && said > now && said.getTime() - now.getTime() < 180 * DAY ? said : parseReturnDate(text, now);
  return {
    category: sureOptOut ? "opted_out" : data.category,
    confidence: sureOptOut ? Math.max(h.confidence, data.confidence) : data.confidence,
    asksForAvailability: data.asksForAvailability,
    angry: h.angry || data.angry,
    leftCompany: h.leftCompany || data.leftCompany,
    returnDate,
    // An address the AI names has to be in the email, letter for letter
    referral: data.referral && { name: data.referral.name, email: data.referral.email && text.toLowerCase().includes(data.referral.email.toLowerCase()) ? data.referral.email : undefined } || undefined,
    summary: singleLine(data.summary, 200),
    source,
  };
}

// ------------------------------------------------------------------ bounces
export interface BounceReading {
  /** hard = the address doesn't exist · blocked = refused as spam or by policy · soft = full or down for now · delay = still trying */
  kind: "hard" | "blocked" | "soft" | "delay";
  recipient: string | null;
  code: string | null;
}

/** Extract the failed recipient from a bounce (DSN) message. */
export function bouncedRecipient(body: string): string | null {
  const m =
    body.match(/Final-Recipient:\s*rfc822;\s*<?([^\s<>;]+@[^\s<>;]+)/i)?.[1] ??
    body.match(/Original-Recipient:\s*rfc822;\s*<?([^\s<>;]+@[^\s<>;]+)/i)?.[1] ??
    body.match(/(?:could not be delivered to|couldn['’]t be delivered to|wasn['’]t delivered to|delivery to the following recipients? failed[^:]{0,200}:|delivering your message to)\s*<?([\w.+-]+@[\w.-]+\w)>?/i)?.[1] ??
    body.match(/<([\w.+-]+@[\w.-]+)>[^\n]{0,300}(?:does not exist|user unknown|no such user|address rejected|mailbox unavailable)/i)?.[1];
  return m?.toLowerCase() ?? null;
}

/** What kind of delivery problem is this? Only a sure "no such address" may burn a contact. */
export function readBounce(msg: Pick<InboundMessage, "subject" | "body" | "failedRecipients">): BounceReading {
  const { subject } = msg;
  const body = tidyText(msg.body, 50_000);
  const recipient = bouncedRecipient(body) ?? msg.failedRecipients?.[0] ?? null;
  const code = body.match(/^\s*Status:\s*([245]\.\d{1,3}\.\d{1,3})/im)?.[1] ?? body.match(/\b([45]\.\d{1,3}\.\d{1,3})\b/)?.[1] ?? null;
  const action = body.match(/^\s*Action:\s*(\w+)/im)?.[1]?.toLowerCase();
  const text = `${subject}\n${body}`;
  const read = (kind: BounceReading["kind"]) => ({ kind, recipient, code });
  if (action === "delayed" || /delivery (?:incomplete|status notification \(delay\)|is delayed)|will (?:keep|be) (?:trying|retried)|temporary problem delivering|retry for/i.test(text)) return read("delay");
  if (code?.startsWith("4.")) return read("soft");
  // 5.7.x is a refusal by policy, not a dead address. 5.2.2 is a full mailbox, whatever its first digit says.
  if (/^5\.2\.2$/.test(code ?? "") || /mailbox (?:is )?full|over quota|quota exceeded/i.test(text)) return read("soft");
  if (/^5\.7\./.test(code ?? "") || /\b(blocked|blacklist\w*|blocklist\w*|spam|reputation|policy|unsolicited|not authenticated|dmarc|spf)\b/i.test(body.slice(0, 4000))) return read(/^5\.1\./.test(code ?? "") ? "hard" : "blocked");
  if (/^5\.1\.|^5\.4\.4$/.test(code ?? "") || /does not exist|doesn['’]t exist|user unknown|no such user|unknown (?:user|recipient|address)|address (?:couldn['’]t be|not) found|recipient address rejected|mailbox (?:unavailable|not found)|wasn['’]t found at|invalid recipient/i.test(text)) return read("hard");
  return read(code?.startsWith("5.") ? "hard" : "soft");
}

type Inbound = Pick<InboundMessage, "threadId" | "inReplyTo" | "references" | "from" | "receivedAt"> & { subject?: string };
/** By default Postgres puts emails without a date first. Those are the ones we're least sure about. */
const newestFirst = sql`${schema.messages.sentAt} desc nulls last`;

/** Which of this user's emails is this about? Everything here stays inside the mailbox's own user. */
export async function findOriginal(account: EmailAccount, msg: Inbound): Promise<Message | null> {
  // claimedAt: also an email we lost track of while sending. An answer to it proves that it left
  const mine = and(eq(schema.messages.userId, account.userId), or(inArray(schema.messages.status, ["sent", "bounced"]), isNotNull(schema.messages.claimedAt)));
  const one = async (where: ReturnType<typeof and>) => (await db.select().from(schema.messages).where(and(mine, where)).orderBy(newestFirst, desc(schema.messages.step)).limit(1))[0] as Message | undefined;
  const ids = [msg.inReplyTo, ...(msg.references ?? []).toReversed()].filter((x): x is string => Boolean(x)).map((x) => x.trim());
  for (const id of ids.slice(0, 20)) {
    const m = await one(eq(schema.messages.rfcMessageId, id));
    if (m) return m;
  }
  // "Unsubscribe" names the email it's about, also when it comes from another address than the one we wrote to
  const named = unsubscribeMail(msg.subject ?? "")?.id;
  const unwanted = named && (await one(eq(schema.messages.trackingId, named)));
  if (unwanted) return unwanted;
  // Without a direct link it can only be about something we sent before it came (clocks differ a little)
  const before = or(isNull(schema.messages.sentAt), lte(schema.messages.sentAt, new Date(msg.receivedAt.getTime() + 5 * 60_000)));
  if (msg.threadId) {
    const m = await one(and(eq(schema.messages.emailAccountId, account.id), eq(schema.messages.providerThreadId, msg.threadId), before));
    if (m) return m;
  }
  return (await one(and(eq(schema.messages.toEmail, msg.from.toLowerCase()), before))) ?? null;
}

async function handleBounce(account: EmailAccount, msg: InboundMessage) {
  const b = readBounce(msg);
  const mine = and(eq(schema.messages.userId, account.userId), eq(schema.messages.emailAccountId, account.id), inArray(schema.messages.status, ["sent", "sending"]));
  const [byAddress] = b.recipient ? await db.select().from(schema.messages).where(and(mine, eq(schema.messages.toEmail, b.recipient))).orderBy(newestFirst).limit(1) : [];
  const [byThread] = !b.recipient && msg.threadId ? await db.select().from(schema.messages).where(and(mine, eq(schema.messages.providerThreadId, msg.threadId))).orderBy(newestFirst).limit(1) : [];
  const original = byAddress ?? byThread;
  if (!original) return { bounced: false as const };
  if (b.kind === "delay" || b.kind === "soft") {
    // The mail server keeps trying, or the mailbox is full for now. The address is fine.
    if (original.applicationId) await logEvent(original.applicationId, "delivery_delayed", { to: original.toEmail, code: b.code });
    return { bounced: false as const, kind: b.kind };
  }
  const [marked] = await db
    .update(schema.messages)
    .set({ status: "bounced", sentAt: sql`coalesce(${schema.messages.sentAt}, now())`, error: b.kind === "blocked" ? `Refused by their mail server${b.code ? ` (${b.code})` : ""}` : `Address doesn't exist${b.code ? ` (${b.code})` : ""}` })
    .where(and(eq(schema.messages.id, original.id), inArray(schema.messages.status, ["sent", "sending"])))
    .returning();
  if (!marked) return { bounced: false as const };
  await stopSequence({ userId: account.userId, toEmail: original.toEmail }, b.kind === "blocked" ? "Their mail server refused the email" : "The email came back");
  if (b.kind === "hard") {
    await suppress({ userId: account.userId, email: original.toEmail, reason: "bounce" });
    if (original.contactId) await db.update(schema.contacts).set({ emailStatus: "invalid", emailConfidence: 0 }).where(and(eq(schema.contacts.id, original.contactId), eq(sql`lower(${schema.contacts.email})`, original.toEmail)));
  }
  if (original.applicationId) await logEvent(original.applicationId, "bounced", { to: original.toEmail, kind: b.kind, code: b.code });
  await recomputeHealth(account.id);
  await applyBrakes(account.id);
  return { bounced: true as const, kind: b.kind, messageId: original.id };
}

// ------------------------------------------------------------------ replies
const LABEL: Record<ReplyCategory, string> = {
  interested: "is interested",
  rejected: "replied (not hiring right now)",
  referral: "referred you to someone",
  out_of_office: "is out of office",
  asked_for_resume: "asked for your resume",
  opted_out: "asked not to be emailed again",
  other: "replied",
};

/** Why their follow-ups stopped. Those are brought back when it turns out not to have been an answer. */
const THEY_REPLIED = "They replied";

/** What a category means for the rest of the application. Runs for a new reply and when the user corrects one. */
async function applyCategory(reply: typeof schema.replies.$inferSelect, original: Message, r: { sure: boolean; returnDate?: Date | null; now: Date; everyone?: boolean }) {
  const { category, userId } = reply;
  const appId = original.applicationId;
  if (category === "opted_out") {
    // Somebody who clearly asks to be left alone is left alone by everyone on Miso
    const emails = new Set([reply.fromEmail.toLowerCase(), original.toEmail.toLowerCase()]);
    for (const email of emails) await suppress({ userId, email, reason: reply.angry ? "complaint" : "unsubscribe", scope: r.everyone ? "platform" : "user" });
    for (const email of emails) await stopSequence({ userId, toEmail: email }, "They asked not to be emailed");
    await stopSequence({ applicationId: appId }, "They asked not to be emailed");
    if (appId) await advanceStage(appId, "rejected", "they asked not to be emailed");
    if (reply.emailAccountId) await applyBrakes(reply.emailAccountId, r.now);
    return;
  }
  if (category === "out_of_office") {
    // Not an answer: wait until they're back, and give them two days to catch up
    if (appId) {
      const open = await db.select().from(schema.messages).where(and(eq(schema.messages.applicationId, appId), eq(schema.messages.toEmail, original.toEmail), eq(schema.messages.kind, "followup"), inArray(schema.messages.status, [...OPEN_MESSAGE_STATUSES])));
      for (const m of open) {
        const notBefore = r.returnDate ? new Date(r.returnDate.getTime() + 2 * DAY) : new Date((m.scheduledAt ?? r.now).getTime() + 5 * DAY);
        if (m.scheduledAt && m.scheduledAt >= notBefore) continue;
        await db.update(schema.messages).set({ scheduledAt: (await slotFor(m, notBefore)).at }).where(and(eq(schema.messages.id, m.id), eq(schema.messages.status, m.status)));
      }
    }
    return;
  }
  await db.update(schema.messages).set({ repliedAt: sql`coalesce(${schema.messages.repliedAt}, ${reply.receivedAt.toISOString()}::timestamptz)` }).where(eq(schema.messages.id, original.id));
  await stopSequence({ applicationId: appId }, THEY_REPLIED);
  await stopSequence({ userId, toEmail: original.toEmail }, THEY_REPLIED);
  // "Rejected" closes the application, so it has to be a clear no
  if (appId) await (category === "rejected" && r.sure ? advanceStage(appId, "rejected", "their answer was a no") : advanceStage(appId, "replied", "they replied"));
}

/** Core reply pipeline, shared by Gmail, Outlook, the hourly check and the dev simulator. */
export async function ingestInbound(account: EmailAccount, msg: InboundMessage, now = new Date()) {
  const from = addressOf(msg.from);
  if (from === account.email.toLowerCase()) return { ignored: "own message" };
  if (msg.isReceipt) return { ignored: "read receipt" };
  if (msg.isBounce) return handleBounce(account, msg);
  const original = await findOriginal(account, { ...msg, from });
  if (!original) return { ignored: "not a reply to outreach" };
  const same = and(eq(schema.replies.userId, account.userId), or(eq(schema.replies.providerMessageId, msg.providerMessageId), msg.rfcMessageId ? eq(schema.replies.rfcMessageId, msg.rfcMessageId) : undefined));
  if ((await db.select({ id: schema.replies.id }).from(schema.replies).where(same).limit(1)).length) return { ignored: "duplicate" };

  const c = await classifyReply(msg.subject, msg.body, now);
  if (msg.autoReply && !["opted_out", "out_of_office", "rejected"].includes(c.category)) c.category = "out_of_office"; // a machine can't be interested
  const [contact] = original.contactId ? await db.select().from(schema.contacts).where(eq(schema.contacts.id, original.contactId)) : [];
  const suggestion = await suggestionFor(account.userId, original, msg.body, c).catch((e) => {
    logger.warn("could not suggest a reply", { error: String(e) });
    return null;
  });
  const [reply] = await db
    .insert(schema.replies)
    .values({
      userId: account.userId,
      emailAccountId: account.id,
      messageId: original.id,
      applicationId: original.applicationId,
      fromEmail: from,
      subject: singleLine(msg.subject, 500),
      body: msg.body.slice(0, 100_000),
      receivedAt: msg.receivedAt,
      category: c.category,
      confidence: c.confidence,
      summary: c.summary,
      angry: c.angry,
      suggestedReply: suggestion,
      providerMessageId: msg.providerMessageId,
      rfcMessageId: msg.rfcMessageId,
    })
    .onConflictDoNothing()
    .returning();
  if (!reply) return { ignored: "duplicate" };

  const sure = c.confidence >= SURE_ENOUGH;
  // Practice mailboxes and mail that looks forged (spam folder) may only affect this one user
  const everyone = sure && account.provider !== "dev" && !msg.labels?.includes("SPAM");
  await applyCategory(reply, original, { sure, returnDate: c.returnDate, now, everyone });
  if (original.applicationId) await logEvent(original.applicationId, c.category === "out_of_office" ? "out_of_office" : "reply", { replyId: reply.id, category: c.category });
  const who = contact?.name ?? from;
  const referred = c.referral?.email && contact ? await saveReferral(account.userId, contact, c.referral) : null;
  if (c.leftCompany && contact) {
    await db.update(schema.contacts).set({ leftAt: now }).where(eq(schema.contacts.id, contact.id));
    await stopSequence({ userId: account.userId, toEmail: original.toEmail }, "They no longer work there");
    await notify(account.userId, { type: "reply", title: `${who} no longer works there`, body: referred ? `They point you to ${referred}.` : "We stopped the follow-ups. Pick someone else at the company.", link: `/companies/${contact.companyId}` });
    return { reply, category: c.category };
  }
  if (c.category === "out_of_office") return { reply, category: c.category };
  // Somebody who answers from this address obviously has it
  if (contact?.email?.toLowerCase() === from) await db.update(schema.contacts).set({ emailStatus: "valid", emailConfidence: 99, emailSource: "reply", verifiedAt: now }).where(eq(schema.contacts.id, contact.id));
  await notify(account.userId, { type: "reply", title: `${who} ${LABEL[c.category]}`, body: c.summary, link: `/inbox?reply=${reply.id}` });
  return { reply, category: c.category };
}

async function suggestionFor(userId: string, original: Message, body: string, c: Pick<ReplyReading, "category" | "asksForAvailability">): Promise<string | null> {
  if (!original.contactId || c.category === "out_of_office" || c.category === "opted_out") return null;
  const [ours] = await textsOf([original]);
  const [app] = original.applicationId ? await db.select({ jobId: schema.applications.jobId }).from(schema.applications).where(eq(schema.applications.id, original.applicationId)) : [];
  const ctx = await loadEmailContext(userId, original.contactId, { jobId: app?.jobId, tone: original.tone as Tone, previous: typeof ours === "string" ? { subject: original.subject, body: ours } : undefined, received: stripQuoted(body) });
  return suggestReply(ctx, { category: c.category, asksForAvailability: c.asksForAvailability, hasResumeFile: (await readResume(userId)) !== null });
}

/** "Talk to Sam, sam@acme.com": save Sam for this user only. We know the address was given, not that it works. */
async function saveReferral(userId: string, from: typeof schema.contacts.$inferSelect, referral: { name?: string; email?: string }): Promise<string | null> {
  const email = referral.email!.toLowerCase();
  if (!isValidEmailAddress(email) || email === from.email?.toLowerCase()) return null;
  const guess = email.split("@")[0].replace(/[._-]+/g, " ").replace(/\d+/g, "").replace(/\b\p{L}/gu, (m) => m.toUpperCase());
  const name = cleanPersonName(referral.name ?? "") ?? cleanPersonName(guess) ?? email;
  await db
    .insert(schema.contacts)
    .values({ companyId: from.companyId, name, email, emailStatus: "unknown", emailConfidence: 80, emailSource: "reply", role: "other", source: "referral", title: null, createdByUserId: userId, ownerUserId: userId, timezone: from.timezone })
    .onConflictDoNothing();
  return name;
}

/** "Unsubscribe" in the mail app or on our page: final, for every Miso user, and the sender hears why it stopped. */
export async function unsubscribeFrom(m: Message): Promise<void> {
  const again = await isSuppressed(m.userId, m.toEmail);
  await suppress({ userId: m.userId, email: m.toEmail, reason: "unsubscribe", scope: "platform" });
  await stopSequence({ userId: m.userId, toEmail: m.toEmail }, "They asked not to be emailed");
  if (m.applicationId) {
    await stopSequence({ applicationId: m.applicationId }, "They asked not to be emailed");
    await advanceStage(m.applicationId, "rejected", "they asked not to be emailed");
  }
  if (!again) await notify(m.userId, { type: "opt_out", title: `${m.toEmail} asked not to be emailed again`, body: "We stopped everything to them. Somebody else at the company may be a better person to ask.", link: m.applicationId ? `/tracker/${m.applicationId}` : "/outreach" });
}

/** The user says we read a reply wrong. Fix it and what followed from it. */
export async function correctCategory(userId: string, replyId: string, category: ReplyCategory) {
  const [reply] = await db.select().from(schema.replies).where(and(eq(schema.replies.id, replyId), eq(schema.replies.userId, userId)));
  if (!reply) return null;
  const [original] = reply.messageId ? await db.select().from(schema.messages).where(eq(schema.messages.id, reply.messageId)) : [];
  const [{ body }] = await withText([reply]);
  const text = classifyReplyHeuristic(reply.subject, body);
  const suggestedReply = original && body ? await suggestionFor(userId, original, body, { category, asksForAvailability: text.asksForAvailability }).catch(() => null) : reply.suggestedReply;
  const [u] = await db.update(schema.replies).set({ category, confidence: 1, suggestedReply }).where(eq(schema.replies.id, reply.id)).returning();
  if (reply.category === "opted_out" && category !== "opted_out") {
    // Only our own guess is taken back. A clear "stop" covers all of Miso, and no user can lift that
    await db
      .delete(schema.suppressions)
      .where(and(eq(schema.suppressions.userId, userId), eq(schema.suppressions.scope, "user"), inArray(schema.suppressions.reason, ["unsubscribe", "complaint"]), inArray(schema.suppressions.email, [reply.fromEmail.toLowerCase(), original?.toEmail.toLowerCase() ?? ""])));
  }
  if (original) {
    // Wrongly closed because we misread a "no": open it again before applying the right reading
    if (["rejected", "opted_out"].includes(reply.category) && category !== "rejected" && category !== "opted_out" && original.applicationId) {
      const [reopened] = await db.update(schema.applications).set({ stage: "replied", updatedAt: new Date() }).where(and(eq(schema.applications.id, original.applicationId), eq(schema.applications.stage, "rejected"))).returning();
      if (reopened) await logEvent(original.applicationId, "stage_changed", { from: "rejected", to: "replied", reason: "you corrected how we read the reply" });
    }
    if (category === "out_of_office") {
      // It wasn't an answer after all: count it out again and bring back the follow-ups it stopped
      await db.update(schema.messages).set({ repliedAt: null }).where(eq(schema.messages.id, original.id));
      await db
        .update(schema.messages)
        .set({ status: "planned", body: "", error: null, evidence: [], attempts: 0, claimedAt: null })
        .where(and(eq(schema.messages.parentId, original.id), eq(schema.messages.kind, "followup"), eq(schema.messages.status, "cancelled"), sql`(${schema.messages.error} = ${THEY_REPLIED} or ${schema.messages.error} like 'reply:%')`)); // the second is how older rows say it
    }
    await applyCategory(u, original, { sure: true, returnDate: parseReturnDate(body, new Date()), now: new Date() });
  }
  return u;
}

// ------------------------------------------------------------------ brakes and health
/** Stop a mailbox by itself when people complain or addresses keep bouncing, and tell the user why. */
export async function applyBrakes(accountId: string, now = new Date()): Promise<string | null> {
  const [account] = await db.select().from(schema.emailAccounts).where(eq(schema.emailAccounts.id, accountId));
  if (!account || account.status !== "active") return null;
  const since = new Date(Math.max(now.getTime() - 7 * DAY, account.resumedAt?.getTime() ?? 0));
  // The latest 50 automatic emails since the user last resumed
  const recent = await db
    .select({ status: schema.messages.status })
    .from(schema.messages)
    .where(and(eq(schema.messages.emailAccountId, accountId), ne(schema.messages.kind, "reply"), inArray(schema.messages.status, ["sent", "bounced"]), gte(schema.messages.sentAt, since)))
    .orderBy(newestFirst)
    .limit(50);
  const [week] = await db.select({ n: sql<number>`count(*)::int` }).from(schema.messages).where(and(eq(schema.messages.emailAccountId, accountId), ne(schema.messages.kind, "reply"), inArray(schema.messages.status, ["sent", "bounced"]), gte(schema.messages.sentAt, since)));
  const upset = await db
    .select({ category: schema.replies.category, angry: schema.replies.angry })
    .from(schema.replies)
    .where(and(eq(schema.replies.emailAccountId, accountId), gte(schema.replies.receivedAt, since), or(eq(schema.replies.category, "opted_out"), eq(schema.replies.angry, true))));
  const complaints = upset.filter((r) => r.angry).length;
  const bounced = recent.filter((r) => r.status === "bounced").length;
  const reason = brakeReason({ recentSent: recent.length, recentBounced: bounced, complaints: 0, optOuts: 0 }) ?? brakeReason({ recentSent: week.n, recentBounced: 0, complaints, optOuts: upset.length - complaints });
  if (!reason) return null;
  const [paused] = await db.update(schema.emailAccounts).set({ status: "paused", pauseReason: reason }).where(and(eq(schema.emailAccounts.id, accountId), eq(schema.emailAccounts.status, "active"))).returning();
  if (!paused) return null;
  await notify(account.userId, { type: "mailbox", title: `We paused ${account.email}`, body: reason, link: "/deliverability" });
  return reason;
}

export async function recomputeHealth(accountId: string) {
  const since = new Date(Date.now() - 30 * DAY);
  const [stats] = await db
    .select({
      sent: sql<number>`count(*) filter (where ${schema.messages.status} in ('sent','bounced'))::int`,
      bounced: sql<number>`count(*) filter (where ${schema.messages.status} = 'bounced')::int`,
      replies: sql<number>`count(*) filter (where ${schema.messages.repliedAt} is not null)::int`,
    })
    .from(schema.messages)
    .where(and(eq(schema.messages.emailAccountId, accountId), ne(schema.messages.kind, "reply"), gte(schema.messages.sentAt, since)));
  const [complaints] = await db.select({ n: sql<number>`count(*)::int` }).from(schema.replies).where(and(eq(schema.replies.emailAccountId, accountId), eq(schema.replies.angry, true), gte(schema.replies.receivedAt, since)));
  const [check] = await db.select().from(schema.deliverabilityChecks).where(eq(schema.deliverabilityChecks.emailAccountId, accountId)).orderBy(desc(schema.deliverabilityChecks.createdAt)).limit(1);
  const tests = await db.select().from(schema.placementTests).where(and(eq(schema.placementTests.emailAccountId, accountId), gte(schema.placementTests.createdAt, since)));
  const decided = tests.filter((t) => t.result === "inbox" || t.result === "spam");
  const r = check?.result as { spf?: { ok: boolean }; dkim?: { ok: boolean }; dmarc?: { ok: boolean } } | undefined;
  const health = inboxHealthScore({
    sent: stats?.sent ?? 0,
    bounced: stats?.bounced ?? 0,
    replies: stats?.replies ?? 0,
    spamReports: complaints?.n ?? 0,
    spfOk: r?.spf?.ok,
    dkimOk: r?.dkim?.ok,
    dmarcOk: r?.dmarc?.ok,
    spamPlacementRate: decided.length ? decided.filter((t) => t.result === "spam").length / decided.length : undefined,
  });
  await db.update(schema.emailAccounts).set({ healthScore: health.score }).where(eq(schema.emailAccounts.id, accountId));
  logger.debug("health recomputed", { accountId, score: health.score });
  return { ...health, stats };
}
