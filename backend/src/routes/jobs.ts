import { companyKey } from "shared";
import { and, desc, eq, ilike, isNull, or, sql } from "drizzle-orm";
import { Router } from "express";
import { z } from "zod";
import { me } from "../lib/auth";
import { db, schema } from "db";
import { badRequest, notFound } from "../lib/errors";
import { likeText } from "../lib/sql";
import { companyDomain, findOrCreateCompany, nameFromDomain, sameName, type Company } from "../services/companies";
import { contactsFor } from "../services/contacts";
import { addUserJobs, aiMatch, ALL_SOURCES, dailyFeed, ingestJobs, runDiscovery, scoreJobsForUser, shownMatch, yearlyPay, type SourceName } from "../ingest";
import { needsCheck, recheckJob } from "../ingest/jobCheck";
import { detectAts, fetchAts, type RawJob } from "../ingest/sources";
import { upsertApplication } from "../services/applications";
import { markApplied } from "../services/applyKit";
import { introsFor, knownAt } from "../services/intros";
import { ghostCheck, replyScoreOf, replyScores } from "../services/jobCard";
import { heartbeats } from "../services/platform";
import { proofFor } from "../services/proof";
import { spendQuota } from "../services/usage";

export const jobsRouter = Router();

const HttpUrl = z.url({ protocol: /^https?$/, error: "Use a full web address, like https://example.com" });

/** What a list needs to know about each job, without a request per job. */
async function cards(userId: string, rows: Awaited<ReturnType<typeof dailyFeed>>["rows"]) {
  const companies = rows.flatMap((r) => (r.company ? [r.company] : []));
  const [scores, known] = await Promise.all([replyScores(companies.map((c) => c.id)), knownAt(userId, companies.map((c) => c.name))]);
  return rows.map(({ job, match, company }) => {
    const ghost = ghostCheck(job, company);
    return { ...job, match, company, ghost: { level: ghost.level, summary: ghost.summary }, replyScore: company ? scores.get(company.id) : undefined, youKnow: company ? (known.get(companyKey(company.name)) ?? 0) : 0 };
  });
}

const FeedQuery = z.object({ minScore: z.coerce.number().min(0).max(100).default(0), includeScams: z.stringbool().default(false), includeIneligible: z.stringbool().default(false), includeClosed: z.stringbool().default(false) });

jobsRouter.get("/feed", async (req, res) => {
  const q = FeedQuery.extend({ sinceHours: z.coerce.number().min(1).max(24 * 365).default(24 * 14), limit: z.coerce.number().int().min(1).max(200).default(50) }).parse(req.query);
  const userId = me(req).id;
  const { rows, hidden } = await dailyFeed(userId, q);
  res.json({ items: await cards(userId, rows), hidden });
});

jobsRouter.get("/", async (req, res) => {
  const q = FeedQuery.extend({ q: z.string().trim().max(200).optional(), source: z.string().optional(), remote: z.stringbool().optional(), page: z.coerce.number().int().min(1).max(1000).default(1) }).parse(req.query);
  const text = q.q ? likeText(q.q) : null;
  const where = and(
    text ? or(ilike(schema.jobs.title, text), ilike(schema.jobs.companyName, text), ilike(schema.jobs.description, text)) : undefined,
    q.source ? eq(schema.jobs.source, q.source) : undefined,
    q.remote ? eq(schema.jobs.remote, true) : undefined,
  );
  const userId = me(req).id;
  const { rows, hidden } = await dailyFeed(userId, { ...q, where, limit: 50, offset: (q.page - 1) * 50 });
  res.json({ items: await cards(userId, rows), hidden });
});

jobsRouter.get("/funding", async (_req, res) => {
  const rows = await db.select().from(schema.fundingEvents).orderBy(sql`${schema.fundingEvents.announcedAt} desc nulls last`).limit(50);
  res.json({ items: rows });
});

async function jobById(id: string) {
  const [job] = await db.select().from(schema.jobs).where(eq(schema.jobs.id, id));
  if (!job) throw notFound("Job not found");
  return job;
}

jobsRouter.get("/:id", async (req, res) => {
  const user = me(req);
  const job = await jobById(req.params.id);
  const [match] = await db.select().from(schema.jobMatches).where(and(eq(schema.jobMatches.jobId, job.id), eq(schema.jobMatches.userId, user.id)));
  const [company] = job.companyId ? await db.select().from(schema.companies).where(eq(schema.companies.id, job.companyId)) : [];
  const [application] = await db.select().from(schema.applications).where(and(eq(schema.applications.userId, user.id), eq(schema.applications.jobId, job.id)));
  res.json({
    job,
    match: match ? shownMatch(match) : null,
    company: company ?? null,
    contacts: company ? await contactsFor(user.id, company.id) : [],
    application: application ?? null,
    ghost: ghostCheck(job, company),
    replyScore: company ? await replyScoreOf(company.id) : null,
    yearlyPay: yearlyPay(job),
    ...(company ? await introsFor(user, company) : { connections: [], intros: [] }),
    proof: company ? await proofFor(user.id, company.id) : null,
  });
  // Somebody is looking: make sure it's still there, for the next look and before any email
  if (needsCheck(job)) void recheckJob(job).catch(() => undefined);
});

/** Look at the company's own page right now. */
jobsRouter.post("/:id/check", async (req, res) => {
  const job = await jobById(req.params.id);
  await spendQuota(me(req), "ai_actions");
  const state = await recheckJob(job);
  const fresh = await jobById(job.id);
  const [company] = fresh.companyId ? await db.select().from(schema.companies).where(eq(schema.companies.id, fresh.companyId)) : [];
  res.json({ state, job: fresh, ghost: ghostCheck(fresh, company) });
});

jobsRouter.post("/:id/status", async (req, res) => {
  const { status } = z.object({ status: z.enum(["new", "saved", "dismissed", "applied"]) }).parse(req.body);
  const user = me(req);
  const job = await jobById(req.params.id);
  const mine = and(eq(schema.jobMatches.jobId, job.id), eq(schema.jobMatches.userId, user.id));
  const [had] = await db.update(schema.jobMatches).set({ status }).where(mine).returning({ id: schema.jobMatches.jobId });
  if (!had && (await scoreJobsForUser(user.id, [job.id]))) await db.update(schema.jobMatches).set({ status }).where(mine);
  if (!job.companyId || (status !== "saved" && status !== "applied")) return res.json({ ok: true, application: null });
  const application = status === "applied" ? await markApplied(user, job.id) : await upsertApplication({ userId: user.id, companyId: job.companyId, jobId: job.id, roleTitle: job.title });
  res.json({ ok: true, application });
});

jobsRouter.post("/:id/ai-match", async (req, res) => {
  const r = await aiMatch(me(req), req.params.id);
  if (!r) throw notFound("Job not found");
  res.json(r);
});

const ImportJob = z.object({
  title: z.string().trim().min(1).max(300),
  company: z.string().trim().min(1).max(200),
  url: HttpUrl,
  description: z.string().max(100_000).default(""),
  location: z.string().max(300).optional(),
  remote: z.boolean().optional(),
  source: z.enum(["manual", "extension", "wellfound", "linkedin"]).default("manual").or(z.enum(["x", "yc"]).transform(() => "extension" as const)),
  companyWebsite: z.string().max(500).optional(),
  isHiringPost: z.boolean().optional(),
});

/** Add jobs by hand or from the Chrome extension (LinkedIn, Wellfound and X pages can't be fetched server-side). */
jobsRouter.post("/import", async (req, res) => {
  const items = z.array(ImportJob).min(1).max(100).or(ImportJob.transform((j) => [j])).parse(req.body);
  const added = await addUserJobs(
    me(req).id,
    items.map((i) => ({
      source: i.source,
      externalId: `${i.source}:${i.url}`,
      url: i.url,
      title: i.title,
      company: i.company,
      companyDomain: companyDomain(i.companyWebsite, i.company),
      location: i.location,
      remote: i.remote,
      description: i.description,
      isHiringPost: i.isHiringPost,
    })),
  );
  res.status(201).json(added);
});

/** Run discovery now (normally the worker does this on a schedule). */
jobsRouter.post("/discover", async (req, res) => {
  const { sources } = z.object({ sources: z.array(z.enum(ALL_SOURCES as [SourceName, ...SourceName[]])).max(ALL_SOURCES.length).optional() }).parse(req.body ?? {});
  const user = me(req);
  await spendQuota(user, "discoveries");
  // The sources are the same for everyone: right after a full run there's nothing new to fetch
  const last = (await heartbeats()).discovery;
  const fresh = last?.ok && Date.now() - new Date(last.at).getTime() < 30 * 60_000;
  const result = fresh ? { report: {}, ingest: { received: 0, inserted: 0, merged: 0, jobIds: [], updatedIds: [] }, funding: 0, closed: 0 } : await runDiscovery(sources);
  const scored = await scoreJobsForUser(user.id);
  res.json({ ...result, fresh: Boolean(fresh), scored });
});

/** Which company does this hiring board belong to? What a user typed only counts when the board agrees. */
async function companyForBoard(ats: { type: string; token: string }, jobs: RawJob[], typed?: string): Promise<Company> {
  const [linked] = await db.select().from(schema.companies).where(and(eq(schema.companies.atsType, ats.type), eq(schema.companies.atsToken, ats.token))).limit(1);
  if (linked) return linked;
  const own = jobs[0]?.company ?? nameFromDomain(ats.token);
  const name = typed && sameName(typed, own) ? typed : own;
  const company = await findOrCreateCompany({ name, domain: jobs.find((j) => j.companyDomain)?.companyDomain, atsType: ats.type, atsToken: ats.token, byUser: true });
  const [linkedNow] = await db.update(schema.companies).set({ atsType: ats.type, atsToken: ats.token }).where(and(eq(schema.companies.id, company.id), isNull(schema.companies.atsToken))).returning();
  return linkedNow ?? company;
}

/** Track a company's careers page: detects Greenhouse/Lever/Ashby/Workable and pulls its jobs. */
jobsRouter.post("/track-careers-page", async (req, res) => {
  const { url, companyName } = z.object({ url: HttpUrl, companyName: z.string().trim().max(200).optional() }).parse(req.body);
  const user = me(req);
  await spendQuota(user, "discoveries");
  const ats = detectAts(url);
  if (!ats) {
    const domain = companyDomain(url, companyName);
    if (!domain && !companyName) throw badRequest("We can't tell whose page this is. Add the company's name.");
    const company = await findOrCreateCompany({ name: companyName || nameFromDomain(domain!), domain, byUser: true });
    if (domain && domain === company.domain) await db.update(schema.companies).set({ careersUrl: url }).where(and(eq(schema.companies.id, company.id), isNull(schema.companies.careersUrl)));
    return res.json({ company, ats: null, imported: 0 });
  }
  let jobs: RawJob[] = [];
  let error: string | undefined;
  try {
    jobs = await fetchAts(ats.type, ats.token);
  } catch (e) {
    error = e instanceof Error ? e.message : String(e);
  }
  const company = await companyForBoard(ats, jobs, companyName);
  const r = await ingestJobs(jobs.map((j) => ({ ...j, company: company.name, companyDomain: company.domain ?? j.companyDomain })));
  const all = await db.select({ id: schema.jobs.id }).from(schema.jobs).where(and(eq(schema.jobs.companyId, company.id), isNull(schema.jobs.closedAt))).orderBy(desc(schema.jobs.createdAt)).limit(500);
  await scoreJobsForUser(user.id, all.map((j) => j.id));
  res.json({ company, ats, imported: r.inserted, error });
});
