import { contactPriority } from "shared";
import { and, desc, eq, inArray, or, sql } from "drizzle-orm";
import type { SessionUser } from "../lib/auth";
import { db, schema } from "db";
import { notFound } from "../lib/errors";
import { likeText } from "../lib/sql";
import { readResume } from "../lib/storage";
import { atsRef } from "../ingest/jobCheck";
import { logEvent, upsertApplication } from "./applications";
import { contactsFor, isVerified, type Contact } from "./contacts";
import { introsFor } from "./intros";
import { ghostCheck } from "./jobCard";
import { jobFor, openTo, type Job } from "./jobs";
import { tailoredFor, tailoredPdf } from "./tailor";
import { generateCoverLetter, loadEmailContext } from "./writer";

type Profile = typeof schema.profiles.$inferSelect;

/** What an application form asks for, from the profile. Only what we know: a blank is better than a guess. */
export function formFields(user: Pick<SessionUser, "name" | "email" | "phone">, p: Pick<Profile, "links" | "experience" | "education" | "college" | "yearsExperience" | "headline">) {
  const [firstName, ...rest] = user.name.trim().split(/\s+/);
  // No dates at all says nothing about today
  const now = p.experience.find((e) => (e.end ? /present|current|now|today/i.test(e.end) : Boolean(e.start)));
  const study = p.education[0];
  return {
    fullName: user.name.trim(),
    firstName,
    lastName: rest.join(" "),
    email: user.email,
    phone: user.phone ?? "",
    linkedin: p.links.linkedin ?? "",
    github: p.links.github ?? "",
    portfolio: p.links.portfolio ?? "",
    currentCompany: now?.company ?? "",
    currentTitle: now?.title ?? "",
    school: study?.institution ?? p.college ?? "",
    degree: [study?.degree, study?.field].filter(Boolean).join(" in "),
    yearsExperience: String(Math.floor(p.yearsExperience)),
  };
}

/** Who to write to about this job: closest to hiring first, and a confirmed address before a guess. */
export function bestContact(contacts: Contact[], size: "startup" | "scaleup" | "mnc" | null | undefined): Contact | null {
  const usable = contacts.filter((c) => c.email && c.emailStatus !== "invalid" && !c.leftAt);
  return usable.sort((a, b) => Number(isVerified(b)) - Number(isVerified(a)) || contactPriority(a.role, size) - contactPriority(b.role, size) || b.emailConfidence - a.emailConfidence)[0] ?? null;
}

async function loadJob(userId: string, jobId: string) {
  const job = await jobFor(userId, jobId);
  const [company] = job.companyId ? await db.select().from(schema.companies).where(eq(schema.companies.id, job.companyId)) : [];
  return { job, company: company ?? null };
}

/** Everything for applying and writing to the hiring manager on the same day, in one place. */
export async function applyKit(user: SessionUser, jobId: string) {
  const { job, company } = await loadJob(user.id, jobId);
  const [profile] = await db.select().from(schema.profiles).where(eq(schema.profiles.userId, user.id));
  if (!profile) throw notFound("Profile not found");
  const { applications: a, outreachDrafts: d, messages: m } = schema;
  const [application] = await db.select().from(a).where(and(eq(a.userId, user.id), eq(a.jobId, job.id)));
  const [letter] = application ? await db.select().from(d).where(and(eq(d.applicationId, application.id), eq(d.kind, "cover_letter"))).orderBy(desc(d.createdAt)).limit(1) : [];
  const [message] = application
    ? await db.select({ id: m.id, status: m.status, toEmail: m.toEmail, subject: m.subject, sentAt: m.sentAt, scheduledAt: m.scheduledAt }).from(m).where(and(eq(m.applicationId, application.id), eq(m.kind, "cold"), eq(m.step, 0), inArray(m.status, ["draft", "pending_approval", "held", "scheduled", "sending", "sent"]))).orderBy(desc(m.createdAt)).limit(1)
    : [];
  const tailored = await tailoredFor(user, job.id);
  const contact = company ? bestContact(await contactsFor(user.id, company.id), company.size) : null;
  return {
    job: { id: job.id, title: job.title, company: job.companyName, companyId: job.companyId, url: job.url, closedAt: job.closedAt },
    ghost: ghostCheck(job, company),
    onCompanyBoard: atsRef(job) !== null,
    application: application ? { id: application.id, stage: application.stage, appliedAt: application.appliedAt } : null,
    tailored: tailored ? { source: tailored.source, stale: tailored.stale, changes: tailored.content.changes.length, updatedAt: tailored.updatedAt } : null,
    resumeFile: profile.resumeFileName,
    coverLetter: letter ? { id: letter.id, text: letter.content } : null,
    contact,
    message: message ?? null,
    connections: company ? (await introsFor(user, company)).connections.slice(0, 5) : [],
    fields: formFields(user, profile),
  };
}

export async function writeCoverLetter(user: SessionUser, jobId: string) {
  const { job, company } = await loadJob(user.id, jobId);
  if (!company) throw notFound("We don't know which company this job is at");
  const ctx = await loadEmailContext(user.id, { companyId: company.id }, { jobId: job.id, tone: "formal" });
  const content = await generateCoverLetter(user, ctx);
  const app = await upsertApplication({ userId: user.id, companyId: company.id, jobId: job.id, roleTitle: job.title });
  const [draft] = await db.insert(schema.outreachDrafts).values({ userId: user.id, applicationId: app.id, kind: "cover_letter", content }).returning();
  await logEvent(app.id, "cover_letter_generated", { draftId: draft.id });
  return { id: draft.id, text: draft.content };
}

/**
 * The user says they pressed submit. From now on an email about this job may mention the application,
 * which it never does on a guess.
 */
export async function markApplied(user: { id: string }, jobId: string, applied = true) {
  const { job, company } = await loadJob(user.id, jobId);
  if (!company) throw notFound("We don't know which company this job is at");
  const app = await upsertApplication({ userId: user.id, companyId: company.id, jobId: job.id, roleTitle: job.title, source: "manual", appliedVia: job.url, ...(applied ? { appliedAt: new Date() } : {}) });
  if (applied && app.appliedAt && Date.now() - app.appliedAt.getTime() < 5000) await logEvent(app.id, "manual_apply", { url: job.url });
  if (!applied) await db.update(schema.applications).set({ appliedAt: null, updatedAt: new Date() }).where(eq(schema.applications.id, app.id));
  await db
    .insert(schema.jobMatches)
    .values({ userId: user.id, jobId: job.id, score: 0, status: applied ? "applied" : "saved" })
    .onConflictDoUpdate({ target: [schema.jobMatches.userId, schema.jobMatches.jobId], set: { status: applied ? "applied" : "saved" } });
  return { ...app, appliedAt: applied ? app.appliedAt : null };
}

/** The right file for this job: the tailored resume when there's a current one, otherwise the user's own. */
export async function resumeFileFor(user: SessionUser, jobId?: string | null): Promise<{ file: Buffer; name: string; tailored: boolean } | null> {
  const plain = user.name.normalize("NFKD").replace(/[\u0300-\u036f]/g, "").replace(/[^A-Za-z0-9 ]+/g, "").trim().replace(/\s+/g, "_");
  const name = plain ? `${plain}_Resume.pdf` : "Resume.pdf";
  const tailored = jobId ? await tailoredFor(user, jobId) : null;
  if (jobId && tailored && !tailored.stale) return { file: await tailoredPdf(user, jobId), name, tailored: true };
  const file = await readResume(user.id);
  return file ? { file, name, tailored: false } : null;
}

/** Parts of an address that only say where the visitor came from. */
const TRACKING = /^(?:utm_\w+|utm|gh_src|lever-\w+|src|source|ref|referr?er|fbclid|gclid|trk|refid|trackingid|embed)$/i;
/** Parts that pick one posting on a page that shows them all. */
const PICKS = /(?:^|&)[^=&]*(?:id|job|posting|position|opening|vacancy|slug|req)[^=&]*=/i;

interface PageKey {
  path: string;
  query: string;
  like: string;
  /** On a hiring system: which one, whose board if the address says so, and the posting's number there */
  board?: { system: string; token?: string; id: string };
}

/** What stays the same when the same posting is opened from another link, or on its form's own page. */
function pageKey(url: string): PageKey {
  const u = new URL(url);
  const number = (system: string, id: string, token?: string): PageKey => ({ path: `${system}:${id.toLowerCase()}`, query: "", like: `%${id}%`, board: { system, id, token: token?.toLowerCase() } });
  const ref = atsRef({ externalId: null, url, sources: [] });
  if (ref) return number(ref.type, ref.id, ref.token);
  // On the company's own site, in a frame or as a short link, the address names the posting but not whose it is
  const asked = (name: string) => u.searchParams.get(name) ?? "";
  const greenhouse = (asked("gh_jid") || (/(?:^|\.)greenhouse\.io$/.test(u.hostname) ? asked("token") : "")).match(/^\d+$/);
  if (greenhouse) return number("greenhouse", greenhouse[0]);
  const ashby = asked("ashby_jid").match(/^[0-9a-f]{8}-[0-9a-f-]{27}$/i);
  if (ashby) return number("ashby", ashby[0]);
  const workable = u.hostname === "apply.workable.com" && u.pathname.match(/^\/j\/([A-Z0-9]+)/i);
  if (workable) return number("workable", workable[1]);
  const seen = /(?:^|\.)linkedin\.com$/.test(u.hostname) ? (u.searchParams.get("currentJobId") ?? u.pathname.match(/\/jobs\/view\/(?:[^/]*-)?(\d+)/)?.[1]) : null;
  if (seen && /^\d+$/.test(seen)) return number("linkedin", seen);
  const path = `${u.origin}${u.pathname.replace(/\/(?:apply|application)\/?$/, "")}`.replace(/\/$/, "");
  const query = [...u.searchParams].filter(([k]) => !TRACKING.test(k)).map(([k, v]) => `${k}=${v}`).sort().join("&");
  return { path, query, like: likeText(path) };
}

/** Which posting this address names, so that everybody who has it means the same job. Null when it doesn't say. */
export function postingAt(url: string): string | null {
  const { board, path } = pageKey(url);
  return board ? path : null;
}

/** Which jobs are these pages? By their number on the hiring system, else by the address we or this user found them at. */
export async function jobsAt(userId: string, urls: string[]): Promise<Map<string, Job>> {
  if (!urls.length) return new Map();
  const { jobs, jobMatches: m } = schema;
  const pages = urls.map((url) => ({ url, page: pageKey(url) }));
  const numbers = pages.flatMap(({ page: { board } }) => (board ? [`${board.system === "greenhouse" ? "gh" : board.system}:%:${board.id}`] : []));
  const links = sql.param(pages.map(({ page }) => page.like));
  const rows = await db
    .select({ job: jobs, ownUrls: m.ownUrls })
    .from(jobs)
    .leftJoin(m, and(eq(m.jobId, jobs.id), eq(m.userId, userId)))
    .where(
      and(
        openTo(userId),
        or(
          numbers.length ? sql`${jobs.externalId} like any(${sql.param(numbers)}::text[])` : undefined,
          sql`exists (select 1 from jsonb_array_elements(${jobs.sources}) s where s->>'url' like any(${links}::text[]))`,
          sql`exists (select 1 from unnest(${m.ownUrls}) u where u like any(${links}::text[]))`,
        ),
      ),
    )
    .orderBy(desc(jobs.createdAt))
    .limit(500);
  const known = rows.map(({ job, ownUrls }) => {
    const ref = atsRef({ ...job, sources: [] });
    const own = ref ? [{ path: `${ref.type}:${ref.id.toLowerCase()}`, query: "", board: { system: ref.type, id: ref.id, token: ref.token.toLowerCase() } }] : [];
    return { job, keys: [...own, ...[job.url, ...job.sources.map((s) => s.url), ...(ownUrls ?? [])].filter((x) => URL.canParse(x)).map(pageKey)] };
  });
  const found = pages.flatMap(({ url, page }): [string, Job][] => {
    const samePlace = (k: Pick<PageKey, "path" | "board">) => k.path === page.path && (!k.board?.token || !page.board?.token || k.board.token === page.board.token);
    const here = known.map(({ job, keys }) => ({ job, keys: keys.filter(samePlace) })).filter((x) => x.keys.length > 0);
    // Some sites show every posting at one address and tell them apart after the question mark
    const same = here.find((x) => x.keys.some((k) => k.query === page.query)) ?? (PICKS.test(page.query) ? undefined : here.find((x) => x.keys.some((k) => !k.query)));
    return same ? [[url, same.job]] : [];
  });
  return new Map(found);
}

export const jobAt = async (userId: string, url: string) => (await jobsAt(userId, [url])).get(url) ?? null;
