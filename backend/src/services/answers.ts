import { nextSendTime, OPEN_MESSAGE_STATUSES, pickTimezone } from "shared";
import { and, desc, eq, gt, inArray, or } from "drizzle-orm";
import { db, schema } from "db";
import { randomToken } from "../lib/crypto";
import { badRequest, notFound } from "../lib/errors";
import { readResume } from "../lib/storage";
import { advanceStage, logEvent } from "./applications";
import { ensurePrepPack } from "./prep";
import { approveMessage, defaultAccount, lockUser, ownAccount, type ConfirmCode, type Message } from "./sequencer";

type User = typeof schema.users.$inferSelect;
type Reply = typeof schema.replies.$inferSelect;
const HOUR = 3_600_000;

export async function ownReply(userId: string, id: string): Promise<Reply> {
  const [r] = await db.select().from(schema.replies).where(and(eq(schema.replies.id, id), eq(schema.replies.userId, userId)));
  if (!r) throw notFound("Reply not found");
  return r;
}

/** The user's own answers to a reply that haven't left yet. */
export const openAnswers = async (userId: string): Promise<Message[]> =>
  db
    .select()
    .from(schema.messages)
    .where(and(eq(schema.messages.userId, userId), eq(schema.messages.kind, "reply"), inArray(schema.messages.status, [...OPEN_MESSAGE_STATUSES, "sending"])))
    .orderBy(desc(schema.messages.createdAt));

export interface AnswerInput {
  body: string;
  /** False: wait for a good hour on their clock instead of sending it right after the undo time. */
  sendNow?: boolean;
  attachResume?: boolean;
  confirm?: ConfirmCode[];
}

/**
 * Answer in the same conversation, from the same mailbox. If something needs a look first the text is
 * kept, so trying again changes that answer instead of adding a second one.
 */
export async function answer(user: User, replyId: string, input: AnswerInput): Promise<Message> {
  const reply = await ownReply(user.id, replyId);
  const [original] = reply.messageId ? await db.select().from(schema.messages).where(eq(schema.messages.id, reply.messageId)) : [];
  if (!original) throw badRequest("The email this answers was removed, so we can't put your answer in the conversation. Write it from your mail app instead.");
  const account = (original.emailAccountId ? await ownAccount(user.id, original.emailAccountId).catch(() => null) : null) ?? (await defaultAccount(user.id));
  if (!account) throw badRequest("Connect a Gmail or Outlook account before sending.");
  const hasResume = (await readResume(user.id)) !== null;
  if (input.attachResume && !hasResume) throw badRequest("Upload your resume on your profile first, so we can attach it.");
  const attachResume = input.attachResume ?? (reply.category === "asked_for_resume" && hasResume);

  const m = await db.transaction(async (tx) => {
    await lockUser(tx, user.id);
    const mine = and(eq(schema.messages.userId, user.id), eq(schema.messages.kind, "reply"), eq(schema.messages.parentId, original.id), eq(schema.messages.toEmail, reply.fromEmail));
    const [waiting] = await tx.select().from(schema.messages).where(and(mine, inArray(schema.messages.status, ["draft", "pending_approval", "held", "failed"]))).orderBy(desc(schema.messages.createdAt)).limit(1);
    if (waiting) return (await tx.update(schema.messages).set({ attachResume, emailAccountId: account.id }).where(eq(schema.messages.id, waiting.id)).returning())[0];
    // A second click on "Send" is the same answer, not another one
    const recent = await tx
      .select()
      .from(schema.messages)
      .where(and(mine, or(inArray(schema.messages.status, ["scheduled", "sending"]), and(eq(schema.messages.status, "sent"), gt(schema.messages.createdAt, new Date(Date.now() - 10 * 60_000))))));
    const same = recent.find((m) => m.body === input.body);
    if (same) return same;
    const [row] = await tx
      .insert(schema.messages)
      .values({
        userId: user.id,
        applicationId: original.applicationId,
        contactId: original.contactId,
        emailAccountId: account.id,
        toEmail: reply.fromEmail,
        kind: "reply",
        parentId: original.id,
        step: original.step + 1,
        subject: /^re:/i.test(reply.subject) ? reply.subject : `Re: ${reply.subject || original.subject.replace(/^(?:re:\s*)+/i, "")}`,
        body: input.body,
        textBy: "user",
        tone: original.tone,
        templateKey: "manual:response",
        status: "pending_approval",
        providerThreadId: original.providerThreadId,
        trackingId: randomToken(12),
        attachResume,
      })
      .returning();
    return row;
  });
  const sent = m.status === "pending_approval" || m.status === "held" || m.status === "draft" || m.status === "failed" ? await approveMessage(user, m.id, { body: input.body, sendNow: input.sendNow, confirm: input.confirm }) : m;
  await db.update(schema.replies).set({ handled: true }).where(eq(schema.replies.id, reply.id));
  return sent;
}

/** A call is booked: move the card, get the prep ready, and remind the user the day and the hour before. */
export async function bookInterview(user: User, replyId: string, input: { at?: Date; link?: string }): Promise<void> {
  const reply = await ownReply(user.id, replyId);
  const applicationId = reply.applicationId;
  if (!applicationId) throw notFound("This reply isn't linked to an application");
  await advanceStage(applicationId, "interview", "meeting booked");
  await logEvent(applicationId, "interview_scheduled", { at: input.at?.toISOString(), link: input.link });
  await db.update(schema.replies).set({ handled: true }).where(eq(schema.replies.id, reply.id));
  if (input.at) await remindBefore(user, applicationId, input.at, input.link);
  void ensurePrepPack(user, applicationId);
}

async function remindBefore(user: User, applicationId: string, at: Date, link?: string) {
  const [app] = await db
    .select({ company: schema.companies.name })
    .from(schema.applications)
    .innerJoin(schema.companies, eq(schema.applications.companyId, schema.companies.id))
    .where(eq(schema.applications.id, applicationId));
  const [profile] = await db.select({ tz: schema.profiles.timezone }).from(schema.profiles).where(eq(schema.profiles.userId, user.id));
  const tz = pickTimezone(profile?.tz) ?? "UTC";
  const when = new Intl.DateTimeFormat("en-GB", { timeZone: tz, weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZoneName: "short" }).format(at);
  const text = `Interview with ${app?.company ?? "them"}, ${when}${link ? ` (${link})` : ""}`;
  // A new time replaces the old one
  await db.update(schema.reminders).set({ done: true }).where(and(eq(schema.reminders.applicationId, applicationId), eq(schema.reminders.done, false), eq(schema.reminders.kind, "interview")));
  const due = [24, 1].map((h) => new Date(at.getTime() - h * HOUR)).filter((d) => d.getTime() > Date.now());
  if (due.length) await db.insert(schema.reminders).values(due.map((dueAt) => ({ userId: user.id, applicationId, kind: "interview" as const, text, dueAt })));
}

/** The user's own booking page, and a calendar entry at a sensible hour on their clock. */
export async function bookingLinks(user: User, replyId: string): Promise<{ calCom: string | null; googleCalendar: string }> {
  const reply = await ownReply(user.id, replyId);
  const [profile] = await db.select({ tz: schema.profiles.timezone, bookingUrl: schema.profiles.bookingUrl }).from(schema.profiles).where(eq(schema.profiles.userId, user.id));
  const tz = pickTimezone(profile?.tz) ?? "UTC";
  const start = nextSendTime(tz, new Date(Date.now() + 24 * HOUR), { startHour: 11, endHour: 17, weekdaysOnly: true, preferredHour: 11 }, 0);
  start.setUTCSeconds(0, 0);
  const fmt = (d: Date) => d.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
  const query = new URLSearchParams({ action: "TEMPLATE", text: `Call: ${reply.subject.replace(/^(?:re:\s*)+/i, "")}`, dates: `${fmt(start)}/${fmt(new Date(start.getTime() + HOUR / 2))}`, add: reply.fromEmail, details: "Booked from Miso" });
  return { calCom: profile?.bookingUrl ?? null, googleCalendar: `https://calendar.google.com/calendar/render?${query}` };
}
