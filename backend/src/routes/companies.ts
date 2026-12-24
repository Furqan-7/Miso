import { cleanPersonName, contactPriority, isValidEmailAddress, sameCompany, singleLine, troublingNews } from "shared";
import { and, desc, eq, exists, ilike, ne, or, sql } from "drizzle-orm";
import { Router } from "express";
import { z } from "zod";
import { me } from "../lib/auth";
import { db, schema } from "db";
import { badRequest, notFound } from "../lib/errors";
import { webAddress } from "../lib/http";
import { likeText } from "../lib/sql";
import { companyDomain, findOrCreateCompany } from "../services/companies";
import { contactsFor, editContact, visibleContact } from "../services/contacts";
import { verifyEmail } from "../services/emailVerify";
import { introsFor } from "../services/intros";
import { ghostCheck, replyScoreOf } from "../services/jobCard";
import { addContact, fetchRecentPosts, findPeople, referralCandidates } from "../services/people";
import { proofFor } from "../services/proof";
import { researchCompany } from "../services/research";
import { spendQuota } from "../services/usage";
import { pullBoard, scoreJobsForUser } from "../ingest";
import { isUserSource } from "../ingest/sources";

export const companiesRouter = Router();

const Email = z.string().trim().toLowerCase().refine(isValidEmailAddress, "That isn't a valid email address");
const PersonName = z.string().max(200).transform((s, ctx) => {
  const name = cleanPersonName(s);
  if (name) return name;
  ctx.addIssue({ code: "custom", message: "Enter the person's name" });
  return z.NEVER;
});
const Line = (max: number) => z.string().max(max * 2).transform((s) => singleLine(s, max));
const ProfileLink = z.string().max(500).transform((s, ctx) => {
  const url = webAddress(s);
  if (url || !s.trim()) return url;
  ctx.addIssue({ code: "custom", message: "Enter a full web address, like https://linkedin.com/in/jane" });
  return z.NEVER;
});

async function getCompany(id: string) {
  const [c] = await db.select().from(schema.companies).where(eq(schema.companies.id, id));
  if (!c) throw notFound("Company not found");
  return c;
}

/** Companies with public jobs, and the ones this user added. What others typed in is their business. */
companiesRouter.get("/", async (req, res) => {
  const { q } = z.object({ q: z.string().trim().max(200).optional() }).parse(req.query);
  const { companies, jobs, applications, contacts } = schema;
  const userId = me(req).id;
  const rows = await db
    .select({ company: companies, jobs: sql<number>`(select count(*)::int from jobs j where j.company_id = ${companies.id} and j.closed_at is null)` })
    .from(companies)
    .where(
      and(
        q ? ilike(companies.name, likeText(q)) : undefined,
        or(
          exists(db.select({ one: sql`1` }).from(jobs).where(and(eq(jobs.companyId, companies.id), sql`${jobs.source} not in ('manual', 'extension', 'wellfound', 'linkedin')`))),
          exists(db.select({ one: sql`1` }).from(applications).where(and(eq(applications.companyId, companies.id), eq(applications.userId, userId)))),
          exists(db.select({ one: sql`1` }).from(contacts).where(and(eq(contacts.companyId, companies.id), eq(contacts.createdByUserId, userId)))),
          exists(db.select({ one: sql`1` }).from(schema.jobMatches).innerJoin(jobs, eq(schema.jobMatches.jobId, jobs.id)).where(and(eq(jobs.companyId, companies.id), eq(schema.jobMatches.userId, userId)))),
        ),
      ),
    )
    .orderBy(desc(companies.createdAt))
    .limit(100);
  res.json({ items: rows.map((r) => ({ ...r.company, jobCount: r.jobs })) });
});

companiesRouter.post("/", async (req, res) => {
  const body = z.object({ name: z.string().trim().min(1).max(200), website: z.string().max(500).optional(), location: z.string().max(200).optional() }).parse(req.body);
  const company = await findOrCreateCompany({ name: body.name, domain: companyDomain(body.website, body.name), location: body.location, byUser: true });
  res.status(201).json({ company });
});

/** Company research card + people + who can introduce you + open roles. */
companiesRouter.get("/:id", async (req, res) => {
  const user = me(req);
  const company = await getCompany(req.params.id);
  const contacts = (await contactsFor(user.id, company.id)).sort((a, b) => contactPriority(a.role, company.size) - contactPriority(b.role, company.size) || b.emailConfidence - a.emailConfidence);
  const jobs = (await db.select().from(schema.jobs).where(eq(schema.jobs.companyId, company.id)).orderBy(sql`${schema.jobs.closedAt} is not null`, desc(schema.jobs.createdAt)).limit(40)).map((j) => {
    const g = ghostCheck(j, company);
    return { ...j, ghost: { level: g.level, summary: g.summary } };
  });
  const funding = await db.select().from(schema.fundingEvents).where(eq(schema.fundingEvents.companyId, company.id)).orderBy(sql`${schema.fundingEvents.announcedAt} desc nulls last`);
  const [profile] = await db.select({ college: schema.profiles.college }).from(schema.profiles).where(eq(schema.profiles.userId, user.id));
  // College plan: classmates in the same organization who've worked at this company
  const mates = user.orgId
    ? await db
        .select({ name: schema.users.name, experience: schema.profiles.experience })
        .from(schema.users)
        .innerJoin(schema.profiles, eq(schema.profiles.userId, schema.users.id))
        .where(and(eq(schema.users.orgId, user.orgId), ne(schema.users.id, user.id)))
    : [];
  res.json({
    company,
    contacts,
    jobs: jobs.filter((j) => !isUserSource(j.source) || !j.closedAt),
    funding,
    referrals: await referralCandidates(user.id, company.id, profile?.college),
    alumni: mates.flatMap((m) => m.experience.filter((e) => sameCompany(e.company, company.name)).map((e) => ({ name: m.name, title: e.title }))),
    ...(await introsFor(user, company)),
    replyScore: await replyScoreOf(company.id),
    warning: troublingNews(company.recentNews, company),
    proof: await proofFor(user.id, company.id),
  });
});

companiesRouter.post("/:id/research", async (req, res) => {
  const user = me(req);
  const before = await getCompany(req.params.id);
  // Everybody shares the card: right after somebody refreshed it there's nothing new to find
  if (before.researchedAt && Date.now() - before.researchedAt.getTime() < 60 * 60_000) return res.json({ company: before, fresh: true });
  await spendQuota(user, "ai_actions");
  const company = await researchCompany(before.id);
  if (company.atsToken && !before.atsToken) {
    const r = await pullBoard(company);
    await scoreJobsForUser(user.id, r.jobIds);
  }
  res.json({ company });
});

companiesRouter.post("/:id/find-people", async (req, res) => {
  const user = me(req);
  const company = await getCompany(req.params.id);
  await spendQuota(user, "ai_actions");
  res.json(await findPeople(company, user));
});

companiesRouter.post("/:id/contacts", async (req, res) => {
  const body = z.object({ name: PersonName, title: Line(120).optional(), email: Email.optional(), linkedinUrl: ProfileLink.optional(), college: Line(200).optional() }).parse(req.body);
  const company = await getCompany(req.params.id);
  res.status(201).json({ contact: await addContact(company, body, me(req)) });
});

export const contactsRouter = Router();

contactsRouter.post("/:id/verify", async (req, res) => {
  const user = me(req);
  const c = await visibleContact(user.id, req.params.id);
  if (!c.email) throw badRequest("This contact has no email address yet");
  await spendQuota(user, "verifications");
  const v = await verifyEmail(c.email);
  // "We couldn't check" is no reason to forget that it was confirmed before, or that it bounced
  const learned = v.status !== "unknown" || c.emailStatus === "unknown";
  const emailConfidence = v.status === "valid" ? Math.max(c.emailConfidence, 92) : v.status === "invalid" ? 0 : c.emailConfidence;
  const proven = c.emailSource === "reply" && v.status !== "valid"; // they wrote to us from it
  const [updated] =
    learned && !proven
      ? await db
          .update(schema.contacts)
          .set({ emailStatus: v.status, emailConfidence, verifiedAt: v.status === "unknown" ? c.verifiedAt : new Date(), ...(v.status === "valid" && c.emailSource !== "published" && c.emailSource !== "user" && c.emailSource !== "reply" ? { emailSource: "smtp" as const } : {}) })
          .where(and(eq(schema.contacts.id, c.id), eq(schema.contacts.email, c.email)))
          .returning()
      : [c];
  res.json({ contact: updated ?? (await visibleContact(user.id, c.id)), verification: v });
});

contactsRouter.post("/:id/posts", async (req, res) => {
  const user = me(req);
  await visibleContact(user.id, req.params.id);
  await spendQuota(user, "ai_actions");
  res.json({ contact: await fetchRecentPosts(user.id, req.params.id) });
});

contactsRouter.patch("/:id", async (req, res) => {
  const body = z.object({ email: Email.optional(), title: Line(120).optional(), college: Line(200).optional(), linkedinUrl: ProfileLink.optional(), twitterUrl: ProfileLink.optional(), githubUrl: ProfileLink.optional() }).parse(req.body);
  res.json(await editContact(me(req).id, req.params.id, body));
});
