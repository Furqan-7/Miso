import { annualPay, dedupeKey, detectScam, inferPayPeriod, newsIsAbout, scoreJob, singleLine, visible, workModeOf, type ProfileForMatching, type TargetRole } from "shared";
import { and, asc, count, desc, eq, gte, inArray, isNotNull, isNull, lt, ne, sql, type SQL } from "drizzle-orm";
import { z } from "zod";
import { mapLimit } from "../lib/async";
import { aiStructured } from "../lib/llm";
import { db, schema } from "db";
import { pgCode } from "../lib/errors";
import { httpUrl } from "../lib/http";
import { logger } from "../lib/logger";
import { UNTRUSTED_RULE, untrusted } from "../lib/untrusted";
import { findOrCreateCompany, type Company } from "../services/companies";
import { jobFor, openTo, type Job } from "../services/jobs";
import { notifyOnce } from "../services/notify";
import { spendQuota, type PlanUser } from "../services/usage";
import { fetchHnWhosHiring } from "./hackerNews";
import { closeMissing } from "./jobCheck";
import {
  configuredBoards,
  fetchAts,
  fetchFundingNews,
  fetchRemoteOk,
  fetchRemotive,
  fetchXHiringPosts,
  fetchYc,
  isUserSource,
  isWholeBoard,
  type Board,
  type FundingItem,
  type RawJob,
} from "./sources";

type JobPatch = Partial<typeof schema.jobs.$inferInsert>;

const DAY = 86_400_000;

export interface IngestResult {
  received: number;
  inserted: number;
  merged: number;
  /** New jobs. */
  jobIds: string[];
  /** Jobs we already had that changed in a way that matters for the match. */
  updatedIds: string[];
}

const chunks = <T>(list: T[], size: number) => Array.from({ length: Math.ceil(list.length / size) }, (_, i) => list.slice(i * size, (i + 1) * size));

const keyOf = (r: RawJob) => (r.isHiringPost ? `post|${r.externalId}` : dedupeKey({ company: r.company, title: r.title, location: r.remote ? "remote" : r.location }));

/** The facts of a posting, cleaned and worked out the same way whether it's new or an update. */
function factsOf(r: RawJob, description = r.description) {
  const workMode = workModeOf({ title: r.title, description, location: r.location, remote: r.remote, workMode: r.workMode });
  const salaryMin = r.salaryMin ?? null;
  const salaryMax = r.salaryMax ?? null;
  const salaryPeriod = r.salaryPeriod ?? inferPayPeriod(salaryMax ?? salaryMin ?? 0, r.currency);
  const scam = detectScam({ title: r.title, company: r.company, description, url: r.url, salaryMin, salaryMax, currency: r.currency, salaryPeriod, verifiedSource: isWholeBoard(r.source) });
  return {
    location: r.location ? singleLine(r.location, 300) || null : null,
    remote: workMode === "remote",
    workMode,
    employmentType: r.employmentType ?? null,
    description: description.slice(0, 30000),
    salaryMin,
    salaryMax,
    currency: r.currency ?? null,
    salaryPeriod: salaryMin || salaryMax ? salaryPeriod : null,
    scamScore: scam.score,
    scamReasons: scam.reasons,
  };
}

/** What a second sighting of a job tells us. Null = nothing new except that it's still there. */
function mergeInto(old: Job, r: RawJob, now: Date, stillListed: Set<string>): JobPatch | null {
  // Somebody's copy of a page never changes what everybody sees
  if (isUserSource(r.source) && !old.addedByUserId) return null;
  const patch: JobPatch = {};
  if (!old.sources.some((s) => s.url === r.url)) patch.sources = [...old.sources, { source: r.source, url: r.url }].slice(-20);
  const trust = (source: string) => (isWholeBoard(source) ? 1 : 0);
  const sameBoard = isWholeBoard(r.source) && old.source === r.source;
  if (trust(r.source) > trust(old.source)) Object.assign(patch, { source: r.source, externalId: r.externalId, url: r.url, title: r.title, ...factsOf(r) });
  else if (sameBoard ? r.description.slice(0, 30000) !== old.description : trust(r.source) === trust(old.source) && r.description.length > old.description.length) Object.assign(patch, factsOf(r));
  else if (!old.salaryMin && !old.salaryMax && (r.salaryMin || r.salaryMax)) {
    const { salaryMin, salaryMax, currency, salaryPeriod } = factsOf(r);
    Object.assign(patch, { salaryMin, salaryMax, currency, salaryPeriod });
  }
  const newNumber = old.externalId !== r.externalId && !stillListed.has(old.externalId ?? "");
  // Only the company's own page can say that a job from there is open again; elsewhere it has to be a new post
  const back = old.closedAt && (isWholeBoard(old.source) ? sameBoard : newNumber || Boolean(r.postedAt && r.postedAt > old.closedAt));
  if (back || (sameBoard && newNumber)) {
    const again = newNumber || now.getTime() - old.closedAt!.getTime() > 3 * DAY; // sooner was a hiccup, not a repost
    Object.assign(patch, { closedAt: null, externalId: r.externalId, url: r.url, ...(again ? { repostCount: old.repostCount + 1, postedAt: r.postedAt ?? now } : {}) });
  }
  return Object.keys(patch).length ? patch : null;
}

/**
 * Upsert raw jobs: dedupe across platforms, attach companies, compute scam signals, notice reposts. What we
 * read at a source is the same for everybody; what `addedBy` typed in or captured stays theirs, until we
 * read the same job ourselves. `landed` says which job each posting turned out to be.
 */
async function store(raw: RawJob[], now: Date, addedBy?: string) {
  const result: IngestResult = { received: raw.length, inserted: 0, merged: 0, jobIds: [], updatedIds: [] };
  const landed: { id: string; url: string }[] = [];
  const jobs = raw.flatMap((r) => {
    const [title, company, url] = [singleLine(r.title ?? "", 200), singleLine(r.company ?? "", 120), httpUrl(r.url)];
    return title && company && url ? [{ ...r, title, company, url, description: visible((r.description ?? "").replace(/\u0000/g, "")) }] : [];
  });
  const stillListed = new Set(jobs.map((r) => r.externalId));
  for (const batch of chunks(jobs, 300)) {
    // Two companies can share a name: a different web domain makes it a different job
    const ownKey = (r: RawJob) => (r.companyDomain && !r.isHiringPost ? `${keyOf(r)}|${r.companyDomain}` : null);
    const found = await db
      .select({ job: schema.jobs, domain: schema.companies.domain })
      .from(schema.jobs)
      .leftJoin(schema.companies, eq(schema.jobs.companyId, schema.companies.id))
      .where(inArray(schema.jobs.dedupeKey, [...new Set(batch.flatMap((r) => [keyOf(r), ownKey(r)]).filter((k): k is string => k !== null))]))
      .orderBy(asc(schema.jobs.createdAt));
    const known = new Map<string, typeof found>();
    for (const f of found) known.set(f.job.dedupeKey, [...(known.get(f.job.dedupeKey) ?? []), f]);
    const seen = { anywhere: new Set<string>(), onBoard: new Set<string>() };
    for (const r of batch) {
      const typed = isUserSource(r.source);
      // The job everybody sees, else this user's own copy. What we read ourselves takes over anybody's copy
      const find = (key: string) => {
        const rows = known.get(key) ?? [];
        return rows.find((f) => !f.job.addedByUserId) ?? rows.find((f) => f.job.addedByUserId === addedBy) ?? (typed ? undefined : rows[0]);
      };
      let key = keyOf(r);
      const special = ownKey(r);
      const byName = find(key);
      if (special && (find(special) || (byName?.domain && byName.domain !== r.companyDomain))) key = special;
      const hit = find(key);
      const settle = (job: Job, domain: string | null) => {
        known.set(key, [...(known.get(key) ?? []).filter((f) => f.job.id !== job.id), { job, domain }]);
        landed.push({ id: job.id, url: r.url });
      };
      const copyOf = hit && !typed ? hit.job.addedByUserId : null;
      if (hit && !copyOf) {
        if (!typed) seen.anywhere.add(hit.job.id);
        if (isWholeBoard(r.source)) seen.onBoard.add(hit.job.id);
        const patch = mergeInto(hit.job, r, now, stillListed);
        const [row] = patch ? await db.update(schema.jobs).set(patch).where(eq(schema.jobs.id, hit.job.id)).returning() : [hit.job];
        settle(row, hit.domain);
        if (patch?.sources) result.merged++;
        if (Object.keys(patch ?? {}).some((k) => k !== "sources")) result.updatedIds.push(row.id);
        continue;
      }
      const company = await findOrCreateCompany({ name: r.company, domain: r.companyDomain, location: r.location, byUser: typed });
      const values = {
        source: r.source,
        externalId: r.externalId,
        url: r.url,
        title: r.title,
        companyName: r.company,
        companyId: company.id,
        tags: (r.tags ?? []).slice(0, 20),
        postedAt: r.postedAt && !Number.isNaN(r.postedAt.getTime()) && r.postedAt <= now ? r.postedAt : null,
        dedupeKey: key,
        sources: [{ source: r.source, url: r.url }],
        addedByUserId: typed ? (addedBy ?? null) : null,
        isHiringPost: Boolean(r.isHiringPost),
        lastSeenAt: now,
        checkedAt: isWholeBoard(r.source) ? now : null,
        openAt: isWholeBoard(r.source) ? now : null,
        ...factsOf(r),
      };
      // Somebody typed in this very job: all of it makes way for what the source says, and only they keep their
      // page. With another company of that name behind it, theirs stays as it is
      if (hit && copyOf && hit.job.companyId === company.id) {
        const [row] = await db
          .update(schema.jobs)
          .set({ ...values, closedAt: null })
          .where(eq(schema.jobs.id, hit.job.id))
          .returning()
          .catch((e) => {
            if (pgCode(e) !== "23505") throw e;
            return []; // stored a moment ago: picked up below
          });
        if (row) {
          await db.update(schema.jobMatches).set({ ownUrls: hit.job.sources.map((s) => s.url) }).where(and(eq(schema.jobMatches.jobId, row.id), eq(schema.jobMatches.userId, copyOf)));
          settle(row, company.domain);
          result.merged++;
          result.updatedIds.push(row.id);
          continue;
        }
      }
      const [made] = await db.insert(schema.jobs).values(values).onConflictDoNothing().returning();
      const { dedupeKey: k, addedByUserId: owner } = schema.jobs;
      const row = made ?? (await db.select().from(schema.jobs).where(and(eq(k, key), values.addedByUserId ? eq(owner, values.addedByUserId) : isNull(owner))))[0];
      if (row) settle(row, company.domain);
      if (!made) continue;
      result.inserted++;
      result.jobIds.push(made.id);
    }
    if (seen.anywhere.size) await db.update(schema.jobs).set({ lastSeenAt: now }).where(inArray(schema.jobs.id, [...seen.anywhere]));
    if (seen.onBoard.size) await db.update(schema.jobs).set({ checkedAt: now, openAt: now }).where(inArray(schema.jobs.id, [...seen.onBoard]));
  }
  return { result, landed };
}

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

/** Score jobs for one user (all recent open jobs if `jobIds` is omitted, which is what a changed profile needs). */
export async function scoreJobsForUser(userId: string, jobIds?: string[]): Promise<number> {
  const [profile] = await db.select().from(schema.profiles).where(eq(schema.profiles.userId, userId));
  if (!profile || (jobIds && !jobIds.length)) return 0;
  const mp = toMatchingProfile(profile);
  const rows = await db
    .select({ job: schema.jobs, company: schema.companies })
    .from(schema.jobs)
    .leftJoin(schema.companies, eq(schema.jobs.companyId, schema.companies.id))
    .where(and(openTo(userId), jobIds ? inArray(schema.jobs.id, jobIds) : and(isNull(schema.jobs.closedAt), gte(schema.jobs.lastSeenAt, new Date(Date.now() - 60 * DAY)))))
    .orderBy(desc(schema.jobs.createdAt))
    .limit(5000);
  const { jobMatches } = schema;
  for (const batch of chunks(rows, 500)) {
    const values = batch.map(({ job, company }) => {
      const m = scoreJob(mp, {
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
      });
      // Likely scams are pushed down hard.
      const score = job.scamScore >= 50 ? Math.min(m.score, 10) : job.scamScore >= 25 ? Math.round(m.score * 0.7) : m.score;
      return { userId, jobId: job.id, score, reasons: m.reasons, matchedSkills: m.matchedSkills, missingSkills: m.missingSkills, eligible: m.eligible, ineligibleReason: m.ineligibleReason ?? null };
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
          matchedSkills: fresh("matched_skills"),
          missingSkills: fresh("missing_skills"),
          eligible: fresh("eligible"),
          ineligibleReason: fresh("ineligible_reason"),
          // The AI's opinion was about the old facts
          aiScore: sql`case when ${jobMatches.score} = excluded.score then ${jobMatches.aiScore} end`,
        },
      });
  }
  return rows.length;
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

/** Our own score, averaged with the AI's when the user asked for a second opinion. */
export const shownScore = sql<number>`(case when ${schema.jobMatches.aiScore} is null or not ${schema.jobMatches.eligible} then ${schema.jobMatches.score} else round((${schema.jobMatches.score} + ${schema.jobMatches.aiScore}) / 2.0) end)::int`;
type Match = typeof schema.jobMatches.$inferSelect;
export const shownMatch = (m: Match): Match => ({ ...m, score: m.aiScore == null || !m.eligible ? m.score : Math.round((m.score + m.aiScore) / 2), reasons: m.aiScore != null && m.aiReasons.length ? m.aiReasons : m.reasons });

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
    fallback: () => ({ score: base.score, reasons: base.reasons, concerns: base.missingSkills.map((s) => `No ${s} experience listed`) }),
  });
  if (source === "ai") [base] = await db.update(schema.jobMatches).set({ aiScore: Math.round(data.score), aiReasons: data.reasons.slice(0, 8) }).where(mine).returning();
  return { score: shownMatch(base).score, reasons: data.reasons, concerns: [...(base.ineligibleReason ? [base.ineligibleReason] : []), ...data.concerns], source };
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

/** Pull from every configured source, ingest, and score for all users. Each source fails independently. */
export async function runDiscovery(sources: SourceName[] = ALL_SOURCES) {
  const report: Record<string, { ok: boolean; count: number; error?: string }> = {};
  const all: RawJob[] = [];
  const whole: { board: Board; ids: string[] }[] = [];
  const run = async (name: string, fn: () => Promise<RawJob[]>) => {
    try {
      const jobs = await fn();
      all.push(...jobs);
      report[name] = { ok: true, count: jobs.length };
    } catch (e) {
      report[name] = { ok: false, count: 0, error: String(e instanceof Error ? e.message : e) };
      logger.warn(`discovery source ${name} failed`, { error: report[name].error });
    }
  };
  if (sources.includes("ats")) {
    const tracked = await db
      .select({ type: schema.companies.atsType, token: schema.companies.atsToken, company: schema.companies.name, domain: schema.companies.domain })
      .from(schema.companies)
      .where(and(isNotNull(schema.companies.atsToken), isNotNull(schema.companies.atsType)));
    const boards = new Map<string, Board>();
    for (const b of [...configuredBoards(), ...(tracked as Board[])]) if (!boards.has(`${b.type}:${b.token}`)) boards.set(`${b.type}:${b.token}`, b);
    await mapLimit([...boards], 5, ([name, board]) =>
      run(name, async () => {
        const jobs = (await fetchAts(board.type, board.token)).map((j) => ({ ...j, company: board.company ?? j.company, companyDomain: board.domain ?? j.companyDomain }));
        whole.push({ board, ids: jobs.map((j) => j.externalId) });
        return jobs;
      }),
    );
  }
  await Promise.all([
    sources.includes("remotive") && run("remotive", () => fetchRemotive()),
    sources.includes("remoteok") && run("remoteok", () => fetchRemoteOk()),
    sources.includes("hn") && run("hn", () => fetchHnWhosHiring()),
    sources.includes("yc") && run("yc", () => fetchYc()),
    sources.includes("x") && run("x", () => fetchXHiringPosts()),
  ]);
  let funding = 0;
  if (sources.includes("funding")) {
    try {
      funding = await ingestFunding(await fetchFundingNews());
      report.funding = { ok: true, count: funding };
    } catch (e) {
      report.funding = { ok: false, count: 0, error: String(e) };
    }
  }
  // Hiring pages first: they are the source, everything else is a copy
  const ingest = await ingestJobs(all.sort((a, b) => Number(isWholeBoard(b.source)) - Number(isWholeBoard(a.source))));
  let closed = 0;
  for (const { board, ids } of whole) closed += await closeMissing(board.type, board.token, ids);
  await scoreJobsForAllUsers(ingest.jobIds, ingest.updatedIds);
  return { report, ingest, funding, closed };
}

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
}

/** Matches, best first. Scams, closed jobs and jobs the user can't get are left out and counted. */
export async function dailyFeed(userId: string, o: FeedOptions = {}) {
  const { jobs, jobMatches, companies } = schema;
  const base = and(eq(jobMatches.userId, userId), o.sinceHours ? gte(jobMatches.createdAt, new Date(Date.now() - o.sinceHours * 3_600_000)) : undefined, ne(jobMatches.status, "dismissed"), o.where);
  const open = o.includeClosed ? undefined : isNull(jobs.closedAt);
  const safe = o.includeScams ? undefined : lt(jobs.scamScore, 50);
  const rows = await db
    .select({ match: jobMatches, job: jobs, company: companies })
    .from(jobMatches)
    .innerJoin(jobs, eq(jobMatches.jobId, jobs.id))
    .leftJoin(companies, eq(jobs.companyId, companies.id))
    .where(and(base, open, safe, o.minScore ? sql`${shownScore} >= ${o.minScore}` : undefined, o.includeIneligible ? undefined : eq(jobMatches.eligible, true)))
    .orderBy(desc(shownScore), desc(jobs.createdAt), jobs.id)
    .limit(o.limit ?? 50)
    .offset(o.offset ?? 0);
  const [hidden] = await db
    .select({
      ineligible: sql<number>`(count(*) filter (where not ${jobMatches.eligible} and ${jobs.closedAt} is null and ${jobs.scamScore} < 50))::int`,
      scams: sql<number>`(count(*) filter (where ${jobs.scamScore} >= 50 and ${jobs.closedAt} is null))::int`,
      closed: sql<number>`(count(*) filter (where ${jobs.closedAt} is not null))::int`,
    })
    .from(jobMatches)
    .innerJoin(jobs, eq(jobMatches.jobId, jobs.id))
    .where(base);
  return { rows: rows.map((r) => ({ ...r, match: shownMatch(r.match) })), hidden: { ineligible: o.includeIneligible ? 0 : hidden.ineligible, scams: o.includeScams ? 0 : hidden.scams, closed: o.includeClosed ? 0 : hidden.closed } };
}

/** "₹40,000 a month" and "₹4,80,000 a year" side by side, for the job page. */
export const yearlyPay = (j: Pick<Job, "salaryMin" | "salaryMax" | "salaryPeriod" | "currency">) => {
  const [min, max] = [j.salaryMin, j.salaryMax].map((n) => (n ? annualPay(n, j.salaryPeriod, j.currency) : null));
  return min || max ? { min, max, currency: j.currency } : null;
};
