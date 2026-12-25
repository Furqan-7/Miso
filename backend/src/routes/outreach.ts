import { checkSpam, DEFAULT_SEQUENCE, DEFAULT_SEND_WINDOW, MESSAGE_STATUSES, TONES, type MessageStatus } from "shared";
import { and, desc, eq, inArray, sql } from "drizzle-orm";
import { Router } from "express";
import { z } from "zod";
import { me } from "../lib/auth";
import { db, schema } from "db";
import { logger } from "../lib/logger";
import { logEvent, upsertApplication } from "../services/applications";
import { assertMode, campaignTargets, deleteCampaign, ownCampaign, runLaunch, startLaunch, updateCampaign } from "../services/campaigns";
import { visibleContact } from "../services/contacts";
import { writeNow } from "../services/followups";
import { autopilotOf, earlierEmails, factsFor, runGate } from "../services/gate";
import { sendingSwitch } from "../services/platform";
import { attachedPage } from "../services/proof";
import { approveAll, approveMessage, cancelMessage, draftEmail, editMessage, ownAccount, ownMessage, regenerateMessage, setPaused, undoApproval, UNDO_MS, type ConfirmCode } from "../services/sequencer";
import { withText } from "../services/texts";
import { generateCoverLetter, generateEmail, generateLinkedIn, loadEmailContext } from "../services/writer";

export const outreachRouter = Router();

const withSpam = (message: { subject: string; body: string }) => ({ message, spam: checkSpam(message.subject, message.body) });

outreachRouter.post("/drafts", async (req, res) => {
  const body = z.object({ contactId: z.uuid(), jobId: z.uuid().optional(), tone: z.enum(TONES).optional() }).parse(req.body);
  res.status(201).json(withSpam(await draftEmail(me(req), body)));
});

const Statuses = z.string().transform((s) => s.split(",").filter(Boolean)).pipe(z.array(z.enum(MESSAGE_STATUSES)));

outreachRouter.get("/messages", async (req, res) => {
  const { status, applicationId, sample } = z.object({ status: Statuses.optional(), applicationId: z.uuid().optional(), sample: z.stringbool().optional() }).parse(req.query);
  const rows = await db
    .select({ message: schema.messages, contact: schema.contacts, company: schema.companies })
    .from(schema.messages)
    .leftJoin(schema.contacts, eq(schema.messages.contactId, schema.contacts.id))
    .leftJoin(schema.companies, eq(schema.contacts.companyId, schema.companies.id))
    .where(
      and(
        eq(schema.messages.userId, me(req).id),
        status?.length ? inArray(schema.messages.status, status as MessageStatus[]) : undefined,
        applicationId ? eq(schema.messages.applicationId, applicationId) : undefined,
        sample ? eq(schema.messages.sample, true) : undefined,
      ),
    )
    .orderBy(desc(schema.messages.createdAt))
    .limit(200);
  res.json({ items: rows.map((r) => ({ ...r.message, contact: r.contact, company: r.company })) });
});

/** One email with the reasons behind it: every check, every source, who said yes and when. */
outreachRouter.get("/messages/:id", async (req, res) => {
  const m = await ownMessage(me(req).id, req.params.id);
  const [contact] = m.contactId ? await db.select().from(schema.contacts).where(eq(schema.contacts.id, m.contactId)) : [];
  const [company] = contact ? await db.select().from(schema.companies).where(eq(schema.companies.id, contact.companyId)) : [];
  const [job] = m.applicationId
    ? await db
        .select({ id: schema.jobs.id, title: schema.jobs.title, url: schema.jobs.url, closedAt: schema.jobs.closedAt })
        .from(schema.applications)
        .innerJoin(schema.jobs, eq(schema.applications.jobId, schema.jobs.id))
        .where(eq(schema.applications.id, m.applicationId))
    : [];
  const [mailbox] = m.emailAccountId ? await db.select({ id: schema.emailAccounts.id, email: schema.emailAccounts.email, status: schema.emailAccounts.status }).from(schema.emailAccounts).where(eq(schema.emailAccounts.id, m.emailAccountId)) : [];
  // Still waiting: how it looks right now. Already out: the checks as they stood when it left
  const open = ["draft", "pending_approval", "held", "scheduled"].includes(m.status);
  const facts = open ? await factsFor(m) : null;
  const gate = facts ? await runGate(m, { approvedBy: m.approvedBy ?? "user", facts }) : null;
  const [message, ...before] = await withText([m, ...(await earlierEmails(m))]);
  const earlier = before.map((e) => ({ id: e.id, subject: e.subject, body: e.body, textNote: e.textNote, sentAt: e.sentAt, step: e.step, kind: e.kind }));
  const page = await attachedPage(m);
  res.json({ message: { ...message, evidence: facts?.evidence ?? m.evidence }, page: page && { id: page.id, headline: page.content.headline }, contact: contact ?? null, company: company ?? null, job: job ?? null, mailbox: mailbox ?? null, earlier, checks: gate?.checks ?? m.checks, issues: gate?.issues ?? [] });
});

outreachRouter.patch("/messages/:id", async (req, res) => {
  const body = z.object({ subject: z.string().trim().min(1).max(300).optional(), body: z.string().trim().min(1).max(20_000).optional(), attachProof: z.literal(false).optional() }).parse(req.body);
  res.json(withSpam(await editMessage(me(req), req.params.id, body)));
});

// Before "/messages/:id/approve", so "approve-all" isn't read as an id
outreachRouter.post("/messages/approve-all", async (req, res) => {
  res.json(await approveAll(me(req)));
});

outreachRouter.post("/messages/:id/approve", async (req, res) => {
  const body = z
    .object({ subject: z.string().max(300).optional(), body: z.string().max(20_000).optional(), sendNow: z.boolean().optional(), confirm: z.array(z.string().max(40)).max(20).optional() })
    .parse(req.body ?? {});
  const message = await approveMessage(me(req), req.params.id, { ...body, confirm: body.confirm as ConfirmCode[] | undefined });
  res.json({ message, undoUntil: new Date(message.approvedAt!.getTime() + UNDO_MS), note: await sendingNote(me(req), message.emailAccountId) });
});

outreachRouter.post("/messages/:id/undo", async (req, res) => {
  res.json({ message: await undoApproval(me(req), req.params.id) });
});

outreachRouter.post("/messages/:id/cancel", async (req, res) => {
  res.json({ message: await cancelMessage(me(req), req.params.id) });
});

outreachRouter.post("/messages/:id/regenerate", async (req, res) => {
  const { tone } = z.object({ tone: z.enum(TONES).optional() }).parse(req.body ?? {});
  res.json(withSpam(await regenerateMessage(me(req), req.params.id, tone)));
});

/** Write a planned follow-up now, instead of on the day it goes out. */
outreachRouter.post("/messages/:id/write", async (req, res) => {
  res.json(withSpam(await writeNow(me(req), req.params.id)));
});

outreachRouter.post("/spam-check", (req, res) => {
  const { subject, body } = z.object({ subject: z.string().max(1000), body: z.string().max(50_000) }).parse(req.body);
  res.json(checkSpam(subject, body));
});

/** Approved, but something still keeps it from leaving. Null when nothing does. */
export async function sendingNote(user: { id: string; sendingPaused: boolean }, accountId: string | null): Promise<string | null> {
  const off = await sendingSwitch();
  if (off.off) return `Sending is off for everyone right now${off.reason ? `: ${off.reason}` : ""}. Your email goes out when it's back on.`;
  if (user.sendingPaused) return "You paused all sending. This goes out when you resume.";
  const [a] = accountId ? await db.select().from(schema.emailAccounts).where(eq(schema.emailAccounts.id, accountId)) : [];
  if (a?.status === "error") return `${a.email} is disconnected. This goes out when you connect it again.`;
  if (a?.status === "paused") return `${a.email} is paused. This goes out when you resume it.`;
  return null;
}

/** LinkedIn connection notes / DMs and cover letters: generated here, copied and sent by the user. */
outreachRouter.post("/generate", async (req, res) => {
  const user = me(req);
  const body = z.object({ kind: z.enum(["linkedin_note", "linkedin_dm", "cover_letter"]), contactId: z.uuid(), jobId: z.uuid().optional(), tone: z.enum(TONES).default("casual") }).parse(req.body);
  const contact = await visibleContact(user.id, body.contactId);
  const ctx = await loadEmailContext(user.id, contact.id, { jobId: body.jobId, tone: body.tone });
  const content = body.kind === "cover_letter" ? await generateCoverLetter(user, ctx) : await generateLinkedIn(user, ctx, body.kind);
  const app = await upsertApplication({ userId: user.id, companyId: contact.companyId, jobId: body.jobId, contactId: contact.id });
  const [draft] = await db.insert(schema.outreachDrafts).values({ userId: user.id, applicationId: app.id, contactId: contact.id, kind: body.kind, content }).returning();
  await logEvent(app.id, `${body.kind}_generated`, { draftId: draft.id });
  res.status(201).json({ draft });
});

outreachRouter.get("/generated", async (req, res) => {
  const rows = await db.select().from(schema.outreachDrafts).where(eq(schema.outreachDrafts.userId, me(req).id)).orderBy(desc(schema.outreachDrafts.createdAt)).limit(100);
  res.json({ items: rows });
});

/** Subject-line A/B preview for a contact without saving. */
outreachRouter.post("/subjects", async (req, res) => {
  const user = me(req);
  const body = z.object({ contactId: z.uuid(), jobId: z.uuid().optional(), tone: z.enum(TONES).default("casual") }).parse(req.body);
  const gen = await generateEmail(user, await loadEmailContext(user.id, body.contactId, { jobId: body.jobId, tone: body.tone }));
  res.json({ subjects: gen.subjects });
});

// ------------------------------------------------------------------ campaigns
export const campaignsRouter = Router();

const Fields = {
  name: z.string().trim().min(1).max(200),
  mode: z.enum(["approval", "autopilot"]),
  tone: z.enum(TONES),
  filters: z.object({
    query: z.string().max(200).optional(),
    minScore: z.number().min(0).max(100).optional(),
    roles: z.array(z.string().max(100)).max(50).optional(),
    companySizes: z.array(z.string().max(100)).max(50).optional(),
    sources: z.array(z.string().max(100)).max(50).optional(),
    remoteOnly: z.boolean().optional(),
    jobIds: z.array(z.uuid()).max(500).optional(),
  }),
  sequence: z
    .array(z.object({ dayOffset: z.number().int().min(0).max(60), kind: z.enum(["initial", "followup"]) }))
    .min(1)
    .max(6)
    .refine((s) => s.every((x, i) => (i === 0 ? x.kind === "initial" : x.kind === "followup" && x.dayOffset > s[i - 1].dayOffset)), "Start with the first email, and put every follow-up at least a day after the one before it"),
  sendWindow: z
    .object({ startHour: z.number().int().min(0).max(23), endHour: z.number().int().min(1).max(24), weekdaysOnly: z.boolean(), preferredHour: z.number().int().min(0).max(23).optional() })
    .refine((w) => w.endHour > w.startHour, "The end hour must be after the start hour"),
  abTest: z.boolean(),
  emailAccountId: z.uuid().nullable(),
  includeResume: z.boolean(),
};
const CampaignBody = z.object({
  ...Fields,
  mode: Fields.mode.default("approval"),
  tone: Fields.tone.default("casual"),
  filters: Fields.filters.default({}),
  sequence: Fields.sequence.default(DEFAULT_SEQUENCE),
  sendWindow: Fields.sendWindow.default(DEFAULT_SEND_WINDOW),
  abTest: Fields.abTest.default(false),
  emailAccountId: Fields.emailAccountId.optional(),
  includeResume: Fields.includeResume.default(true),
});
// Without the defaults above: a field left out stays as it is
const CampaignPatch = z.object({ ...Fields, status: z.enum(["draft", "active", "paused", "completed"]) }).partial();

campaignsRouter.get("/", async (req, res) => {
  const user = me(req);
  const m = schema.messages;
  const count = (where: ReturnType<typeof sql>) => sql<number>`count(*) filter (where ${where})::int`;
  const rows = await db.select().from(schema.campaigns).where(eq(schema.campaigns.userId, user.id)).orderBy(desc(schema.campaigns.createdAt));
  const stats = await db
    .select({
      campaignId: m.campaignId,
      total: sql<number>`count(*)::int`,
      sent: count(sql`${m.status} = 'sent'`),
      pending: count(sql`${m.status} in ('pending_approval','held')`),
      scheduled: count(sql`${m.status} = 'scheduled'`),
      planned: count(sql`${m.status} = 'planned'`),
      replied: count(sql`${m.repliedAt} is not null`),
      opened: count(sql`${m.openedAt} is not null`),
    })
    .from(m)
    .where(eq(m.userId, user.id))
    .groupBy(m.campaignId);
  const none = { total: 0, sent: 0, pending: 0, scheduled: 0, planned: 0, replied: 0, opened: 0 };
  res.json({
    items: rows.map((c) => {
      const s = stats.find((x) => x.campaignId === c.id);
      return { ...c, stats: s ? { ...s, campaignId: undefined } : none };
    }),
    autopilot: await autopilotOf(user.id),
  });
});

campaignsRouter.post("/", async (req, res) => {
  const user = me(req);
  const body = CampaignBody.parse(req.body);
  await assertMode(user, body.mode);
  if (body.emailAccountId) await ownAccount(user.id, body.emailAccountId);
  const [c] = await db.insert(schema.campaigns).values({ ...body, userId: user.id }).returning();
  res.status(201).json({ campaign: c });
});

campaignsRouter.get("/:id", async (req, res) => {
  const user = me(req);
  const campaign = await ownCampaign(user.id, req.params.id);
  const messages = await db
    .select({ message: schema.messages, contact: schema.contacts, company: schema.companies })
    .from(schema.messages)
    .leftJoin(schema.contacts, eq(schema.messages.contactId, schema.contacts.id))
    .leftJoin(schema.companies, eq(schema.contacts.companyId, schema.companies.id))
    .where(eq(schema.messages.campaignId, campaign.id))
    .orderBy(desc(schema.messages.createdAt));
  res.json({ campaign, messages: messages.map((m) => ({ ...m.message, contact: m.contact, company: m.company })) });
});

/** Which jobs a campaign with these filters would be about, before there is one. */
campaignsRouter.post("/preview", async (req, res) => {
  const targets = await campaignTargets(me(req), CampaignBody.pick({ filters: true }).parse(req.body));
  res.json({ count: targets.length, companies: [...new Set(targets.map((t) => t.company.name))].slice(0, 50), items: targets.slice(0, 50).map((t) => ({ job: t.job, company: t.company, score: t.match?.score })) });
});

campaignsRouter.patch("/:id", async (req, res) => {
  res.json({ campaign: await updateCampaign(me(req), req.params.id, CampaignPatch.parse(req.body)) });
});

/** Answers right away; the emails get written in the background. Ask `GET /campaigns/:id` how far it is. */
campaignsRouter.post("/:id/launch", async (req, res) => {
  const opts = z.object({ maxCompanies: z.number().int().min(1).max(200).optional(), findMissingContacts: z.boolean().optional() }).parse(req.body ?? {});
  const campaign = await startLaunch(me(req), req.params.id, opts);
  res.status(202).json({ campaign });
  // If this process dies halfway, the worker picks the launch up again
  runLaunch(campaign).catch((e) => logger.error("a launch stopped with an error", { campaign: campaign.id, error: e instanceof Error ? e.stack : String(e) }));
});

campaignsRouter.delete("/:id", async (req, res) => {
  res.json({ ok: true, ...(await deleteCampaign(me(req), req.params.id)) });
});

// One-click pause for all sending
export const sendingRouter = Router();
sendingRouter.get("/", async (req, res) => {
  const off = await sendingSwitch();
  res.json({ paused: me(req).sendingPaused, platformOff: Boolean(off.off), platformReason: off.off ? (off.reason ?? "") : null, autopilot: await autopilotOf(me(req).id) });
});
sendingRouter.post("/pause", async (req, res) => {
  await setPaused(me(req).id, true);
  res.json({ paused: true });
});
sendingRouter.post("/resume", async (req, res) => {
  await setPaused(me(req).id, false);
  res.json({ paused: false });
});
