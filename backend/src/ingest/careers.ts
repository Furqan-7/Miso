/**
 * Careers-page discovery: for companies we already know about (YC list, HN posts, funding news,
 * extension captures…) but whose job board we don't, read their website's home page and careers
 * page, find the applicant tracking system they use, and save it. From then on the regular ATS
 * fetch reads their jobs from its public API. Polite: robots.txt is respected, one request at a
 * time, a few pages per company, and each company is looked at again only once a month.
 */
import { and, asc, isNotNull, isNull, lt, or, sql } from "drizzle-orm";
import { eq } from "drizzle-orm";
import { db, schema } from "db";
import { logger } from "../lib/logger";
import { domainFromUrl, httpFetch, sleep } from "../lib/http";
import { detectAts, type AtsType } from "./sources";

const RECHECK_MS = 30 * 86400000;
const BOT = "jobpilotbot";

/** Sites that are never a company's own website. */
const NOT_COMPANY_SITES = /(^|\.)(linkedin\.com|x\.com|twitter\.com|facebook\.com|instagram\.com|github\.com|medium\.com|notion\.site|google\.com|youtube\.com|ycombinator\.com|workatastartup\.com|wellfound\.com|angel\.co|crunchbase\.com|greenhouse\.io|lever\.co|ashbyhq\.com|workable\.com|smartrecruiters\.com|recruitee\.com|bamboohr\.com|personio\.(de|com)|teamtailor\.com|myworkdayjobs\.com)$/;

// ---------------------------------------------------------------- robots.txt

/** Disallowed path prefixes that apply to us (our own group, else `*`). Empty-string Disallow = allow all. */
export function parseRobots(txt: string, agent = BOT): string[] {
  const groups: { agents: string[]; disallow: string[] }[] = [];
  let current: { agents: string[]; disallow: string[] } | null = null;
  let lastWasAgent = false;
  for (const raw of txt.split(/\r?\n/)) {
    const line = raw.replace(/#.*/, "").trim();
    const m = line.match(/^([A-Za-z-]+)\s*:\s*(.*)$/);
    if (!m) continue;
    const [, field, value] = m;
    const f = field.toLowerCase();
    if (f === "user-agent") {
      if (!current || !lastWasAgent) {
        current = { agents: [], disallow: [] };
        groups.push(current);
      }
      current.agents.push(value.toLowerCase());
      lastWasAgent = true;
      continue;
    }
    lastWasAgent = false;
    if (f === "disallow" && current && value) current.disallow.push(value);
  }
  const mine = groups.find((g) => g.agents.some((a) => a !== "*" && agent.includes(a)));
  return (mine ?? groups.find((g) => g.agents.includes("*")))?.disallow ?? [];
}

export function robotsAllows(disallow: string[], path: string): boolean {
  return !disallow.some((rule) => {
    const prefix = rule.replace(/\*.*$/, "").replace(/\$$/, "");
    return prefix !== "" && path.startsWith(prefix);
  });
}

async function robotsFor(origin: string): Promise<string[]> {
  try {
    const res = await httpFetch(`${origin}/robots.txt`, { timeoutMs: 8000 });
    if (res.status >= 400 && res.status < 500) return []; // no robots.txt: everything allowed
    if (!res.ok) return ["/"]; // server error: stay away this time
    return parseRobots(await res.text());
  } catch {
    return ["/"];
  }
}

// ---------------------------------------------------------------- page analysis

const CAREERS_WORDS = /\b(careers?|jobs?|join(-|\s)?us|work(-|\s)?(with|at)(-|\s)?us|hiring|open(-|\s)?(roles|positions)|we'?re(-|\s)?hiring|vacanc(y|ies)|karriere|stellen)\b/i;

/** Every URL in href/src/data-* attributes and inline script strings. */
export function extractUrls(html: string, base: string): string[] {
  const out = new Set<string>();
  for (const m of html.matchAll(/(?:href|src|data-src|data-url)\s*=\s*["']([^"'#]+)["']/gi)) {
    try {
      out.add(new URL(m[1].replace(/&amp;/g, "&"), base).toString());
    } catch {
      /* ignore */
    }
  }
  for (const m of html.matchAll(/https?:\/\/[a-z0-9.-]+\.(?:greenhouse\.io|lever\.co|ashbyhq\.com|workable\.com|smartrecruiters\.com|recruitee\.com|bamboohr\.com|personio\.(?:de|com)|teamtailor\.com|myworkdayjobs\.com)[^\s"'<>\\)]*/gi)) out.add(m[0]);
  return [...out];
}

/** Links on this page that look like the careers page, on the same site, best first. */
export function careersLinks(html: string, pageUrl: string): string[] {
  const host = new URL(pageUrl).hostname.replace(/^www\./, "");
  const scored: { url: string; score: number }[] = [];
  for (const m of html.matchAll(/<a\b[^>]*href\s*=\s*["']([^"'#]+)["'][^>]*>([\s\S]*?)<\/a>/gi)) {
    let u: URL;
    try {
      u = new URL(m[1].replace(/&amp;/g, "&"), pageUrl);
    } catch {
      continue;
    }
    const h = u.hostname.replace(/^www\./, "");
    if (!(h === host || h.endsWith(`.${host}`))) continue;
    const text = m[2].replace(/<[^>]+>/g, " ");
    const inPath = CAREERS_WORDS.test(u.pathname) || /^(careers?|jobs)\./.test(h);
    const inText = CAREERS_WORDS.test(text);
    if (!inPath && !inText) continue;
    scored.push({ url: u.toString(), score: (inPath ? 2 : 0) + (inText ? 1 : 0) - u.pathname.split("/").length * 0.1 });
  }
  return [...new Map(scored.sort((a, b) => b.score - a.score).map((s) => [s.url, s])).keys()].slice(0, 3);
}

export function boardInPage(html: string, pageUrl: string): { type: AtsType; token: string } | null {
  for (const u of extractUrls(html, pageUrl)) {
    const ats = detectAts(u);
    if (ats) return ats;
  }
  return null;
}

// ---------------------------------------------------------------- per company

export interface CareersResult {
  ats: { type: AtsType; token: string } | null;
  careersUrl: string | null;
  pages: number;
}

export async function findCareersBoard(domain: string): Promise<CareersResult> {
  const origin = `https://${domain}`;
  const disallow = await robotsFor(origin);
  const seen = new Set<string>();
  let pages = 0;
  const read = async (url: string): Promise<{ html: string; url: string } | null> => {
    if (seen.has(url) || pages >= 4) return null;
    seen.add(url);
    const u = new URL(url);
    // careers.<domain> / jobs.<domain> have their own robots.txt; check ours for the main site only.
    if (u.hostname.replace(/^www\./, "") === domain && !robotsAllows(disallow, u.pathname)) return null;
    pages++;
    try {
      const res = await httpFetch(url, { timeoutMs: 10000, headers: { accept: "text/html" } });
      if (!res.ok || !(res.headers.get("content-type") ?? "").includes("html")) return null;
      // The final URL may be an ATS board itself (careers.example.com → jobs.lever.co/example)
      return { html: (await res.text()).slice(0, 1_500_000), url: res.url || url };
    } catch {
      return null;
    }
  };

  const home = await read(`${origin}/`);
  if (!home) return { ats: null, careersUrl: null, pages };
  const direct = detectAts(home.url) ?? boardInPage(home.html, home.url);
  if (direct) return { ats: direct, careersUrl: home.url, pages };

  const candidates = careersLinks(home.html, home.url);
  if (!candidates.length) candidates.push(`${origin}/careers`, `${origin}/jobs`);
  for (const c of candidates) {
    await sleep(500);
    const page = await read(c);
    if (!page) continue;
    const ats = detectAts(page.url) ?? boardInPage(page.html, page.url);
    if (ats) return { ats, careersUrl: page.url, pages };
    // One more hop: a careers page that only links on to "See open roles"
    const next = careersLinks(page.html, page.url).find((u) => !seen.has(u));
    if (next) {
      const deeper = await read(next);
      const found = deeper && (detectAts(deeper.url) ?? boardInPage(deeper.html, deeper.url));
      if (found) return { ats: found, careersUrl: deeper!.url, pages };
    }
    return { ats: null, careersUrl: page.url, pages };
  }
  return { ats: null, careersUrl: null, pages };
}

/** One batch: companies with a website but no known board, least recently checked first. */
export async function discoverCareerBoards(batch: number) {
  const cutoff = new Date(Date.now() - RECHECK_MS);
  const companies = await db
    .select({ id: schema.companies.id, name: schema.companies.name, domain: schema.companies.domain, website: schema.companies.website })
    .from(schema.companies)
    .where(and(isNull(schema.companies.atsToken), isNotNull(schema.companies.domain), or(isNull(schema.companies.careersCheckedAt), lt(schema.companies.careersCheckedAt, cutoff))))
    .orderBy(sql`${schema.companies.careersCheckedAt} asc nulls first`, asc(schema.companies.createdAt))
    .limit(batch);
  let found = 0;
  let checked = 0;
  for (const c of companies) {
    const domain = domainFromUrl(c.website) ?? c.domain!;
    if (NOT_COMPANY_SITES.test(domain)) {
      await db.update(schema.companies).set({ careersCheckedAt: new Date() }).where(eq(schema.companies.id, c.id));
      continue;
    }
    checked++;
    try {
      const r = await findCareersBoard(domain);
      await db
        .update(schema.companies)
        .set({ careersCheckedAt: new Date(), careersUrl: r.careersUrl, ...(r.ats ? { atsType: r.ats.type, atsToken: r.ats.token } : {}) })
        .where(eq(schema.companies.id, c.id));
      if (r.ats) found++;
    } catch (e) {
      logger.warn("careers discovery failed", { domain, error: String(e) });
      await db.update(schema.companies).set({ careersCheckedAt: new Date() }).where(eq(schema.companies.id, c.id));
    }
  }
  return { checked, found };
}
