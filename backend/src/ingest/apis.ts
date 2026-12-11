/**
 * Job-board APIs. Free ones (Arbeitnow, Himalayas, Jobicy, The Muse) return recent jobs; keyed ones
 * (Adzuna, Jooble, Google Jobs via SerpAPI) are searched with what users are actually looking for:
 * the most common (role, city) pairs across profiles, so one search serves many users.
 */
import { detectEmploymentType, guessTimezone, type TargetRole } from "shared";
import { isNotNull, eq } from "drizzle-orm";
import { db, schema } from "db";
import { config } from "../config";
import { getJson, httpFetch, stripHtml } from "../lib/http";
import type { RawJob } from "./sources";

const isRemote = (s?: string | null) => /remote|anywhere|worldwide|distributed|work from home/i.test(s ?? "");
const date = (v: unknown) => {
  if (v == null || v === "") return null;
  const d = typeof v === "number" ? new Date(v < 1e12 ? v * 1000 : v) : new Date(String(v));
  return Number.isNaN(d.getTime()) ? null : d;
};
const num = (v: unknown) => (v == null || v === "" ? null : Number.isFinite(Number(v)) ? Number(v) : null);

// ---------------------------------------------------------------- what to search for

/** Words a job board understands for each target role. */
export const ROLE_QUERIES: Record<TargetRole, string> = {
  sde: "software engineer",
  frontend: "frontend developer",
  backend: "backend developer",
  fullstack: "full stack developer",
  ai_engineer: "AI engineer",
  ml_engineer: "machine learning engineer",
  data_engineer: "data engineer",
  devops: "devops engineer",
  mobile: "mobile developer",
  designer: "product designer",
  product: "product manager",
};

export interface SearchQuery {
  what: string;
  where: string | null; // null = remote / anywhere
  internship: boolean;
  users: number;
}

/** The `limit` most common searches across onboarded users (role × city, plus remote). */
export async function popularSearches(limit = 12): Promise<SearchQuery[]> {
  const rows = await db
    .select({ roles: schema.profiles.targetRoles, prefs: schema.profiles.preferences })
    .from(schema.profiles)
    .innerJoin(schema.users, eq(schema.users.id, schema.profiles.userId))
    .where(isNotNull(schema.users.onboardedAt));
  const counts = new Map<string, SearchQuery>();
  for (const r of rows) {
    const roles = (r.roles.length ? r.roles : ["sde"]) as TargetRole[];
    const internship = r.prefs.employmentTypes?.length === 1 && r.prefs.employmentTypes[0] === "internship";
    const places: (string | null)[] = [...(r.prefs.cities ?? []).slice(0, 3)];
    if (!places.length || r.prefs.workModes?.includes("remote")) places.push(null);
    for (const role of roles.slice(0, 3)) {
      for (const where of places) {
        const what = `${ROLE_QUERIES[role] ?? role}${internship ? " intern" : ""}`;
        const key = `${what}|${where?.toLowerCase() ?? ""}`;
        const q = counts.get(key) ?? { what, where, internship, users: 0 };
        q.users++;
        counts.set(key, q);
      }
    }
  }
  return [...counts.values()].sort((a, b) => b.users - a.users).slice(0, limit);
}

// ---------------------------------------------------------------- free APIs (no key)

export interface ArbeitnowJob { slug: string; company_name: string; title: string; description?: string; remote?: boolean; url: string; tags?: string[]; job_types?: string[]; location?: string; created_at?: number }
export function parseArbeitnow(data: { data?: ArbeitnowJob[] }): RawJob[] {
  return (data.data ?? []).map((j) => ({
    source: "arbeitnow",
    externalId: `an:${j.slug}`,
    url: j.url,
    title: j.title,
    company: j.company_name,
    location: j.location ?? null,
    remote: Boolean(j.remote) || isRemote(j.location),
    description: stripHtml(j.description ?? ""),
    tags: j.tags ?? [],
    postedAt: date(j.created_at),
    employmentType: detectEmploymentType(`${(j.job_types ?? []).join(" ")} ${j.title}`),
  }));
}
export const fetchArbeitnow = async () => parseArbeitnow(await getJson("https://www.arbeitnow.com/api/job-board-api"));

export interface HimalayasJob {
  title: string; excerpt?: string; companyName: string; companySlug?: string; employmentType?: string; minSalary?: number | null; maxSalary?: number | null;
  currency?: string | null; salaryCurrency?: string | null; seniority?: string[]; locationRestrictions?: string[]; categories?: string[]; description?: string;
  pubDate?: number | string; applicationLink?: string; guid?: string;
}
export function parseHimalayas(data: { jobs?: HimalayasJob[] }): RawJob[] {
  return (data.jobs ?? []).map((j) => {
    const restrictions = j.locationRestrictions ?? [];
    return {
      source: "himalayas",
      externalId: `hm:${j.guid ?? j.applicationLink ?? `${j.companySlug}:${j.title}`}`,
      url: j.applicationLink ?? j.guid ?? `https://himalayas.app/companies/${j.companySlug ?? ""}/jobs`,
      title: j.title,
      company: j.companyName,
      location: restrictions.length ? `Remote (${restrictions.join(", ")})` : "Remote",
      remote: true,
      description: stripHtml(j.description ?? j.excerpt ?? ""),
      salaryMin: num(j.minSalary),
      salaryMax: num(j.maxSalary),
      currency: j.currency ?? j.salaryCurrency ?? null,
      tags: [...(j.categories ?? []), ...(j.seniority ?? [])],
      postedAt: date(j.pubDate),
      employmentType: detectEmploymentType(`${j.employmentType ?? ""} ${j.title}`),
    };
  });
}
export const fetchHimalayas = async () => parseHimalayas(await getJson("https://himalayas.app/jobs/api?limit=100"));

export interface JobicyJob {
  id: number; url: string; jobTitle: string; companyName: string; jobIndustry?: string[] | string; jobType?: string[] | string; jobGeo?: string; jobLevel?: string;
  jobExcerpt?: string; jobDescription?: string; pubDate?: string; annualSalaryMin?: number | string; annualSalaryMax?: number | string; salaryCurrency?: string;
}
export function parseJobicy(data: { jobs?: JobicyJob[] }): RawJob[] {
  return (data.jobs ?? []).map((j) => ({
    source: "jobicy",
    externalId: `jc:${j.id}`,
    url: j.url,
    title: stripHtml(j.jobTitle),
    company: j.companyName,
    location: j.jobGeo ? `Remote (${j.jobGeo})` : "Remote",
    remote: true,
    description: stripHtml(j.jobDescription ?? j.jobExcerpt ?? ""),
    salaryMin: num(j.annualSalaryMin),
    salaryMax: num(j.annualSalaryMax),
    currency: j.salaryCurrency ?? null,
    tags: [j.jobIndustry ?? []].flat().map((t) => stripHtml(t)),
    postedAt: date(j.pubDate),
    employmentType: detectEmploymentType(`${[j.jobType ?? []].flat().join(" ")} ${j.jobTitle}`),
  }));
}
export const fetchJobicy = async () => parseJobicy(await getJson("https://jobicy.com/api/v2/remote-jobs?count=100"));

export interface MuseJob { id: number; name: string; contents?: string; publication_date?: string; locations?: { name: string }[]; levels?: { name: string }[]; categories?: { name: string }[]; company?: { name?: string; short_name?: string }; refs?: { landing_page?: string }; type?: string }
export function parseMuse(data: { results?: MuseJob[] }): RawJob[] {
  return (data.results ?? []).map((j) => {
    const location = (j.locations ?? []).map((l) => l.name).join(" / ") || null;
    return {
      source: "themuse",
      externalId: `muse:${j.id}`,
      url: j.refs?.landing_page ?? `https://www.themuse.com/jobs/${j.company?.short_name ?? ""}/${j.id}`,
      title: j.name,
      company: j.company?.name ?? "Unknown",
      location,
      remote: isRemote(location),
      description: stripHtml(j.contents ?? ""),
      tags: [...(j.categories ?? []).map((c) => c.name), ...(j.levels ?? []).map((l) => l.name)],
      postedAt: date(j.publication_date),
      employmentType: detectEmploymentType(`${j.type ?? ""} ${(j.levels ?? []).map((l) => l.name).join(" ")} ${j.name}`),
    };
  });
}
const MUSE_CATEGORIES = ["Software Engineering", "Data and Analytics", "Data Science", "Design and UX", "Product Management", "IT"];
export async function fetchMuse(): Promise<RawJob[]> {
  const qs = MUSE_CATEGORIES.map((c) => `category=${encodeURIComponent(c)}`).join("&");
  const pages = await Promise.all([0, 1, 2].map((p) => getJson<{ results?: MuseJob[] }>(`https://www.themuse.com/api/public/jobs?page=${p}&${qs}`).catch(() => ({ results: [] }))));
  return pages.flatMap(parseMuse);
}

// ---------------------------------------------------------------- Adzuna (app id + key)

export interface AdzunaJob {
  id: string | number; title: string; description?: string; redirect_url: string; created?: string; company?: { display_name?: string };
  location?: { display_name?: string; area?: string[] }; salary_min?: number; salary_max?: number; contract_time?: string; contract_type?: string; category?: { label?: string };
}
const ADZUNA_CURRENCY: Record<string, string> = { in: "INR", us: "USD", gb: "GBP", de: "EUR", fr: "EUR", nl: "EUR", es: "EUR", it: "EUR", at: "EUR", be: "EUR", ca: "CAD", au: "AUD", nz: "NZD", sg: "SGD", za: "ZAR", br: "BRL", mx: "MXN", pl: "PLN", ch: "CHF" };
export function parseAdzuna(country: string, data: { results?: AdzunaJob[] }): RawJob[] {
  return (data.results ?? []).map((j) => {
    const location = j.location?.display_name ?? null;
    const title = stripHtml(j.title);
    return {
      source: "adzuna",
      externalId: `az:${country}:${j.id}`,
      url: j.redirect_url,
      title,
      company: j.company?.display_name ?? "Unknown",
      location,
      remote: isRemote(`${location ?? ""} ${title}`),
      description: stripHtml(j.description ?? ""),
      salaryMin: num(j.salary_min),
      salaryMax: num(j.salary_max),
      currency: j.salary_min || j.salary_max ? ADZUNA_CURRENCY[country] ?? null : null,
      tags: [j.category?.label].filter((t): t is string => Boolean(t)),
      postedAt: date(j.created),
      employmentType: detectEmploymentType(`${j.contract_time ?? ""} ${j.contract_type ?? ""} ${title}`.replace(/_/g, " ")),
    };
  });
}

/** Rough country for a city, via its time zone, limited to countries Adzuna serves. */
const TZ_COUNTRY: [RegExp, string][] = [
  [/^Asia\/(Kolkata|Calcutta)/, "in"], [/^Europe\/London/, "gb"], [/^America\/(New_York|Chicago|Denver|Los_Angeles|Phoenix|Detroit)/, "us"],
  [/^America\/(Toronto|Vancouver)/, "ca"], [/^Europe\/Berlin/, "de"], [/^Europe\/Paris/, "fr"], [/^Europe\/Amsterdam/, "nl"], [/^Europe\/Madrid/, "es"],
  [/^Europe\/Rome/, "it"], [/^Australia\//, "au"], [/^Asia\/Singapore/, "sg"], [/^Europe\/Warsaw/, "pl"], [/^Europe\/Zurich/, "ch"],
];
export function adzunaCountryFor(where: string | null, allowed: string[]): string | null {
  if (!where) return allowed[0] ?? null;
  const tz = guessTimezone(where, "");
  const hit = TZ_COUNTRY.find(([re]) => re.test(tz))?.[1];
  return hit && allowed.includes(hit) ? hit : null;
}

export async function fetchAdzuna(queries: SearchQuery[]): Promise<RawJob[]> {
  if (!config.ADZUNA_APP_ID || !config.ADZUNA_APP_KEY) return [];
  const allowed = config.ADZUNA_COUNTRIES.split(",").map((c) => c.trim().toLowerCase()).filter(Boolean);
  const out: RawJob[] = [];
  for (const q of queries) {
    const country = adzunaCountryFor(q.where, allowed);
    if (!country) continue;
    const p = new URLSearchParams({ app_id: config.ADZUNA_APP_ID, app_key: config.ADZUNA_APP_KEY, results_per_page: "50", what: q.what, max_days_old: "14", "content-type": "application/json" });
    if (q.where) p.set("where", q.where);
    else p.set("what_or", "remote");
    out.push(...parseAdzuna(country, await getJson(`https://api.adzuna.com/v1/api/jobs/${country}/search/1?${p}`)));
  }
  return out;
}

// ---------------------------------------------------------------- Jooble (API key)

export interface JoobleJob { id?: string | number; title: string; location?: string; snippet?: string; salary?: string; source?: string; type?: string; link: string; company?: string; updated?: string }
export function parseJooble(data: { jobs?: JoobleJob[] }): RawJob[] {
  return (data.jobs ?? []).map((j) => ({
    source: "jooble",
    externalId: `jb:${j.id ?? j.link}`,
    url: j.link,
    title: stripHtml(j.title),
    company: j.company || "Unknown",
    location: j.location || null,
    remote: isRemote(`${j.location ?? ""} ${j.title}`),
    description: stripHtml(j.snippet ?? ""),
    postedAt: date(j.updated),
    employmentType: detectEmploymentType(`${j.type ?? ""} ${j.title}`),
  }));
}

export async function fetchJooble(queries: SearchQuery[]): Promise<RawJob[]> {
  if (!config.JOOBLE_API_KEY) return [];
  const out: RawJob[] = [];
  for (const q of queries) {
    const res = await httpFetch(`https://jooble.org/api/${config.JOOBLE_API_KEY}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ keywords: q.what, location: q.where ?? "remote", page: "1" }),
    });
    if (!res.ok) throw new Error(`jooble → ${res.status}`);
    out.push(...parseJooble((await res.json()) as { jobs?: JoobleJob[] }));
  }
  return out;
}

// ---------------------------------------------------------------- Google Jobs via SerpAPI (API key)

export interface SerpJob {
  title: string; company_name: string; location?: string; via?: string; description?: string; job_id?: string; share_link?: string;
  apply_options?: { title?: string; link: string }[]; related_links?: { link: string }[];
  detected_extensions?: { posted_at?: string; schedule_type?: string; work_from_home?: boolean; salary?: string };
}
export function parseSerpGoogleJobs(data: { jobs_results?: SerpJob[] }): RawJob[] {
  return (data.jobs_results ?? []).map((j) => {
    const ext = j.detected_extensions ?? {};
    // Prefer the company's own page over job-board reposts when Google lists one.
    const apply = j.apply_options ?? [];
    const direct = apply.find((a) => !/linkedin|indeed|glassdoor|ziprecruiter|naukri|monster|foundit|simplyhired/i.test(a.link)) ?? apply[0];
    return {
      source: "google_jobs",
      externalId: `gj:${j.job_id ?? `${j.company_name}:${j.title}:${j.location ?? ""}`}`,
      url: direct?.link ?? j.share_link ?? j.related_links?.[0]?.link ?? "https://www.google.com/search?q=jobs",
      title: j.title,
      company: j.company_name,
      location: j.location ?? null,
      remote: Boolean(ext.work_from_home) || isRemote(j.location),
      description: (j.description ?? "").slice(0, 20000),
      employmentType: detectEmploymentType(`${ext.schedule_type ?? ""} ${j.title}`),
    };
  });
}

export async function fetchGoogleJobs(queries: SearchQuery[]): Promise<RawJob[]> {
  if (!config.SERPAPI_KEY) return [];
  const out: RawJob[] = [];
  for (const q of queries) {
    const p = new URLSearchParams({ engine: "google_jobs", q: q.where ? q.what : `${q.what} remote`, api_key: config.SERPAPI_KEY, hl: "en" });
    if (q.where) p.set("location", q.where);
    out.push(...parseSerpGoogleJobs(await getJson(`https://serpapi.com/search.json?${p}`)));
  }
  return out;
}
