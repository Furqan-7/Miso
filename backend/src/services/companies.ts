import { homeOf, knownTimezone, normalizeCompany, singleLine, type CompanySize } from "shared";
import { and, eq, ilike, inArray, isNull, or, sql } from "drizzle-orm";
import { getDomain } from "tldts";
import { db, schema } from "db";
import { chunks } from "../lib/async";

export type Company = typeof schema.companies.$inferSelect;

export function sizeFromTeam(teamSize?: number | null): CompanySize | null {
  if (teamSize == null) return null;
  if (teamSize <= 200) return "startup";
  if (teamSize <= 2000) return "scaleup";
  return "mnc";
}

/** Sites that host pages for many companies. Their domain says nothing about who is hiring. */
const SHARED_HOSTS = new Set(
  `greenhouse.io lever.co ashbyhq.com workable.com smartrecruiters.com recruitee.com personio.de personio.com bamboohr.com myworkdayjobs.com
  workday.com breezy.hr teamtailor.com jobvite.com icims.com rippling.com gem.com eightfold.ai welcometothejungle.com applytojob.com paylocity.com
  linkedin.com lnkd.in x.com twitter.com t.co facebook.com instagram.com youtube.com youtu.be threads.net bsky.app mastodon.social reddit.com discord.com discord.gg
  t.me telegram.me whatsapp.com wa.me github.com gitlab.com bitbucket.org medium.com substack.com notion.so notion.site google.com goo.gl forms.gle
  ycombinator.com workatastartup.com wellfound.com angel.co crunchbase.com producthunt.com indeed.com glassdoor.com naukri.com internshala.com instahyre.com
  cutshort.io foundit.in hirist.com remoteok.com remotive.com weworkremotely.com himalayas.app arbeitnow.com jobicy.com
  typeform.com airtable.com tally.so calendly.com cal.com loom.com docusign.com dropbox.com bit.ly tinyurl.com rb.gy cutt.ly linktr.ee
  gmail.com googlemail.com outlook.com hotmail.com live.com yahoo.com icloud.com proton.me protonmail.com`
    .split(/\s+/)
    .filter(Boolean),
);

const compact = (s: string) => normalizeCompany(s).replace(/ /g, "") || s.toLowerCase().replace(/[^a-z0-9]/g, "");

/** acme.io fits "Acme Inc." and getacme.com fits "Acme"; news.example.com fits neither. */
export function domainFitsName(domain: string, name: string): boolean {
  const label = domain.split(".")[0].replace(/[^a-z0-9]/g, "");
  const n = compact(name);
  if (n.length < 2 || !label) return false;
  return label === n || (n.length > 2 && label.includes(n)) || (label.length > 2 && n.includes(label));
}

/** Same company, whatever the spelling: the board "acme-labs" is Acme Labs Pvt Ltd's. */
export const sameName = (a: string, b: string) => compact(a) !== "" && compact(a) === compact(b);

/**
 * The company's main domain: careers.google.com → google.com, acme.co.uk stays acme.co.uk, and a job
 * board, a form or a profile page gives null, unless the company is the one that runs that site.
 */
export function companyDomain(urlOrHost: string | null | undefined, companyName = ""): string | null {
  if (!urlOrHost) return null;
  const address = urlOrHost.trim().toLowerCase();
  const main = getDomain(address, { allowPrivateDomains: true });
  if (!main) return null;
  // acme.notion.site is a page on Notion, although every such page counts as a site of its own
  const host = [main, getDomain(address)].find((d) => d && SHARED_HOSTS.has(d));
  if (host && compact(companyName) !== host.split(".")[0]) return null;
  // careersatacme.com or acmejobs.com only lists openings: nobody has an email address there
  const label = main.split(".")[0].replace(/[^a-z0-9]/g, "");
  const name = compact(companyName);
  if (name && label !== name && label.includes(name) && /^(?:careers?|jobs?|hiring|recruiting|workat)|(?:careers?|jobs?|hiring|recruiting)$/.test(label)) return null;
  return main;
}

/** Is this name just that of the job board or social site the address is on? */
export function isJobBoard(url: string, name: string): boolean {
  const main = getDomain(url.toLowerCase());
  return main !== null && SHARED_HOSTS.has(main) && compact(name).startsWith(main.split(".")[0]);
}

/** "acme.co.uk" → "Acme", for when a web address is all we have. */
export const nameFromDomain = (domain: string) => domain.split(/[.@]/)[0].replace(/[-_]+/g, " ").replace(/\b[a-z]/g, (c) => c.toUpperCase());

export interface CompanyInput {
  name: string;
  /** A domain or any address on the company's site. */
  domain?: string | null;
  website?: string | null;
  location?: string | null;
  teamSize?: number | null;
  industry?: string | null;
  description?: string | null;
  atsType?: string | null;
  atsToken?: string | null;
  /** Typed in by a user. Creates a company if needed, but never changes one that everybody shares. */
  byUser?: boolean;
}

const byDomain = async (q: Pick<typeof db, "select">, domain: string | null) => (domain ? (await q.select().from(schema.companies).where(eq(schema.companies.domain, domain)))[0] : undefined);

/**
 * Find a company by its web domain, then by name, and create it if it's new. Two companies can share a
 * name: when both domains are known and differ, they're different companies.
 */
export async function findOrCreateCompany(input: CompanyInput): Promise<Company> {
  const name = singleLine(input.name, 120) || "Unknown company";
  const domain = companyDomain(input.domain ?? input.website, name);
  const known = await byDomain(db, domain);
  if (known) return known;
  const norm = normalizeCompany(name) || name.toLowerCase();
  return db.transaction(async (tx) => {
    // Two jobs from one new company often arrive in the same second
    for (const key of [`company-domain:${domain ?? ""}`, `company-name:${norm}`]) await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${key}, 0))`);
    const now = await byDomain(tx, domain);
    if (now) return now;
    const like = (s: string) => s.replace(/[\\%_]/g, "\\$&");
    const named = (await tx.select().from(schema.companies).where(or(ilike(schema.companies.name, like(name)), ilike(schema.companies.name, `${like(name.split(/\s+/)[0])}%`)))).filter((c) => (normalizeCompany(c.name) || c.name.toLowerCase()) === norm);
    const noDomain = named.find((c) => !c.domain);
    if (domain) {
      // Learn the domain of a company we only knew by name, when it clearly belongs to that name
      if (noDomain && !input.byUser && domainFitsName(domain, name)) {
        const [updated] = await tx.update(schema.companies).set({ domain, website: noDomain.website ?? `https://${domain}` }).where(eq(schema.companies.id, noDomain.id)).returning();
        return updated;
      }
    } else if (noDomain || named.length === 1) {
      return noDomain ?? named[0]; // several with that name and different sites: we can't tell which, so neither
    }
    const website = input.website && /^https?:\/\//i.test(input.website) && companyDomain(input.website, name) === domain ? input.website : null;
    const [created] = await tx
      .insert(schema.companies)
      .values({
        name,
        domain,
        website: domain ? (website ?? `https://${domain}`) : null,
        location: input.location ? singleLine(input.location, 200) : null,
        timezone: knownTimezone(input.location),
        teamSize: input.teamSize ?? null,
        size: sizeFromTeam(input.teamSize),
        industry: input.industry ?? null,
        description: input.description ?? null,
        atsType: input.atsType ?? null,
        atsToken: input.atsToken ?? null,
      })
      .returning();
    return created;
  });
}

/**
 * Where these companies are, going by the places of all their jobs. That decides when an email arrives, so one
 * job in a far-away office must not set it, and a mistake is corrected as soon as we know better.
 */
export async function learnHomes(places: Map<string, (string | null | undefined)[]>): Promise<void> {
  const c = schema.companies;
  for (const ids of chunks([...places.keys()], 500)) {
    for (const had of await db.select({ id: c.id, location: c.location, timezone: c.timezone }).from(c).where(inArray(c.id, ids))) {
      const home = homeOf(places.get(had.id)!, had.timezone);
      const location = home.timezone === had.timezone ? (had.location ?? home.location) : home.location;
      if (home.timezone && (home.timezone !== had.timezone || location !== had.location)) await db.update(c).set({ timezone: home.timezone, location }).where(eq(c.id, had.id));
    }
  }
}

/** Which company does this hiring board belong to? What a user typed only counts when the board agrees. */
export async function companyForBoard(ats: { type: string; token: string }, jobs: { company: string; companyDomain?: string | null; location?: string | null }[], typed?: string): Promise<Company> {
  const [linked] = await db.select().from(schema.companies).where(and(eq(schema.companies.atsType, ats.type), eq(schema.companies.atsToken, ats.token))).limit(1);
  if (linked) return linked;
  const own = jobs[0]?.company ?? nameFromDomain(ats.token);
  const name = typed && sameName(typed, own) ? typed : own;
  const company = await findOrCreateCompany({ name, domain: jobs.find((j) => j.companyDomain)?.companyDomain, atsType: ats.type, atsToken: ats.token, byUser: true });
  await learnHomes(new Map([[company.id, jobs.map((j) => j.location)]]));
  const [linkedNow] = await db.update(schema.companies).set({ atsType: ats.type, atsToken: ats.token }).where(and(eq(schema.companies.id, company.id), isNull(schema.companies.atsToken))).returning();
  return linkedNow ?? company;
}
