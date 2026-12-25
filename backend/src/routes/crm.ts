import { singleLine, STAGE_LABEL, STAGES, type Stage } from "shared";
import { and, asc, desc, eq, lte } from "drizzle-orm";
import { Router } from "express";
import { z } from "zod";
import { me, type SessionUser } from "../lib/auth";
import { db, schema } from "db";
import { conflict, notFound, pgCode } from "../lib/errors";
import { WebLink } from "../lib/http";
import { companyDomain, findOrCreateCompany } from "../services/companies";
import { logEvent, upsertApplication } from "../services/applications";
import { buildPrepPack, ensurePrepPack } from "../services/prep";
import { stopSequence } from "../services/sequencer";
import { openReplies, withText } from "../services/texts";

export const crmRouter = Router();

/** Kanban board: Found → Emailed → Replied → Interview → Offer → Rejected */
crmRouter.get("/board", async (req, res) => {
  const rows = await db
    .select({ app: schema.applications, company: schema.companies, job: schema.jobs, contact: schema.contacts })
    .from(schema.applications)
    .innerJoin(schema.companies, eq(schema.applications.companyId, schema.companies.id))
    .leftJoin(schema.jobs, eq(schema.applications.jobId, schema.jobs.id))
    .leftJoin(schema.contacts, eq(schema.applications.contactId, schema.contacts.id))
    .where(eq(schema.applications.userId, me(req).id))
    .orderBy(asc(schema.applications.position), desc(schema.applications.updatedAt));
  const columns = Object.fromEntries(STAGES.map((s) => [s, [] as unknown[]]));
  for (const r of rows) {
    columns[r.app.stage].push({ ...r.app, company: { id: r.company.id, name: r.company.name, domain: r.company.domain }, job: r.job ? { id: r.job.id, title: r.job.title, url: r.job.url, closedAt: r.job.closedAt } : null, contact: r.contact ? { id: r.contact.id, name: r.contact.name, title: r.contact.title } : null });
  }
  res.json({ stages: STAGES, columns });
});

async function ownApp(userId: string, id: string) {
  const [a] = await db.select().from(schema.applications).where(and(eq(schema.applications.id, id), eq(schema.applications.userId, userId)));
  if (!a) throw notFound("Application not found");
  return a;
}

/** The user moved a card: waiting emails stop once there's an answer, and an interview gets its prep pack. */
async function movedByUser(user: SessionUser, app: { id: string; stage: Stage }, to: Stage) {
  await logEvent(app.id, "stage_changed", { from: app.stage, to, reason: "moved by you" });
  const stopped = ["replied", "interview", "offer", "rejected"].includes(to) ? await stopSequence({ applicationId: app.id }, `You moved this to ${STAGE_LABEL[to]}`) : 0;
  return { stopped, prepReady: to === "interview" && (await ensurePrepPack(user, app.id)) };
}

crmRouter.patch("/applications/:id", async (req, res) => {
  const user = me(req);
  const body = z.object({ stage: z.enum(STAGES).optional(), position: z.number().int().min(-1_000_000).max(1_000_000).optional(), roleTitle: z.string().trim().min(1).max(200).optional() }).parse(req.body);
  const app = await ownApp(user.id, req.params.id);
  const [u] = await db
    .update(schema.applications)
    .set({ ...body, updatedAt: new Date() })
    .where(eq(schema.applications.id, app.id))
    .returning()
    .catch((e) => {
      if (pgCode(e) === "23505") throw conflict("You already track that role at this company.");
      throw e;
    });
  const done = body.stage && body.stage !== app.stage ? await movedByUser(user, app, body.stage) : { stopped: 0, prepReady: false };
  res.json({ application: u, ...done });
});

/** Log a job you applied to yourself (company site, LinkedIn Easy Apply, referral…). */
crmRouter.post("/applications", async (req, res) => {
  const user = me(req);
  const body = z
    .object({
      company: z.string().trim().min(1).max(200),
      website: z.string().max(500).optional(),
      roleTitle: z.string().trim().max(200).optional(),
      url: WebLink("Enter the job's web address, like https://example.com/jobs/1").optional(),
      stage: z.enum(STAGES).default("emailed"),
      note: z.string().max(5000).optional(),
      appliedVia: z.string().max(200).optional(),
    })
    .parse(req.body);
  const company = await findOrCreateCompany({ name: body.company, domain: companyDomain(body.website, body.company), byUser: true });
  const applied = body.stage !== "found";
  let app = await upsertApplication({ userId: user.id, companyId: company.id, source: "manual", roleTitle: body.roleTitle ? singleLine(body.roleTitle) : null, stage: body.stage, appliedVia: body.appliedVia ?? body.url, appliedAt: applied ? new Date() : null });
  if (applied) await logEvent(app.id, "manual_apply", { url: body.url, via: body.appliedVia });
  else if (body.url) await logEvent(app.id, "job_link", { url: body.url });
  // They tracked this one already, and now it's further along. Never back: "emailed" is only where the form starts.
  if (STAGES.indexOf(body.stage) > STAGES.indexOf(app.stage)) {
    const from = app;
    [app] = await db.update(schema.applications).set({ stage: body.stage, updatedAt: new Date() }).where(eq(schema.applications.id, app.id)).returning();
    await movedByUser(user, from, body.stage);
  }
  if (body.note) await logEvent(app.id, "note", { text: body.note });
  res.status(201).json({ application: app });
});

crmRouter.get("/applications/:id", async (req, res) => {
  const user = me(req);
  const app = await ownApp(user.id, req.params.id);
  const [company] = await db.select().from(schema.companies).where(eq(schema.companies.id, app.companyId));
  const [job] = app.jobId ? await db.select().from(schema.jobs).where(eq(schema.jobs.id, app.jobId)) : [];
  const [contact] = app.contactId ? await db.select().from(schema.contacts).where(eq(schema.contacts.id, app.contactId)) : [];
  const messages = await db.select().from(schema.messages).where(eq(schema.messages.applicationId, app.id)).orderBy(asc(schema.messages.step), asc(schema.messages.createdAt));
  const replies = await openReplies(and(eq(schema.replies.userId, user.id), eq(schema.replies.applicationId, app.id)));
  const history = await db.select().from(schema.applicationEvents).where(eq(schema.applicationEvents.applicationId, app.id)).orderBy(desc(schema.applicationEvents.createdAt));
  // What they said is kept with their answer only
  const events = history.map((e) => ({ ...e, payload: { ...e.payload, ...(e.payload.replyId ? { summary: replies.find((r) => r.id === e.payload.replyId)?.summary } : {}) } }));
  const reminders = await db.select().from(schema.reminders).where(eq(schema.reminders.applicationId, app.id)).orderBy(asc(schema.reminders.dueAt));
  const [prep] = await db.select().from(schema.prepPacks).where(eq(schema.prepPacks.applicationId, app.id)).orderBy(desc(schema.prepPacks.createdAt)).limit(1);
  const drafts = await db.select().from(schema.outreachDrafts).where(eq(schema.outreachDrafts.applicationId, app.id)).orderBy(desc(schema.outreachDrafts.createdAt));
  res.json({ application: app, company, job: job ?? null, contact: contact ?? null, events, messages: await withText(messages), replies, reminders, prep: prep ?? null, drafts });
});

crmRouter.post("/applications/:id/notes", async (req, res) => {
  const { text } = z.object({ text: z.string().trim().min(1).max(5000) }).parse(req.body);
  const app = await ownApp(me(req).id, req.params.id);
  await logEvent(app.id, "note", { text });
  await db.update(schema.applications).set({ updatedAt: new Date() }).where(eq(schema.applications.id, app.id));
  res.status(201).json({ ok: true });
});

crmRouter.post("/applications/:id/prep", async (req, res) => {
  res.status(201).json({ prep: await buildPrepPack(me(req), req.params.id) });
});

crmRouter.delete("/applications/:id", async (req, res) => {
  const app = await ownApp(me(req).id, req.params.id);
  await stopSequence({ applicationId: app.id }, "You took this out of your tracker");
  await db.delete(schema.applications).where(eq(schema.applications.id, app.id));
  res.json({ ok: true });
});

// Reminders
crmRouter.get("/reminders", async (req, res) => {
  const { due } = z.object({ due: z.stringbool().optional() }).parse(req.query);
  const rows = await db
    .select()
    .from(schema.reminders)
    .where(and(eq(schema.reminders.userId, me(req).id), eq(schema.reminders.done, false), due ? lte(schema.reminders.dueAt, new Date()) : undefined))
    .orderBy(asc(schema.reminders.dueAt));
  res.json({ items: rows });
});

crmRouter.post("/reminders", async (req, res) => {
  const body = z.object({ text: z.string().trim().min(1).max(500), dueAt: z.iso.datetime({ offset: true }), applicationId: z.uuid().optional() }).parse(req.body);
  const user = me(req);
  if (body.applicationId) await ownApp(user.id, body.applicationId);
  const [r] = await db.insert(schema.reminders).values({ userId: user.id, text: body.text, dueAt: new Date(body.dueAt), applicationId: body.applicationId ?? null }).returning();
  if (body.applicationId) await logEvent(body.applicationId, "reminder", { text: body.text, dueAt: body.dueAt });
  res.status(201).json({ reminder: r });
});

crmRouter.patch("/reminders/:id", async (req, res) => {
  const { done } = z.object({ done: z.boolean() }).parse(req.body);
  const [r] = await db.update(schema.reminders).set({ done }).where(and(eq(schema.reminders.id, req.params.id), eq(schema.reminders.userId, me(req).id))).returning();
  if (!r) throw notFound("Reminder not found");
  res.json({ reminder: r });
});
