import { and, asc, eq, inArray, isNull, lt, or, sql } from "drizzle-orm";
import { db, schema } from "db";
import { mapLimit } from "../lib/async";
import { getJson, httpFetch, HttpStatusError, readLimited, stripHtml } from "../lib/http";
import { logger } from "../lib/logger";
import { detectAts, fetchAts, type RawJob } from "./sources";

type Job = typeof schema.jobs.$inferSelect;
/** unknown = we couldn't tell, which never counts as closed */
export type JobState = "open" | "closed" | "unknown";

const HOUR = 3_600_000;

interface AtsRef {
  type: string;
  token: string;
  id: string;
}

/** Where on a company's own hiring system this job lives, if we know. */
export function atsRef(job: Pick<Job, "externalId" | "url" | "sources">): AtsRef | null {
  const m = job.externalId?.match(/^(gh|lever|ashby|workable):([^:]+):(.+)$/);
  if (m) return { type: m[1] === "gh" ? "greenhouse" : m[1], token: m[2], id: m[3] };
  for (const url of [job.url, ...job.sources.map((s) => s.url)]) {
    const board = detectAts(url);
    const id = board && (url.match(/\/jobs\/(\d+)/) ?? url.match(/[?&](?:gh_jid|token)=(\d+)/) ?? url.match(/\/([0-9a-f]{8}-[0-9a-f-]{27})/i) ?? url.match(/\/j\/([A-Z0-9]+)/i))?.[1];
    if (board && id) return { ...board, id };
  }
  return null;
}

/** One posting as the hiring system itself describes it, or null when it isn't there or we can't tell. */
export async function readPosting(url: string): Promise<RawJob | null> {
  const ref = atsRef({ externalId: null, url, sources: [] });
  if (!ref) return null;
  try {
    return (await fetchAts(ref.type, ref.token)).find((j) => atsRef({ ...j, sources: [] })?.id.toLowerCase() === ref.id.toLowerCase()) ?? null;
  } catch {
    return null;
  }
}

/** Boards we read in the last ten minutes, so checking fifty jobs at one company is one request. */
const boards = new Map<string, { at: number; ids: Promise<Set<string>> }>();
function boardIds(type: string, token: string): Promise<Set<string>> {
  const key = `${type}:${token}`;
  const hit = boards.get(key);
  if (hit && Date.now() - hit.at < HOUR / 6) return hit.ids;
  const ids = fetchAts(type, token).then((jobs) => new Set(jobs.map((j) => j.externalId.split(":").slice(2).join(":"))));
  ids.catch(() => boards.delete(key));
  boards.set(key, { at: Date.now(), ids });
  if (boards.size > 500) boards.delete(boards.keys().next().value!);
  return ids;
}

const CLOSED = /(?:no longer (?:accepting applications|available|open|active|exists?)|(?:position|job|role|vacancy|posting|opening) (?:has been|has|is|was) (?:already )?(?:filled|closed|removed|expired|taken down)|applications? (?:are|is|have) (?:now )?closed|(?:job|posting|position) (?:was )?not found)/i;
/** "Open until the position has been filled" isn't closed. */
const CONDITION = /\b(?:until|if|when|once|after|before|unless|in case)\b[^.!?\n]*$/i;

export function pageSaysClosed(text: string): boolean {
  for (const m of text.matchAll(new RegExp(CLOSED, "gi"))) {
    if (!CONDITION.test(text.slice(Math.max(0, m.index - 80), m.index))) return true;
  }
  return false;
}

/** Ask the source whether a job is still open. */
export async function checkJob(job: Pick<Job, "externalId" | "url" | "sources" | "title">): Promise<JobState> {
  const ref = atsRef(job);
  try {
    if (ref?.type === "greenhouse" || ref?.type === "lever") {
      const url = ref.type === "greenhouse" ? `https://boards-api.greenhouse.io/v1/boards/${ref.token}/jobs/${ref.id}` : `https://api.lever.co/v0/postings/${ref.token}/${ref.id}`;
      await getJson(url, { timeoutMs: 10_000 });
      return "open";
    }
    if (ref) return (await boardIds(ref.type, ref.token)).has(ref.id) ? "open" : "closed";
  } catch (e) {
    return e instanceof HttpStatusError && (e.status === 404 || e.status === 410) ? "closed" : "unknown";
  }
  try {
    const res = await httpFetch(job.url, { timeoutMs: 10_000 });
    if (res.status === 404 || res.status === 410) return "closed";
    if (!res.ok) return "unknown";
    const text = stripHtml((await readLimited(res.body as unknown as AsyncIterable<Uint8Array>, 5 * 1024 * 1024)).toString("utf8")).slice(0, 200_000);
    if (pageSaysClosed(text)) return "closed";
    return text.toLowerCase().includes(job.title.toLowerCase()) ? "open" : "unknown";
  } catch {
    return "unknown"; // the site is down or blocks us
  }
}

/** Check one job and remember the answer. */
export async function recheckJob(job: Job, now = new Date()): Promise<JobState> {
  const state = await checkJob(job);
  await db
    .update(schema.jobs)
    .set({ checkedAt: now, ...(state === "closed" ? { closedAt: job.closedAt ?? now } : state === "open" ? { closedAt: null, lastSeenAt: now, openAt: now } : {}) })
    .where(eq(schema.jobs.id, job.id));
  return state;
}

export const needsCheck = (job: Pick<Job, "closedAt" | "checkedAt">, now = new Date()) => !job.closedAt && (!job.checkedAt || now.getTime() - job.checkedAt.getTime() > 24 * HOUR);

/** Daily look at the jobs somebody cares about: saved, applied to, or with a good score. */
export async function recheckStaleJobs(now = new Date(), limit = 400): Promise<{ checked: number; closed: number }> {
  const wanted = db.select({ id: schema.applications.jobId }).from(schema.applications).where(inArray(schema.applications.stage, ["found", "emailed", "replied", "interview"]));
  const liked = db.select({ id: schema.jobMatches.jobId }).from(schema.jobMatches).where(or(inArray(schema.jobMatches.status, ["saved", "applied"]), sql`${schema.jobMatches.score} >= 60 and ${schema.jobMatches.status} = 'new'`));
  const jobs = await db
    .select()
    .from(schema.jobs)
    .where(and(isNull(schema.jobs.closedAt), or(isNull(schema.jobs.checkedAt), lt(schema.jobs.checkedAt, new Date(now.getTime() - 22 * HOUR))), or(inArray(schema.jobs.id, wanted), inArray(schema.jobs.id, liked))))
    .orderBy(sql`${schema.jobs.checkedAt} asc nulls first`, asc(schema.jobs.createdAt))
    .limit(limit);
  const states = await mapLimit(jobs, 8, (j) =>
    recheckJob(j, now).catch((e) => {
      logger.warn("job check failed", { job: j.id, error: String(e) });
      return "unknown" as const;
    }),
  );
  return { checked: jobs.length, closed: states.filter((s) => s === "closed").length };
}

/**
 * We just read a company's whole hiring page: whatever was there before and isn't any more is closed.
 * An empty answer proves nothing (boards break), so it closes nothing.
 */
export async function closeMissing(type: string, token: string, externalIds: string[], now = new Date()): Promise<number> {
  if (!externalIds.length) return 0;
  const prefix = `${type === "greenhouse" ? "gh" : type}:${token}:`;
  const open = await db.select({ id: schema.jobs.id, externalId: schema.jobs.externalId }).from(schema.jobs).where(and(isNull(schema.jobs.closedAt), sql`starts_with(${schema.jobs.externalId}, ${prefix})`));
  const seen = new Set(externalIds);
  const gone = open.filter((j) => !seen.has(j.externalId!)).map((j) => j.id);
  if (gone.length) await db.update(schema.jobs).set({ closedAt: now, checkedAt: now }).where(inArray(schema.jobs.id, gone));
  return gone.length;
}
