import { REPLY_CATEGORIES, singleLine, stripQuoted } from "shared";
import { and, desc, eq, inArray, sql } from "drizzle-orm";
import { Router, type Request, type Response } from "express";
import { z } from "zod";
import { me } from "../lib/auth";
import { config } from "../config";
import { db, schema } from "db";
import { decrypt, randomToken, safeEqual } from "../lib/crypto";
import { badRequest, forbidden, notFound } from "../lib/errors";
import { WebLink } from "../lib/http";
import { escapeHtml } from "../services/mail/mime";
import { logger } from "../lib/logger";
import { answer, bookingLinks, bookInterview, openAnswers } from "../services/answers";
import { outlookClientState } from "../services/mail/providers";
import { correctCategory, ingestInbound, unsubscribeFrom } from "../services/replies";
import { UNDO_MS, type ConfirmCode } from "../services/sequencer";
import { suppress } from "../services/suppression";
import { trySync } from "../services/sync";
import { openReplies, withText } from "../services/texts";
import { sendingNote } from "./outreach";

export const inboxRouter = Router();

/** The list: who wrote and what it comes down to. What they wrote comes when one is opened. */
inboxRouter.get("/", async (req, res) => {
  const user = me(req);
  const { category } = z.object({ category: z.enum(REPLY_CATEGORIES).optional() }).parse(req.query);
  const rows = await db
    .select({ reply: schema.replies, message: schema.messages, contact: schema.contacts, company: schema.companies })
    .from(schema.replies)
    .leftJoin(schema.messages, eq(schema.replies.messageId, schema.messages.id))
    .leftJoin(schema.contacts, eq(schema.messages.contactId, schema.contacts.id))
    .leftJoin(schema.companies, eq(schema.contacts.companyId, schema.companies.id))
    .where(and(eq(schema.replies.userId, user.id), category ? eq(schema.replies.category, category) : undefined))
    .orderBy(desc(schema.replies.receivedAt))
    .limit(200);
  const answers = await openAnswers(user.id);
  res.json({
    items: rows.map(({ reply: { body, ...reply }, ...r }) => ({
      ...reply,
      preview: reply.summary ?? singleLine(stripQuoted(body), 160),
      original: r.message ? { id: r.message.id, subject: r.message.subject, sentAt: r.message.sentAt } : null,
      contact: r.contact,
      company: r.company,
      // What the user already wrote back and that hasn't left yet
      answer: answers.find((a) => a.parentId === reply.messageId && a.toEmail === reply.fromEmail) ?? null,
    })),
  });
});

/** What they wrote, and what it answers. Older texts come out of the user's own mailbox. */
inboxRouter.get("/:id", async (req, res) => {
  const [reply] = await openReplies(and(eq(schema.replies.userId, me(req).id), eq(schema.replies.id, req.params.id)));
  if (!reply) throw notFound("Reply not found");
  const [original] = reply.messageId ? await withText(await db.select().from(schema.messages).where(eq(schema.messages.id, reply.messageId))) : [];
  res.json({ body: reply.body, textNote: reply.textNote, original: original ? { body: original.body, textNote: original.textNote } : null });
});

inboxRouter.post("/:id/handled", async (req, res) => {
  const [r] = await db.update(schema.replies).set({ handled: true }).where(and(eq(schema.replies.id, req.params.id), eq(schema.replies.userId, me(req).id))).returning();
  if (!r) throw notFound("Reply not found");
  res.json({ reply: r });
});

/** "You read this one wrong": fix the category and everything that followed from it. */
inboxRouter.post("/:id/category", async (req, res) => {
  const { category } = z.object({ category: z.enum(REPLY_CATEGORIES) }).parse(req.body);
  const reply = await correctCategory(me(req).id, req.params.id, category);
  if (!reply) throw notFound("Reply not found");
  res.json({ reply });
});

/** Answer in the same thread, usually starting from the suggested draft. Leaves after the undo time. */
inboxRouter.post("/:id/respond", async (req, res) => {
  const user = me(req);
  const body = z
    .object({ body: z.string().trim().min(1).max(20_000), sendNow: z.boolean().optional(), attachResume: z.boolean().optional(), confirm: z.array(z.string().max(40)).max(20).optional() })
    .parse(req.body);
  const message = await answer(user, req.params.id, { ...body, confirm: body.confirm as ConfirmCode[] | undefined });
  res.status(201).json({ message, undoUntil: message.approvedAt ? new Date(message.approvedAt.getTime() + UNDO_MS) : null, note: await sendingNote(user, message.emailAccountId) });
});

/** Mark that a meeting was booked, moving the card to Interview. */
inboxRouter.post("/:id/interview", async (req, res) => {
  const { at, link } = z.object({ at: z.iso.datetime({ offset: true }).optional(), link: WebLink("Enter the meeting's web address, like https://meet.google.com/abc").optional() }).parse(req.body ?? {});
  await bookInterview(me(req), req.params.id, { at: at ? new Date(at) : undefined, link });
  res.json({ ok: true });
});

/** Booking helpers: the user's own booking page and a Google Calendar "add event" link. */
inboxRouter.get("/:id/booking-links", async (req, res) => {
  res.json(await bookingLinks(me(req), req.params.id));
});

/** Dev/testing: simulate an inbound reply without a real mailbox. */
inboxRouter.post("/simulate", async (req, res) => {
  if (config.NODE_ENV === "production") throw forbidden("Not available in production");
  const user = me(req);
  const body = z.object({ messageId: z.uuid(), body: z.string().min(1), subject: z.string().optional(), bounce: z.boolean().optional() }).parse(req.body);
  const [msg] = await db.select().from(schema.messages).where(and(eq(schema.messages.id, body.messageId), eq(schema.messages.userId, user.id)));
  if (!msg?.emailAccountId) throw badRequest("Message hasn't been sent from a mailbox");
  const [account] = await db.select().from(schema.emailAccounts).where(eq(schema.emailAccounts.id, msg.emailAccountId));
  const result = await ingestInbound(account, {
    providerMessageId: `sim-${randomToken(8)}`,
    threadId: msg.providerThreadId ?? undefined,
    from: body.bounce ? "mailer-daemon@googlemail.com" : msg.toEmail,
    subject: body.subject ?? (body.bounce ? "Delivery Status Notification (Failure)" : `Re: ${msg.subject}`),
    body: body.bounce ? `Final-Recipient: rfc822; ${msg.toEmail}\nStatus: 5.1.1\n${body.body}` : body.body,
    receivedAt: new Date(),
    isBounce: Boolean(body.bounce),
  });
  res.json(result);
});

// ---------------------------------------------------------------- Webhooks (no session auth)
/** "Something changed in this mailbox." We only take that as a hint to go and look; the hourly check covers a lost one. */
export async function syncByEmail(emailAddress: string): Promise<number> {
  const accounts = await db
    .select()
    .from(schema.emailAccounts)
    .where(and(eq(schema.emailAccounts.email, emailAddress.trim().toLowerCase()), eq(schema.emailAccounts.provider, "gmail"), inArray(schema.emailAccounts.status, ["active", "paused"])));
  for (const a of accounts) await trySync(a);
  return accounts.length;
}

/** Gmail → Pub/Sub push subscription. Body: { message: { data: base64({emailAddress, historyId}) } } */
export function gmailWebhook(req: Request, res: Response) {
  const token = config.GOOGLE_PUBSUB_VERIFICATION_TOKEN;
  if (token ? !safeEqual(String(req.query.token ?? ""), token) : config.NODE_ENV === "production") return res.status(403).end();
  res.status(204).end(); // always ack so Pub/Sub doesn't retry forever
  let address: unknown;
  try {
    address = (JSON.parse(Buffer.from(String(req.body?.message?.data ?? ""), "base64").toString("utf8")) as { emailAddress?: unknown }).emailAddress;
  } catch {
    return;
  }
  if (typeof address === "string") syncByEmail(address).catch((e) => logger.warn("gmail webhook error", { error: String(e) }));
}

/** Microsoft Graph change notifications. Handles the validation handshake too. */
export async function outlookWebhook(req: Request, res: Response) {
  if (typeof req.query.validationToken === "string") return res.type("text/plain").send(req.query.validationToken);
  const notes = (Array.isArray(req.body?.value) ? req.body.value : []) as { subscriptionId?: unknown; clientState?: unknown }[];
  res.status(202).end();
  const ids = [...new Set(notes.slice(0, 200).map((n) => n.subscriptionId).filter((x): x is string => typeof x === "string"))];
  if (!ids.length) return;
  try {
    const accounts = await db.select().from(schema.emailAccounts).where(and(eq(schema.emailAccounts.provider, "outlook"), inArray(schema.emailAccounts.subscriptionId, ids), inArray(schema.emailAccounts.status, ["active", "paused"])));
    for (const a of accounts) if (notes.some((n) => n.subscriptionId === a.subscriptionId && safeEqual(String(n.clientState ?? ""), outlookClientState(a.id)))) await trySync(a);
  } catch (e) {
    logger.warn("outlook webhook error", { error: String(e) });
  }
}

const PIXEL = Buffer.from("R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7", "base64");

export async function openPixel(req: Request, res: Response) {
  const id = String(req.params.id).replace(/\.gif$/, "");
  // Ignore opens in the first 10 seconds after sending: those are usually our own client prefetching.
  await db
    .update(schema.messages)
    .set({ openedAt: sql`coalesce(${schema.messages.openedAt}, now())`, openCount: sql`${schema.messages.openCount} + 1` })
    .where(and(eq(schema.messages.trackingId, id), sql`(${schema.messages.sentAt} is null or ${schema.messages.sentAt} < now() - interval '10 seconds')`))
    .catch((e) => logger.warn("could not count an open", { error: String(e) }));
  res.set({ "content-type": "image/gif", "cache-control": "no-store, max-age=0" }).send(PIXEL);
}

const page = (body: string) =>
  `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>Miso</title><body style="font-family:system-ui,sans-serif;max-width:32rem;margin:4rem auto;padding:0 1rem;line-height:1.5;color:#1c1917">${body}</body></html>`;

const SOURCE: Record<string, string> = {
  published: "your company's website or job post, where your address is printed",
  api: "a business contact directory",
  smtp: "your name and the way your company writes its email addresses",
  guess: "your name and the way your company writes its email addresses",
  reply: "a colleague, who suggested writing to you",
  user: "the sender, who already had it",
};

/** Who the link was made for. The email itself is gone once its sender has closed their account. */
function addressIn(req: Request): string | null {
  try {
    return decrypt(String(req.params.to));
  } catch {
    return null;
  }
}
const brokenLink = (res: Response) =>
  res
    .status(404)
    .type("html")
    .send(page(`<h1 style="font-size:1.25rem">We can't tell who this link is for</h1><p>Part of it may be missing. Or the person who wrote to you has closed their account, and then they can't write to you through Miso any more.</p><p>To be sure that nobody else does, <a href="${config.APP_URL}/privacy">tell us your address</a>.</p>`));

/**
 * Why did I get this, and how do I make it stop? A GET only shows a button, because link scanners in
 * corporate mail open every link.
 */
export async function unsubscribePage(req: Request, res: Response) {
  const id = String(req.params.id).replace(/[^A-Za-z0-9_-]/g, "");
  const to = addressIn(req);
  const [m] = await db
    .select({ sender: schema.users.name, to: schema.messages.toEmail, sentAt: schema.messages.sentAt, source: schema.contacts.emailSource })
    .from(schema.messages)
    .innerJoin(schema.users, eq(schema.messages.userId, schema.users.id))
    .leftJoin(schema.contacts, eq(schema.messages.contactId, schema.contacts.id))
    .where(eq(schema.messages.trackingId, id));
  if (!m && !to) return brokenLink(res);
  const from = m?.source && SOURCE[m.source];
  const why = m
    ? `<p><b>${escapeHtml(m.sender)}</b> wrote to <b>${escapeHtml(m.to)}</b>${m.sentAt ? ` on ${m.sentAt.toISOString().slice(0, 10)}` : ""} to ask about a job. They used Miso to write the email and sent it from their own mailbox.</p>${from ? `<p>We got your address from ${from}.</p>` : ""}`
    : `<p>Somebody used Miso to write to <b>${escapeHtml(to!)}</b> about a job. They have closed their account since.</p>`;
  res
    .type("html")
    .send(page(`<h1 style="font-size:1.25rem">Don't want these emails?</h1>${why}<form method="post" action="/api/t/u/${id}${to ? `/${String(req.params.to)}` : ""}"><button style="padding:.6rem 1rem;border-radius:8px;border:1px solid #a8a29e;background:#1c1917;color:#fff;font:inherit;cursor:pointer">Unsubscribe</button></form><p style="font-size:.875rem;color:#57534e">This stops emails from everyone who uses Miso, not only this sender.</p>`));
}

/** RFC 8058 one-click unsubscribe (POST from the mail client or the confirmation page). */
export async function unsubscribe(req: Request, res: Response) {
  const [m] = await db.select().from(schema.messages).where(eq(schema.messages.trackingId, String(req.params.id)));
  const to = addressIn(req);
  if (m) await unsubscribeFrom(m);
  else if (to) await suppress({ userId: null, email: to, reason: "unsubscribe", scope: "platform" });
  else return brokenLink(res);
  res.type("html").send(page(`<h1 style="font-size:1.25rem">Done</h1><p>You won't get any more emails through Miso. Sorry for the interruption.</p>`));
}
