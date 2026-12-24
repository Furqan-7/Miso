import { createHash } from "node:crypto";
import { annualPay, newsIsAbout, readJob, scoreJob, type JobFacts, type JobForMatching, type ProfileForMatching, type TargetRole } from "shared";
import { and, count, desc, eq, gte, inArray, isNotNull, isNull, lt, ne, sql, type SQL } from "drizzle-orm";
import { z } from "zod";
import { chunks, inSteps, mapLimit } from "../lib/async";
import { aiStructured } from "../lib/llm";
import { db, schema } from "db";
import { httpUrl } from "../lib/http";
import { logger } from "../lib/logger";
import { UNTRUSTED_RULE, untrusted } from "../lib/untrusted";
import { findOrCreateCompany, learnHomes, nameFromDomain, sameName, type Company } from "../services/companies";
import { jobFor, openTo, type Job } from "../services/jobs";
import { notifyOnce } from "../services/notify";
import { lastRead, noteRead } from "../services/platform";
import { spendQuota, type PlanUser } from "../services/usage";
import { fetchHnWhosHiring } from "./hackerNews";
import { closeMissing } from "./jobCheck";
import { store, type IngestResult } from "./store";
import {
  boardOwner,
  configuredBoards,
  fetchAts,
  fetchFundingNews,
  FUNDING_FEEDS,
  fetchRemoteOk,
  fetchRemotive,
  fetchXHiringPosts,
  fetchYc,
  isWholeBoard,
  type Board,
  type FundingItem,
  type RawJob,
} from "./sources";

export type { IngestResult } from "./store";

const DAY = 86_400_000;

/** Jobs we read ourselves, the same for everybody. */
export const ingestJobs = async (raw: RawJob[], now = new Date()): Promise<IngestResult> => (await store(raw, now)).result;

/** Jobs a user typed in or captured: saved, scored for them, and returned even when we had them already. */
export async function addUserJobs(userId: string, raw: RawJob[]) {
  const { result, landed } = await store(raw, new Date(), userId);
  const ids = [...new Set(landed.map((l) => l.id))];
  await scoreJobsForUser(userId, ids);
  const { jobMatches: m, jobs: j } = schema;
  const jobs = ids.length ? await db.select({ id: j.id, title: j.title, sources: j.sources }).from(j).where(inArray(j.id, ids)) : [];
  // The page where they came across a job that we have from elsewhere
  for (const { id, url } of landed) {
    if (jobs.some((x) => x.id === id && x.sources.some((s) => s.url === url))) continue;
    await db
      .update(m)
      .set({ ownUrls: sql`array_append(${m.ownUrls}, ${url})` })
      .where(and(eq(m.userId, userId), eq(m.jobId, id), sql`${url} <> all(${m.ownUrls}) and cardinality(${m.ownUrls}) < 20`));
  }
  return { ...result, jobs: jobs.map(({ id, title }) => ({ id, title })) };
}

/**
 * Which company does this hiring board belong to? What a user typed only counts when the board agrees, and
 * then only for how it's written: "acme labs" doesn't replace the name the company gives itself.
 */
export async function companyForBoard(ats: { type: string; token: string }, jobs: RawJob[], typed?: string): Promise<Company> {
  const { companies: c } = schema;
  const [linked] = await db.select().from(c).where(and(eq(c.atsType, ats.type), eq(c.atsToken, ats.token))).limit(1);
  if (linked) return linked;
  const listed = jobs[0]?.company;
  const owner = await boardOwner(ats.type, ats.token, listed);
  const own = owner.name ?? listed ?? nameFromDomain(ats.token);
  const name = !owner.name && typed && sameName(typed, own) ? typed : own;
  const { id } = await findOrCreateCompany({ name, domain: jobs.find((j) => j.companyDomain)?.companyDomain ?? owner.domain, atsType: ats.type, atsToken: ats.token, byUser: true });
  await learnHomes(new Map([[id, jobs.map((j) => j.location)]]));
  await db.update(c).set({ atsType: ats.type, atsToken: ats.token }).where(and(eq(c.id, id), isNull(c.atsToken)));
  // As it is now: whoever we find there next gets the time zone we just learned
  return (await db.select().from(c).where(eq(c.id, id)))[0];
}

/** Read a company's own hiring board now: new jobs in, the ones that are gone closed. */
export async function pullBoard(company: Company): Promise<IngestResult & { closed: number }> {
  if (!company.atsType || !company.atsToken) return { received: 0, inserted: 0, merged: 0, jobIds: [], updatedIds: [], closed: 0 };
  const jobs = await fetchAts(company.atsType, company.atsToken);
  const r = await ingestJobs(jobs.map((j) => ({ ...j, company: company.name, companyDomain: company.domain ?? j.companyDomain })));
  return { ...r, closed: await closeMissing(company.atsType, company.atsToken, jobs.map((j) => j.externalId)) };
}

export type ProfileRow = typeof schema.profiles.$inferSelect;

export function toMatchingProfile(p: ProfileRow): ProfileForMatching {
  return {
    skills: p.skills,
    targetRoles: p.targetRoles as TargetRole[],
    experienceLevel: p.experienceLevel,
    yearsExperience: p.yearsExperience,
    preferences: p.preferences,
    projects: p.projects,
  };
}

const KEEP_READ = 10_000;
const alreadyRead = new Map<string, { print: string; facts: JobFacts }>();
/** What a posting says is the same for everybody, and reading it is the slow part, so the last ones read are kept. */
function factsOf(jobId: string, posting: JobForMatching): JobFacts {
  const print = createHash("sha1").update(JSON.stringify(posting)).digest("base64");
  const known = alreadyRead.get(jobId);
  const facts = known?.print === print ? known.facts : readJob(posting);
  alreadyRead.delete(jobId); // back in at the end, so the one unused for longest goes first
  alreadyRead.set(jobId, { print, facts });
  if (alreadyRead.size > KEEP_READ) alreadyRead.delete(alreadyRead.keys().next().value!);
  return facts;
}

/** Score jobs for one user (all recent open jobs if `jobIds` is omitted, which is what a changed profile needs). */
export async function scoreJobsForUser(userId: string, jobIds?: string[]): Promise<number> {
  const { jobMatches, jobs, companies } = schema;
  const [profile] = await db.select().from(schema.profiles).where(eq(schema.profiles.userId, userId));
  if (!profile) return 0;
  const mp = toMatchingProfile(profile);
  const recent = () => db.select({ id: jobs.id }).from(jobs).where(and(openTo(userId), isNull(jobs.closedAt), gte(jobs.lastSeenAt, new Date(Date.now() - 60 * DAY)))).orderBy(desc(jobs.createdAt)).limit(5000);
  let scored = 0;
  for (const ids of chunks(jobIds ?? (await recent()).map((j) => j.id), 500)) {
    // Always in the same order, so that two of these at once never wait for each other
    const rows = await db.select({ job: jobs, company: companies }).from(jobs).leftJoin(companies, eq(jobs.companyId, companies.id)).where(and(openTo(userId), inArray(jobs.id, ids))).orderBy(jobs.id);
    if (!rows.length) continue;
    scored += rows.length;
    const values = await inSteps(rows, ({ job, company }) => {
      const posting: JobForMatching = {
        title: job.title,
        company: job.companyName,
        description: job.description,
        location: job.location,
        remote: job.remote,
        workMode: job.workMode as never,
        employmentType: job.employmentType as never,
        salaryMin: job.salaryMin,
        salaryMax: job.salaryMax,
        currency: job.currency,
        salaryPeriod: job.salaryPeriod,
        tags: job.tags,
        companySize: company?.size ?? null,
        industry: company?.industry ?? null,
      };
      const m = scoreJob(mp, posting, factsOf(job.id, posting));
      // Likely scams are pushed down hard.
      const score = job.scamScore >= 50 ? Math.min(m.score, 10) : job.scamScore >= 25 ? Math.round(m.score * 0.7) : m.score;
      return { userId, jobId: job.id, score, reasons: m.reasons, concerns: m.concerns, matchedSkills: m.matchedSkills, missingSkills: m.missingSkills, eligible: m.eligible, ineligibleReason: m.ineligibleReason ?? null, headsUp: m.headsUp ?? null };
    });
    const fresh = (c: string) => sql.raw(`excluded.${c}`);
    await db
      .insert(jobMatches)
      .values(values)
      .onConflictDoUpdate({
        target: [jobMatches.userId, jobMatches.jobId],
        set: {
          score: fresh("score"),
          reasons: fresh("reasons"),
          concerns: fresh("concerns"),
          matchedSkills: fresh("matched_skills"),
          missingSkills: fresh("missing_skills"),
          eligible: fresh("eligible"),
          ineligibleReason: fresh("ineligible_reason"),
          headsUp: fresh("heads_up"),
          // The AI's opinion was about the old facts
          aiScore: sql`case when ${jobMatches.score} = excluded.score then ${jobMatches.aiScore} end`,
        },
      });
  }
  return scored;
}

export async function scoreJobsForAllUsers(jobIds: string[], updatedIds: string[] = []) {
  if (!jobIds.length && !updatedIds.length) return;
  const users = await db.select({ id: schema.users.id }).from(schema.users).where(isNotNull(schema.users.onboardedAt));
  await mapLimit(users, 4, async (u) => {
    try {
      await scoreJobsForUser(u.id, [...jobIds, ...updatedIds]);
      if (!jobIds.length) return;
      const [strong] = await db
        .select({ c: count() })
        .from(schema.jobMatches)
        .innerJoin(schema.jobs, eq(schema.jobMatches.jobId, schema.jobs.id))
        .where(and(eq(schema.jobMatches.userId, u.id), inArray(schema.jobMatches.jobId, jobIds), gte(schema.jobMatches.score, 75), eq(schema.jobMatches.eligible, true), isNull(schema.jobs.closedAt), lt(schema.jobs.scamScore, 50)));
      if (strong.c > 0) await notifyOnce(u.id, { type: "new_matches", title: `${strong.c} new strong job match${strong.c > 1 ? "es" : ""}`, body: "Fresh roles that fit your profile are in your feed.", link: "/jobs" }, 6);
    } catch (e) {
      logger.error("scoring failed for a user", { user: u.id, error: String(e) });
    }
  });
}

const AiMatchSchema = z.object({ score: z.number().min(0).max(100), reasons: z.array(z.string()), concerns: z.array(z.string()) });

/** Our own score, averaged with the AI's when the user asked for a second opinion. The AI's reasons take the place of ours, what speaks against the job stays. */
export const shownScore = sql<number>`(case when ${schema.jobMatches.aiScore} is null or not ${schema.jobMatches.eligible} then ${schema.jobMatches.score} else round((${schema.jobMatches.score} + ${schema.jobMatches.aiScore}) / 2.0) end)::int`;
type Match = typeof schema.jobMatches.$inferSelect;
export const shownMatch = (m: Match): Match => ({ ...m, score: m.aiScore == null || !m.eligible ? m.score : Math.round((m.score + m.aiScore) / 2), reasons: m.aiScore != null && m.aiReasons.length ? [...m.aiReasons, ...m.concerns] : m.reasons });

/** On-demand AI second opinion for one job. Kept next to our own score, so asking again can't push it up. */
export async function aiMatch(user: PlanUser, jobId: string) {
  const [profile] = await db.select().from(schema.profiles).where(eq(schema.profiles.userId, user.id));
  const job = await jobFor(user.id, jobId);
  if (!profile) return null;
  const mine = and(eq(schema.jobMatches.userId, user.id), eq(schema.jobMatches.jobId, jobId));
  let [base] = await db.select().from(schema.jobMatches).where(mine);
  if (!base) {
    await scoreJobsForUser(user.id, [jobId]);
    [base] = await db.select().from(schema.jobMatches).where(mine);
  }
  if (!base) return null;
  await spendQuota(user, "ai_actions");
  const { data, source } = await aiStructured({
    task: "match",
    schema: AiMatchSchema,
    system: `You assess how well a candidate fits a job. Score 0-100. Reasons must cite specific overlaps (skills, projects, seniority, location). Concerns list real gaps. Be calibrated, not flattering. ${UNTRUSTED_RULE}`,
    prompt: `<candidate>\n${JSON.stringify({ level: profile.experienceLevel, years: profile.yearsExperience, roles: profile.targetRoles, skills: profile.skills, projects: profile.projects.map((p) => ({ name: p.name, tech: p.technologies, desc: p.description })), preferences: profile.preferences })}\n</candidate>\n${untrusted("job post", `${job.title} at ${job.companyName} (${job.location ?? "n/a"})\n${job.description.slice(0, 8000)}`)}`,
    effort: "low",
    fallback: () => ({
      score: base.score,
      reasons: base.reasons.filter((r) => !base.concerns.includes(r)),
      concerns: [...base.concerns.filter((c) => !c.startsWith("Gaps: ")), ...base.missingSkills.map((s) => `No ${s} experience listed`)],
    }),
  });
  if (source === "ai") [base] = await db.update(schema.jobMatches).set({ aiScore: Math.round(data.score), aiReasons: data.reasons.slice(0, 8) }).where(mine).returning();
  const concerns = [base.ineligibleReason, base.headsUp, ...data.concerns].filter((c): c is string => Boolean(c));
  return { score: shownMatch(base).score, reasons: data.reasons, concerns: [...new Set(concerns)], source };
}

/** "AI startup Lumen" → "Lumen" */
const bareName = (s: string) => s.replace(/^(?:[\w&'’.-]+\s+){0,4}?(?:start-?up|company|firm|platform|maker|provider|unicorn)\s+(?=\S)/i, "").trim() || s;

export async function ingestFunding(items: FundingItem[]): Promise<number> {
  let n = 0;
  for (const f of items) {
    const url = httpUrl(f.url);
    if (!url) continue;
    const company = await findOrCreateCompany({ name: bareName(f.companyName) });
    // A headline only has a name to go by, and two companies can share one
    const certain = newsIsAbout(f.title, company);
    const [row] = await db
      .insert(schema.fundingEvents)
      .values({ companyName: f.companyName, companyId: company.id, amount: f.amount, round: f.round, title: f.title, url, announcedAt: f.announcedAt })
      .onConflictDoNothing()
      .returning({ id: schema.fundingEvents.id });
    if (row) {
      n++;
      const news = [{ title: f.title, url, date: f.announcedAt?.toISOString() }, ...company.recentNews].slice(0, 10);
      await db
        .update(schema.companies)
        .set({ recentNews: news, ...(certain && f.round ? { fundingStage: f.round } : {}) })
        .where(eq(schema.companies.id, company.id));
    }
  }
  return n;
}

export type SourceName = "ats" | "remotive" | "remoteok" | "hn" | "yc" | "x" | "funding";
export const ALL_SOURCES: SourceName[] = ["ats", "remotive", "remoteok", "hn", "yc", "x", "funding"];

/** Remotive asks to be read at most four times a day. The schedule does that, so a search in between leaves it out. */
const REMOTIVE_PAUSE = 5.9 * 3_600_000;

/** Pull from every configured source, ingest, and score for all users. Each source fails independently. */
export async function runDiscovery(sources: SourceName[] = ALL_SOURCES) {
  const report: Record<string, { ok: boolean; count: number; error?: string }> = {};
  const all: RawJob[] = [];
  const whole: { board: Board; ids: string[] }[] = [];
  async function run<T>(name: string, fn: () => Promise<T[]>): Promise<T[]> {
    try {
      const found = await fn();
      report[name] = { ok: true, count: found.length };
      return found;
    } catch (e) {
      report[name] = { ok: false, count: 0, error: String(e instanceof Error ? e.message : e) };
      logger.warn(`discovery source ${name} failed`, { error: report[name].error });
      return [];
    }
  }
  /** One company may have no openings, but a list of everybody's jobs is never empty. */
  const list = (name: string, fn: () => Promise<RawJob[]>) =>
    run(name, async () => {
      const jobs = await fn();
      if (!jobs.length) throw new Error("It answered without a single job");
      return jobs;
    }).then((jobs) => all.push(...jobs));
  if (sources.includes("ats")) {
    const tracked = await db
      .select({ type: schema.companies.atsType, token: schema.companies.atsToken, company: schema.companies.name, domain: schema.companies.domain })
      .from(schema.companies)
      .where(and(isNotNull(schema.companies.atsToken), isNotNull(schema.companies.atsType)));
    const boards = new Map<string, Board>();
    for (const b of [...configuredBoards(), ...(tracked as Board[])]) if (!boards.has(`${b.type}:${b.token}`)) boards.set(`${b.type}:${b.token}`, b);
    await mapLimit([...boards], 5, ([name, board]) =>
      run(name, async () => {
        const jobs = await fetchAts(board.type, board.token);
        whole.push({ board, ids: jobs.map((j) => j.externalId) });
        if (!jobs.length) return [];
        // The settings only have its address
        const { name, domain } = board.company ? { name: board.company, domain: board.domain } : await companyForBoard(board, jobs);
        return jobs.map((j) => ({ ...j, company: name, companyDomain: domain ?? j.companyDomain }));
      }).then((jobs) => all.push(...jobs)),
    );
  }
  const remotive = sources.includes("remotive") && Date.now() - (await lastRead("remotive")) > REMOTIVE_PAUSE;
  if (remotive) await noteRead("remotive");
  await Promise.all([
    remotive && list("remotive", fetchRemotive),
    sources.includes("remoteok") && list("remoteok", fetchRemoteOk),
    sources.includes("hn") && list("hn", fetchHnWhosHiring),
    sources.includes("yc") && list("yc", fetchYc),
    sources.includes("x") && run("x", fetchXHiringPosts).then((jobs) => all.push(...jobs)),
  ]);
  const news = sources.includes("funding") ? await Promise.all(FUNDING_FEEDS.map((feed) => run(new URL(feed).host, () => fetchFundingNews(feed)))) : [];
  // Hiring pages first: they are the source, everything else is a copy
  const ingest = await ingestJobs(all.sort((a, b) => Number(isWholeBoard(b.source)) - Number(isWholeBoard(a.source))));
  let closed = 0;
  for (const { board, ids } of whole) closed += await closeMissing(board.type, board.token, ids);
  await scoreJobsForAllUsers(ingest.jobIds, ingest.updatedIds);
  const funding = await ingestFunding(news.flat());
  /** Sources that gave no answer, for whoever runs the server. */
  const failed = Object.keys(report).filter((name) => !report[name].ok).sort();
  return { report, ingest, funding, closed, failed };
}

let searching: ReturnType<typeof runDiscovery> | null = null;
/** A full search. Whoever asks while one is on gets that one. */
export const searchEverywhere = () => (searching ??= runDiscovery().finally(() => (searching = null)));

export interface FeedOptions {
  sinceHours?: number;
  minScore?: number;
  limit?: number;
  offset?: number;
  includeScams?: boolean;
  /** Also jobs that aren't open to this user (country, visa, citizenship). */
  includeIneligible?: boolean;
  includeClosed?: boolean;
  where?: SQL;
  /** The ones to put before all others. */
  first?: SQL;
}

/** Matches, best first. Scams, closed jobs and jobs the user can't get are left out and counted. */
export async function dailyFeed(userId: string, o: FeedOptions = {}) {
  const { jobs, jobMatches, companies } = schema;
  const base = and(eq(jobMatches.userId, userId), o.sinceHours ? gte(jobMatches.createdAt, new Date(Date.now() - o.sinceHours * 3_600_000)) : undefined, ne(jobMatches.status, "dismissed"), o.where);
  const open = o.includeClosed ? undefined : isNull(jobs.closedAt);
  const safe = o.includeScams ? undefined : lt(jobs.scamScore, 50);
  const list = db
    .select({ match: jobMatches, job: jobs, company: companies })
    .from(jobMatches)
    .innerJoin(jobs, eq(jobMatches.jobId, jobs.id))
    .leftJoin(companies, eq(jobs.companyId, companies.id))
    .where(and(base, open, safe, o.minScore ? sql`${shownScore} >= ${o.minScore}` : undefined, o.includeIneligible ? undefined : eq(jobMatches.eligible, true)))
    .orderBy(...(o.first ? [desc(o.first)] : []), desc(shownScore), desc(jobs.createdAt), jobs.id)
    .limit(o.limit ?? 50)
    .offset(o.offset ?? 0);
  const count = db
    .select({
      ineligible: sql<number>`(count(*) filter (where not ${jobMatches.eligible} and ${jobs.closedAt} is null and ${jobs.scamScore} < 50))::int`,
      scams: sql<number>`(count(*) filter (where ${jobs.scamScore} >= 50 and ${jobs.closedAt} is null))::int`,
      closed: sql<number>`(count(*) filter (where ${jobs.closedAt} is not null))::int`,
    })
    .from(jobMatches)
    .innerJoin(jobs, eq(jobMatches.jobId, jobs.id))
    .where(base);
  const [rows, [hidden]] = await Promise.all([list, count]);
  return { rows: rows.map((r) => ({ ...r, match: shownMatch(r.match) })), hidden: { ineligible: o.includeIneligible ? 0 : hidden.ineligible, scams: o.includeScams ? 0 : hidden.scams, closed: o.includeClosed ? 0 : hidden.closed } };
}

/** "₹40,000 a month" and "₹4,80,000 a year" side by side, for the job page. */
export const yearlyPay = (j: Pick<Job, "salaryMin" | "salaryMax" | "salaryPeriod" | "currency">) => {
  const [min, max] = [j.salaryMin, j.salaryMax].map((n) => (n ? annualPay(n, j.salaryPeriod, j.currency) : null));
  return min || max ? { min, max, currency: j.currency } : null;
};
