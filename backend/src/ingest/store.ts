import { createHash } from "node:crypto";
import { dedupeKey, detectScam, inferPayPeriod, jaccard, placesIn, plainWords, singleLine, tidyText, workModeOf } from "shared";
import { and, eq, inArray, isNull, sql, type SQL } from "drizzle-orm";
import { db, schema } from "db";
import { chunks } from "../lib/async";
import { pgCode } from "../lib/errors";
import { httpUrl } from "../lib/http";
import { jobsAt, postingAt } from "../services/applyKit";
import { findOrCreateCompany, learnHomes, type Company } from "../services/companies";
import type { Job } from "../services/jobs";
import { postingNumber } from "./jobCheck";
import { isUserSource, isWholeBoard, type RawJob } from "./sources";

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

/** A posting as its source shows it now, cleaned up, with what it can be recognised by. */
interface Posting extends RawJob {
  /** Its number at the source. For what a user typed: the number their link leads to, if it does. */
  number: string | null;
  /** Company, title and place, the same wherever the job is shown. */
  key: string;
}

/** Whose numbers these are: one company's hiring page ("gh:acme"), or a job site ("remotive"). */
const listOf = (number: string) => number.toLowerCase().match(/^(?:gh|lever|ashby|workable):[^:]+|^[^:]*/)![0];
/** Two postings can share company, title and place. Then the second one's key goes on after a "#". */
const baseOf = (key: string) => key.split("#")[0];
const digest = (s: string) => createHash("sha256").update(s.toLowerCase()).digest("hex");
const ownKey = (p: Pick<Posting, "key" | "externalId">) => `${p.key}#${digest(p.externalId).slice(0, 16)}`;
/** Jobs we stored earlier have the company's web domain in the key when another company has the same name. */
const keysOf = (p: Posting) => [p.key, ...(p.companyDomain ? [`${p.key}|${p.companyDomain}`] : [])];

function cleaned(raw: RawJob[]): Posting[] {
  const taken = new Set<string>();
  return raw.flatMap((r) => {
    const [title, company, url] = [singleLine(r.title ?? "", 200), singleLine(r.company ?? "", 120), httpUrl(r.url)];
    if (!title || !company || !url || url.length > 20_000) return []; // a typed link has up to 2,000 letters, and one can take nine characters
    const typed = isUserSource(r.source);
    const number = typed ? postingNumber(url) : r.externalId;
    const externalId = number ?? r.externalId;
    if (!typed && taken.has(externalId.toLowerCase())) return [];
    taken.add(externalId.toLowerCase());
    const p = {
      ...r,
      title,
      company,
      url,
      number: number?.toLowerCase() ?? null,
      // For a typed job this is the whole link, which can be longer than an index takes
      externalId: externalId.length > 500 ? `${r.source}:${digest(externalId)}` : externalId,
      location: r.location ? singleLine(r.location, 300) || null : null,
      // Half an emoji at the end, or anywhere else, isn't text a database can keep
      description: tidyText((r.description ?? "").replace(/\u0000/g, ""), 30_000).replace(/\p{Surrogate}/gu, ""),
    };
    return [{ ...p, key: r.isHiringPost ? `post|${p.externalId}` : dedupeKey({ company, title, location: r.remote ? "remote" : p.location }) }];
  });
}

/** The facts of a posting, worked out the same way whether it's new or an update. */
function factsOf(p: RawJob) {
  const workMode = workModeOf(p);
  const salaryMin = p.salaryMin ?? null;
  const salaryMax = p.salaryMax ?? null;
  const salaryPeriod = p.salaryPeriod ?? inferPayPeriod(salaryMax ?? salaryMin ?? 0, p.currency);
  const scam = detectScam({ title: p.title, company: p.company, description: p.description, url: p.url, salaryMin, salaryMax, currency: p.currency, salaryPeriod, verifiedSource: isWholeBoard(p.source) });
  return {
    location: p.location ?? null,
    remote: workMode === "remote",
    workMode,
    employmentType: p.employmentType ?? null,
    description: p.description,
    tags: (p.tags ?? []).slice(0, 20),
    scamScore: scam.score,
    scamReasons: scam.reasons,
    ...(salaryMin || salaryMax ? { salaryMin, salaryMax, currency: p.currency ?? null, salaryPeriod } : {}),
  };
}

/** The day it was put up, as far as we can believe it. */
const postedOn = (p: RawJob, now: Date) => (p.postedAt && !Number.isNaN(p.postedAt.getTime()) && p.postedAt <= now ? p.postedAt : null);

/** 2 = the same place in the same words, 1 = the same countries, 0 = could be the same, -1 = somewhere else. */
function placeFit(a: string | null | undefined, b: string | null | undefined): number {
  const [x, y] = [a, b].map((l) => plainWords((l ?? "").toLowerCase()));
  if (x === y) return 2;
  const [p, q] = [a, b].map((l) => placesIn(l, { cities: true }).codes);
  const both = [...p].filter((c) => q.has(c)).length;
  if (p.size && q.size && !both) return -1;
  return both === p.size && both === q.size ? 1 : 0;
}

/** How much two texts have in common, from 0 to 1. Without a text we can't tell. */
const alike = (a: string, b: string) => (a === b || !a || !b ? 1 : jaccard(plainWords(a.toLowerCase()), plainWords(b.toLowerCase())));
/** Two openings with one title share at most 0.7 of their words, the same job put up again 0.9 and more. */
const SAME_WORDS = 0.8;

/** A job we have, and the web domain of the company behind it. */
interface Known {
  job: Job;
  domain: string | null;
}

/** The jobs a batch could be about, to be found by number, by link, or by company, title and place. */
class Shelf {
  private known = new Map<string, Known>();
  private ids = new Map<string, Set<string>>();

  private marksOf = (j: Job) => [`number ${(j.addedByUserId ? (postingNumber(j.url) ?? j.externalId) : j.externalId)?.toLowerCase()}`, `key ${baseOf(j.dedupeKey)}`, ...j.sources.map((s) => `link ${s.url}`)];

  put(k: Known) {
    this.known.set(k.job.id, k);
    for (const mark of this.marksOf(k.job)) {
      if (!this.ids.has(mark)) this.ids.set(mark, new Set());
      this.ids.get(mark)!.add(k.job.id);
    }
  }
  private find(marks: string[]): Known[] {
    const found = [...new Set(marks.flatMap((m) => [...(this.ids.get(m) ?? [])]))].map((id) => this.known.get(id)!);
    return found.filter((k) => this.marksOf(k.job).some((m) => marks.includes(m)));
  }
  numbered = (number: string | null) => (number ? this.find([`number ${number}`]) : []);
  linked = (url: string) => this.find([`link ${url}`]);
  keyed = (keys: string[]) => this.find(keys.map((k) => `key ${k}`));
}

/** The same company and title in a place that fits, and how well place and text agree. */
interface Candidate extends Known {
  place: number;
  words: number;
}
/** Is the first of them clearly the one that's meant? */
const isClear = ([best, second]: Candidate[]) => Boolean(best) && (!second || (best.place === 2 && second.place < 2) || (best.words >= SAME_WORDS && second.words < SAME_WORDS));

/** What a posting is to a job we have: that very posting, the same job put up again, a better source for it, or just one more link to it. */
type How = "itself" | "again" | "better" | "link";

/** Put up long after the other one was closed, so it's news and not a copy that nobody took down. */
const longAfter = (job: Job, p: Posting) => Boolean(job.closedAt && p.postedAt && p.postedAt.getTime() - job.closedAt.getTime() > 14 * DAY);

/** Is this job of ours the one in the posting? `now` has what the lists show at this moment, or nothing when we only looked at one posting. */
function relation(job: Job, p: Posting, now: Map<string | null, Posting> | null): How | null {
  const [had, has] = [isWholeBoard(job.source), isWholeBoard(p.source)];
  if (job.isHiringPost) return null; // "We're hiring" is not one of the jobs
  if (had && !has) return longAfter(job, p) ? "better" : "link";
  if (!had && has) return "better";
  const sameList = listOf(job.externalId ?? "") === listOf(p.externalId);
  const other = now?.get(job.externalId?.toLowerCase() ?? null);
  if (!sameList && !has) {
    // On two job sites: the one with more to read is shown
    if (job.closedAt) return p.postedAt && p.postedAt > job.closedAt ? "better" : "link";
    return p.description.length > job.description.length ? "better" : "link";
  }
  if (other ? false : now && sameList ? true : job.closedAt) {
    // The company took the old one down. A job site's list only shows the latest, so there the title has to do
    return !has || alike(job.description, p.description) >= SAME_WORDS ? (sameList ? "again" : "better") : null;
  }
  // Two numbers at the same time are two jobs, unless one says word for word what the other says
  const twin = other ?? job;
  const same = plainWords(twin.description) === plainWords(p.description) && (!sameList || (twin.title === p.title && placeFit(twin.location, p.location) === 2));
  return same ? (sameList || other ? "link" : "better") : null;
}

/** What to change on a job after coming across it again. `sure` = it can't be about another job with the same title. */
function changes(job: Job, p: Posting, how: How, sure: boolean, now: Date): JobPatch {
  const known = job.sources.some((s) => s.url === p.url);
  const next: JobPatch = known ? {} : { sources: [...job.sources, { source: p.source, url: p.url }].slice(-20) };
  const facts = factsOf({ ...p, location: p.location ?? job.location, employmentType: p.employmentType ?? (job.employmentType as RawJob["employmentType"]) });
  const { salaryMin, salaryMax, currency, salaryPeriod } = facts;
  if (how === "link" && sure && facts.salaryPeriod !== undefined && !job.salaryMin && !job.salaryMax) Object.assign(next, { salaryMin, salaryMax, currency, salaryPeriod });
  if (isUserSource(p.source)) {
    if (p.description.length > job.description.length) Object.assign(next, facts);
    // They found it somewhere else
    if (job.closedAt && next.sources) Object.assign(next, { closedAt: null, url: p.url, externalId: p.externalId });
  } else if (how !== "link") {
    const posted = postedOn(p, now);
    // The same number in other letters (gh:Acme:1) is no news
    const externalId = job.externalId?.toLowerCase() === p.externalId.toLowerCase() ? job.externalId : p.externalId;
    Object.assign(next, { source: p.source, externalId, url: p.url, title: p.title, ...facts });
    const closedFor = job.closedAt ? now.getTime() - job.closedAt.getTime() : 0;
    if (how === "again") {
      // One of two that were up side by side is still there: that's not putting it up again
      const gap = known ? 0 : posted && job.postedAt ? posted.getTime() - job.postedAt.getTime() : Infinity;
      Object.assign(next, { closedAt: null, postedAt: gap >= 7 * DAY ? (posted ?? now) : job.postedAt });
      // "Who is hiring?" starts over every month, which says nothing about the job
      if (gap >= 7 * DAY && p.source !== "hn") next.repostCount = job.repostCount + 1;
    } else if (how === "better") {
      // The company knows best when it put the job up, and moving to another hiring system doesn't make it new
      Object.assign(next, { closedAt: null, postedAt: isWholeBoard(job.source) && !longAfter(job, p) ? (job.postedAt ?? posted) : (posted ?? job.postedAt) });
    } else if (closedFor && (isWholeBoard(p.source) || (posted && posted > job.closedAt!))) {
      Object.assign(next, { closedAt: null });
      if (closedFor > 3 * DAY) Object.assign(next, { repostCount: job.repostCount + 1, postedAt: posted ?? now }); // sooner was a hiccup
    } else next.postedAt = job.postedAt ?? posted;
  }
  const same = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
  return Object.fromEntries(Object.entries(next).filter(([k, v]) => !same(v, job[k as keyof Job])));
}

/** Two readers at the same moment can both want to store a posting. The second one leaves it to the first. */
async function unlessTaken<T>(write: PromiseLike<T[]>): Promise<T | undefined> {
  try {
    return (await write)[0];
  } catch (e) {
    if (pgCode(e) !== "23505") throw e;
    return undefined;
  }
}

/**
 * Stores postings: each one is a job of its own, wherever else it's shown and whatever happens to its title,
 * and the same job on several sites is one job. Attaches companies, works out scam signals and notices
 * reposts. What we read at a source is the same for everybody; what `addedBy` typed in or captured stays
 * theirs, until we read the same job ourselves. `landed` says which job each posting turned out to be.
 */
export async function store(raw: RawJob[], now: Date, addedBy?: string) {
  const { jobs } = schema;
  const result: IngestResult = { received: raw.length, inserted: 0, merged: 0, jobIds: [], updatedIds: [] };
  const landed: { id: string; url: string }[] = [];
  const postings = cleaned(raw);
  const lists = addedBy ? null : new Map(postings.map((p) => [p.number, p]));
  const places = new Map<string, (string | null | undefined)[]>();
  const companies = new Map<string, Company>();
  const companyOf = async (p: Posting) => {
    const name = `${p.company}|${p.companyDomain ?? ""}`;
    const typed = isUserSource(p.source);
    // Where a company is shows in all of its jobs together, but of a typed one there's nothing else
    if (!companies.has(name)) companies.set(name, await findOrCreateCompany({ name: p.company, domain: p.companyDomain, location: typed ? p.location : null, byUser: typed }));
    return companies.get(name)!;
  };

  for (const batch of chunks(postings, 300)) {
    const shelf = new Shelf();
    const numbers = [...new Set(batch.flatMap((p) => [p.number, isWholeBoard(p.source) ? null : postingNumber(p.url)?.toLowerCase()]).filter((x): x is string => Boolean(x)))];
    const links = batch.filter((p) => !isUserSource(p.source)).map((p) => JSON.stringify([{ url: p.url }]));
    // Three questions, so that each one has its own index
    const having = (what: SQL) => db.select({ job: jobs, domain: schema.companies.domain }).from(jobs).leftJoin(schema.companies, eq(jobs.companyId, schema.companies.id)).where(what);
    const found = await Promise.all([
      numbers.length ? having(inArray(sql`lower(${jobs.externalId})`, numbers)) : [],
      having(inArray(sql`split_part(${jobs.dedupeKey}, '#', 1)`, [...new Set(batch.flatMap(keysOf))])),
      links.length ? having(sql`${jobs.sources} @> any(${sql.param(links)}::jsonb[])`) : [],
    ]);
    // The open ones first, and of those the one we've had the longest
    const order = (k: Known) => (k.job.closedAt ? 1e15 : 0) + k.job.createdAt.getTime();
    for (const k of found.flat().sort((a, b) => order(a) - order(b))) shelf.put(k);
    // What the typed links lead to, when an address says which posting it is
    const pages = new Map<string, Job>();
    const typedLinks = batch.filter((p) => isUserSource(p.source) && postingAt(p.url) && !shelf.numbered(p.number).length).map((p) => p.url);
    if (addedBy) for (const [url, job] of await jobsAt(addedBy, typedLinks)) pages.set(postingAt(url)!, job);

    const sameCompany = (k: Known, p: Posting) => !k.domain || !p.companyDomain || k.domain === p.companyDomain;
    /** Same company, title and place, the likeliest first. */
    const candidates = (p: Posting, keep: (k: Known) => boolean): Candidate[] => {
      const all = shelf.keyed(keysOf(p)).filter((k) => keep(k) && sameCompany(k, p)).map((k) => ({ ...k, place: placeFit(k.job.location, p.location) })).filter((k) => k.place >= 0);
      const words = (k: Known) => (all.length > 1 ? alike(k.job.description, p.description) : 1);
      return all.map((k) => ({ ...k, words: words(k) })).sort((a, b) => b.place / 2 + b.words - (a.place / 2 + a.words));
    };

    /** The job everybody sees that this posting is, or is about. */
    const recognise = (p: Posting): (Known & { how: How; sure: boolean }) | null => {
      const shared = (k: Known) => !k.job.addedByUserId;
      const itself = shelf.numbered(p.number).find(shared);
      if (itself) return { ...itself, how: "itself", sure: true };
      if (p.isHiringPost) return null;
      // An address is as good as a number: the posting's own, or the one on the company's page that a job site links to
      const linked = [...(isWholeBoard(p.source) ? [] : shelf.numbered(postingNumber(p.url)?.toLowerCase() ?? null)), ...shelf.linked(p.url)].filter(shared);
      const similar = candidates(p, shared);
      for (const k of [...linked, ...similar]) {
        const how = relation(k.job, p, lists);
        if (how) return { ...k, how, sure: linked.includes(k) || (k === similar[0] && isClear(similar)) };
      }
      return null;
    };

    /** The job a user means: one that everybody sees, or their own copy. */
    const meant = (p: Posting): Known | null => {
      const theirs = (k: Known) => !k.job.addedByUserId || k.job.addedByUserId === addedBy;
      const everybodys = (k: Known) => !k.job.addedByUserId;
      const named = shelf.numbered(p.number).filter(theirs);
      if (named.length) return named.find(everybodys) ?? named[0];
      const there = pages.get(postingAt(p.url) ?? "");
      if (there) return { job: there, domain: null };
      // Their link leads to another posting on the same page
      const another = (k: Known) => {
        const number = k.job.addedByUserId ? postingNumber(k.job.url) : k.job.externalId;
        return Boolean(p.number && number && listOf(number) === listOf(p.number) && number.toLowerCase() !== p.number);
      };
      // That ours was closed last week is worth knowing. One from last spring has nothing to do with what they found
      const longGone = (k: Known) => Boolean(k.job.closedAt && now.getTime() - k.job.closedAt.getTime() > 30 * DAY);
      const similar = candidates(p, (k) => everybodys(k) && !k.job.isHiringPost && !another(k) && !longGone(k));
      // When several could be meant, what they typed says more than a guess of ours
      if (isClear(similar)) return similar[0];
      return candidates(p, (k) => !everybodys(k) && theirs(k) && !another(k))[0] ?? null;
    };

    const keyFor = (p: Posting, owner: string | null) => (shelf.keyed([p.key]).some((k) => k.job.dedupeKey === p.key && k.job.addedByUserId === owner) ? ownKey(p) : p.key);
    const seen = { anywhere: new Set<string>(), onBoard: new Set<string>() };
    const settle = (p: Posting, k: Known) => {
      shelf.put(k);
      landed.push({ id: k.job.id, url: p.url });
      const page = isUserSource(p.source) && postingAt(p.url);
      if (page) pages.set(page, k.job);
      if (!isUserSource(p.source) || k.job.addedByUserId) seen.anywhere.add(k.job.id);
      if (isWholeBoard(p.source)) seen.onBoard.add(k.job.id);
      if (lists && k.job.companyId) places.set(k.job.companyId, [...(places.get(k.job.companyId) ?? []), p.location]);
    };

    for (const p of batch) {
      const typed = isUserSource(p.source);
      const own = typed ? meant(p) : null;
      const hit = typed ? own && { ...own, how: "link" as const, sure: true } : recognise(p);
      if (hit) {
        // Somebody's copy of a page never changes what everybody sees
        const patch = typed && !hit.job.addedByUserId ? {} : changes(hit.job, p, hit.how, hit.sure, now);
        if (!typed && hit.how !== "link" && !keysOf(p).includes(baseOf(hit.job.dedupeKey))) patch.dedupeKey = keyFor(p, null);
        const row = Object.keys(patch).length ? await unlessTaken(db.update(jobs).set(patch).where(eq(jobs.id, hit.job.id)).returning()) : undefined;
        settle(p, { job: row ?? hit.job, domain: hit.domain });
        if (row && patch.sources) result.merged++;
        if (row && Object.keys(patch).some((k) => k !== "sources")) result.updatedIds.push(row.id);
        continue;
      }

      const company = await companyOf(p);
      const values = {
        source: p.source,
        externalId: p.externalId,
        url: p.url,
        title: p.title,
        companyName: p.company,
        companyId: company.id,
        postedAt: postedOn(p, now),
        sources: [{ source: p.source, url: p.url }],
        addedByUserId: typed ? (addedBy ?? null) : null,
        isHiringPost: Boolean(p.isHiringPost),
        lastSeenAt: now,
        checkedAt: isWholeBoard(p.source) ? now : null,
        openAt: isWholeBoard(p.source) ? now : null,
        ...factsOf(p),
      };
      if (!typed) {
        // Somebody typed in this very job: all of it makes way for what the source says, and only they keep their
        // page. With another company of that name behind it, theirs stays as it is
        const typedIn = (k: Known) => Boolean(k.job.addedByUserId) && k.job.companyId === company.id && !p.isHiringPost;
        // One comment on Hacker News can be about several jobs, so there the title has to agree too
        const at = [...shelf.numbered(p.number), ...(p.source === "hn" ? [] : shelf.linked(p.url))];
        const copy = at.find(typedIn) ?? candidates(p, (k) => typedIn(k) && !postingNumber(k.job.url))[0];
        const row = copy && (await unlessTaken(db.update(jobs).set({ salaryMin: null, salaryMax: null, currency: null, salaryPeriod: null, ...values, dedupeKey: keyFor(p, null), closedAt: null }).where(eq(jobs.id, copy.job.id)).returning()));
        if (copy && row) {
          await db.update(schema.jobMatches).set({ ownUrls: copy.job.sources.map((s) => s.url) }).where(and(eq(schema.jobMatches.jobId, row.id), eq(schema.jobMatches.userId, copy.job.addedByUserId!)));
          settle(p, { job: row, domain: company.domain });
          result.merged++;
          result.updatedIds.push(row.id);
          continue;
        }
        // Its link was on another job, from when the two were alike
        for (const k of shelf.linked(p.url).filter((k) => !k.job.addedByUserId)) {
          const [left] = await db.update(jobs).set({ sources: k.job.sources.filter((s) => s.url !== p.url) }).where(eq(jobs.id, k.job.id)).returning();
          if (left) shelf.put({ ...k, job: left });
        }
      }
      for (const key of new Set([keyFor(p, values.addedByUserId), ownKey(p)])) {
        const [made] = await db.insert(jobs).values({ ...values, dedupeKey: key }).onConflictDoNothing().returning();
        const owner = values.addedByUserId ? eq(jobs.addedByUserId, values.addedByUserId) : isNull(jobs.addedByUserId);
        // Somebody else stored it a moment ago, or another posting took its key
        const row = made ?? (await db.select().from(jobs).where(and(owner, typed ? eq(jobs.dedupeKey, key) : eq(sql`lower(${jobs.externalId})`, p.number!))))[0];
        if (!row) continue;
        settle(p, { job: row, domain: company.domain });
        if (made) {
          result.inserted++;
          result.jobIds.push(made.id);
        }
        break;
      }
    }
    if (seen.anywhere.size) await db.update(jobs).set({ lastSeenAt: now }).where(inArray(jobs.id, [...seen.anywhere]));
    if (seen.onBoard.size) await db.update(jobs).set({ checkedAt: now, openAt: now }).where(inArray(jobs.id, [...seen.onBoard]));
  }
  await learnHomes(places);
  return { result: { ...result, updatedIds: [...new Set(result.updatedIds)] }, landed };
}
