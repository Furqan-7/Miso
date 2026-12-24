import {
  classifyTitle,
  cleanNamePart,
  cleanPersonName,
  contactPriority,
  detectPattern,
  finalEmailConfidence,
  generateCandidates,
  isValidEmailAddress,
  knownTimezone,
  pickTimezone,
  sameCompany,
  singleLine,
  splitName,
  type EmailPattern,
} from "shared";
import { XMLParser } from "fast-xml-parser";
import { and, desc, eq, isNull, sql } from "drizzle-orm";
import { z } from "zod";
import { aiStructured } from "../lib/llm";
import { config } from "../config";
import { db, schema } from "db";
import { HttpError } from "../lib/errors";
import { getJson, getText, httpFetch, httpUrl, stripHtml } from "../lib/http";
import { logger } from "../lib/logger";
import { UNTRUSTED_RULE, untrusted } from "../lib/untrusted";
import type { Company } from "./companies";
import { contactsFor, isVerified, visibleContact, type Contact } from "./contacts";
import { FREE_PROVIDERS, isRoleAddress, verifyEmail, type VerifyStatus } from "./emailVerify";
import { openTo } from "./jobs";
import { extractMeta } from "./research";
import { spendQuota, type PlanUser } from "./usage";

export type { Contact } from "./contacts";
type EmailSource = Contact["emailSource"];
type Candidate = Contact["emailCandidates"][number];

export interface PersonLead {
  name: string;
  title?: string;
  email?: string;
  linkedinUrl?: string;
  twitterUrl?: string;
  githubUrl?: string;
  source: string;
}

const ghHeaders = () => ({ accept: "application/vnd.github+json", ...(config.GITHUB_TOKEN ? { authorization: `Bearer ${config.GITHUB_TOKEN}` } : {}) });

const TEAM_PATHS = ["/about", "/team", "/about-us", "/company", "/our-team", "/people"];

const PeopleSchema = z.object({
  people: z.array(z.object({ name: z.string(), title: z.string(), worksHere: z.boolean().describe("false for customers, investors, advisers and people quoted from other companies"), linkedinUrl: z.string().optional(), twitterUrl: z.string().optional() })),
});

/** Heuristic: "Jane Doe\nCo-founder & CEO" or "Jane Doe – CTO" on team pages. */
export function extractPeopleFromText(text: string): PersonLead[] {
  const out: PersonLead[] = [];
  const lines = text.split("\n").map((l) => l.trim()).filter(Boolean);
  const nameRe = /^[A-Z][a-z]+(?:[ '-][A-Z][a-z]+){1,2}$/;
  const titleRe = /\b(founder|co-founder|ceo|cto|coo|cpo|chief|head of|vp|director|engineering manager|recruiter|talent|lead|engineer)\b/i;
  for (let i = 0; i < lines.length; i++) {
    const inline = lines[i].match(/^([A-Z][a-z]+(?:[ '-][A-Z][a-z]+){1,2})\s*[,–—|-]\s*(.{3,60})$/);
    if (inline && titleRe.test(inline[2])) {
      out.push({ name: inline[1], title: inline[2].trim(), source: "website" });
      continue;
    }
    if (nameRe.test(lines[i]) && lines[i + 1] && titleRe.test(lines[i + 1]) && lines[i + 1].length < 70) {
      out.push({ name: lines[i], title: lines[i + 1], source: "website" });
      i++;
    }
  }
  return out;
}

/** "at Stripe", "@Stripe" and "CEO of Stripe" name an employer. "Head of Recruiting" names a team. */
const EMPLOYER = /(?:\s[Aa]t\s+|\s*@\s*|\b(?:[Ff]ounder|CEO|CTO|COO|CFO|CPO|(?<![Vv]ice )[Pp]resident|[Oo]wner)\s+of\s+)(\p{Lu}[\p{L}\d&.' -]{1,60})$/u;
/** "CTO at Other Corp" on a page of customer quotes is not somebody who works here. */
export function worksElsewhere(title: string | undefined, company: string): boolean {
  const other = title?.trim().match(EMPLOYER)?.[1].trim();
  return Boolean(other) && !sameCompany(other!, company) && !company.toLowerCase().includes(other!.toLowerCase());
}

const NOT_A_PERSON =
  /\b(apply|please|reach|send|contact|e-?mail|your|you|join|our|the|for|more|questions?|human|hiring|talent|people|jobs?|careers?|equal|opportunity|resume|cv|here|now|us|team|office|support|sales|press|privacy|policy|company|engineering|recruiting|recruitment|resources|manager|department|india|states|kingdom)\b/i;

/** jdoe@ and jane@ can be Jane Doe's; hiring@ and sam@ can't. */
export function addressFits(email: string, name: string): boolean {
  if (isRoleAddress(email)) return false;
  const [local, domain] = email.toLowerCase().split("@");
  if (!domain) return false;
  const { first, last } = Object.fromEntries(Object.entries(splitName(name)).map(([k, v]) => [k, cleanNamePart(v)])) as { first: string; last: string };
  const letters = local.replace(/[^a-z]/g, "");
  if ((first.length > 2 && letters.includes(first)) || (last.length > 2 && letters.includes(last))) return true;
  return generateCandidates(name, domain, undefined, 20).some((c) => c.email === email.toLowerCase());
}

/** "Reach out to Jane Doe (jane@acme.com)" inside job descriptions. */
export function fromJobText(text: string): PersonLead[] {
  const out: PersonLead[] = [];
  const add = (name: string, email: string) => {
    const address = email.toLowerCase().replace(/[.]+$/, "");
    if (!isValidEmailAddress(address)) return;
    const person = name && !NOT_A_PERSON.test(name) && addressFits(address, name) ? name : "";
    if (!out.some((o) => o.email === address)) out.push({ name: person, email: address, source: "job_post" });
  };
  for (const m of text.matchAll(/\b([A-Z][a-z]{1,30} [A-Z][a-z]{1,30})\s*(?:\(|,|at|:|-)\s*([\w.+-]{1,64}@[\w-]+\.[\w.]+)/g)) add(m[1], m[2]);
  for (const m of text.matchAll(/(?:contact|email|reach out to|send .{0,20} to)\s+([\w.+-]{1,64}@[\w-]+\.[\w.]+)/gi)) add("", m[1]);
  return out;
}

async function fromWebsite(company: Company): Promise<{ leads: PersonLead[]; githubOrg?: string }> {
  const base = company.website ?? (company.domain ? `https://${company.domain}` : null);
  if (!base) return { leads: [] };
  const leads: PersonLead[] = [];
  const pages = await Promise.all(["", ...TEAM_PATHS].map((path) => getText(new URL(path, base).toString(), { timeoutMs: 8000 }).catch(() => "")));
  const githubOrg = extractMeta(pages[0]).github?.match(/github\.com\/([A-Za-z0-9-]+)/)?.[1];
  for (const html of pages) {
    for (const m of html.matchAll(/mailto:([\w.+-]+@[\w-]+(?:\.[\w-]+)+)/gi)) if (isValidEmailAddress(m[1])) leads.push({ name: "", email: m[1].toLowerCase(), source: "website" });
  }
  const text = [...new Set(pages.filter(Boolean).map((html) => stripHtml(html).slice(0, 8000)))].join("\n");
  if (text.trim()) {
    const { data } = await aiStructured({
      task: "team_page",
      schema: PeopleSchema,
      system: `List the people named on ${singleLine(company.name, 80)}'s website with their job titles. Only people explicitly shown with a title. No guesses. ${UNTRUSTED_RULE}`,
      prompt: untrusted("company website", text.slice(0, 20000)),
      fallback: () => ({ people: extractPeopleFromText(text).map((p) => ({ name: p.name, title: p.title ?? "", worksHere: true })) }),
    });
    const page = text.replace(/\s+/g, " ").toLowerCase();
    // Whatever the reader says, the name has to be on the page
    leads.push(...data.people.filter((p) => p.worksHere && page.includes(p.name.replace(/\s+/g, " ").toLowerCase()) && !worksElsewhere(p.title, company.name)).map(({ worksHere: _, ...p }) => ({ ...p, source: "website" })));
  }
  return { leads, githubOrg };
}

/** A profile that names another employer: they left, or they only contributed. */
const saysElsewhere = (field: string | undefined, org: string, company: string) =>
  Boolean(field?.trim()) &&
  !field!.split(/[,|/&]|\band\b/i).some((part) => {
    const name = part.trim().replace(/^@/, "");
    return name.toLowerCase() === org.toLowerCase() || sameCompany(name, company);
  });

/** Public org members + commit author emails (great for learning the company's email pattern). */
async function fromGithub(org: string, company: string, domain: string | null): Promise<{ leads: PersonLead[]; examples: { email: string; name: string }[] }> {
  const leads: PersonLead[] = [];
  const examples: { email: string; name: string }[] = [];
  try {
    const members = await getJson<{ login: string; html_url: string }[]>(`https://api.github.com/orgs/${org}/public_members?per_page=30`, { headers: ghHeaders() });
    for (const m of members.slice(0, 15)) {
      const u = await getJson<{ name?: string; email?: string; blog?: string; twitter_username?: string; bio?: string; company?: string }>(`https://api.github.com/users/${m.login}`, { headers: ghHeaders() }).catch(() => null);
      if (!u?.name || saysElsewhere(u.company, org, company)) continue;
      leads.push({
        name: u.name,
        title: u.bio?.match(/\b(founder|co-founder|ceo|cto|engineer|developer|lead|head of [a-z]+)\b/i)?.[0],
        // Only a work address: the personal one on a profile isn't an invitation
        email: domain && u.email?.toLowerCase().endsWith(`@${domain}`) ? u.email.toLowerCase() : undefined,
        githubUrl: m.html_url,
        twitterUrl: u.twitter_username ? `https://x.com/${u.twitter_username}` : undefined,
        source: "github",
      });
    }
    if (domain) {
      const repos = await getJson<{ name: string; fork: boolean }[]>(`https://api.github.com/orgs/${org}/repos?per_page=10&sort=pushed`, { headers: ghHeaders() });
      for (const r of repos.filter((x) => !x.fork).slice(0, 4)) {
        const commits = await getJson<{ commit: { author: { name: string; email: string } } }[]>(`https://api.github.com/repos/${org}/${r.name}/commits?per_page=50`, { headers: ghHeaders() }).catch(() => []);
        for (const c of commits) {
          const { name, email } = c.commit.author;
          if (email?.toLowerCase().endsWith(`@${domain}`) && !/noreply|bot|github/i.test(email)) examples.push({ email: email.toLowerCase(), name });
        }
      }
    }
  } catch (e) {
    logger.debug("github people lookup failed", { org, error: String(e) });
  }
  return { leads, examples };
}

async function fromApollo(domain: string): Promise<PersonLead[]> {
  if (!config.APOLLO_API_KEY) return [];
  try {
    const res = await httpFetch("https://api.apollo.io/api/v1/mixed_people/api_search", {
      method: "POST",
      headers: { "content-type": "application/json", "x-api-key": config.APOLLO_API_KEY },
      body: JSON.stringify({ q_organization_domains_list: [domain], person_titles: ["founder", "cto", "engineering manager", "recruiter", "head of engineering"], per_page: 10 }),
    });
    if (!res.ok) return [];
    const data = (await res.json()) as { people?: { name: string; title?: string; linkedin_url?: string; email?: string }[] };
    return (data.people ?? []).map((p) => ({ name: p.name, title: p.title, linkedinUrl: p.linkedin_url, email: p.email && !p.email.includes("not_unlocked") ? p.email : undefined, source: "apollo" }));
  } catch {
    return [];
  }
}

async function fromHunter(domain: string): Promise<{ leads: PersonLead[]; pattern?: string }> {
  if (!config.HUNTER_API_KEY) return { leads: [] };
  try {
    const data = await getJson<{ data: { pattern?: string; emails: { value: string; first_name?: string; last_name?: string; position?: string; linkedin?: string }[] } }>(
      `https://api.hunter.io/v2/domain-search?domain=${encodeURIComponent(domain)}&limit=10&api_key=${config.HUNTER_API_KEY}`,
    );
    return {
      pattern: data.data.pattern,
      leads: data.data.emails.map((e) => ({ name: [e.first_name, e.last_name].filter(Boolean).join(" "), title: e.position ?? undefined, email: e.value, linkedinUrl: e.linkedin ?? undefined, source: "hunter" })),
    };
  } catch {
    return { leads: [] };
  }
}

const HUNTER_TO_PATTERN: Record<string, EmailPattern> = { "{first}": "{first}", "{first}.{last}": "{first}.{last}", "{f}{last}": "{f}{last}", "{first}{last}": "{first}{last}", "{f}.{last}": "{f}.{last}", "{first}_{last}": "{first}_{last}", "{last}": "{last}", "{first}{l}": "{first}{l}" };

/** Whose word we take first when two places disagree about a person. */
const TRUST = ["website", "job_post", "hunter", "apollo", "github"];
const SOURCE_OF: Record<string, EmailSource> = { website: "published", job_post: "published", github: "published", hunter: "api", apollo: "api" };

/** One entry per person, each detail from the most trusted place that has it. */
export function mergeLeads(leads: PersonLead[]): (PersonLead & { emailFrom?: string })[] {
  const byName = new Map<string, PersonLead & { emailFrom?: string }>();
  for (const l of [...leads].sort((a, b) => TRUST.indexOf(a.source) - TRUST.indexOf(b.source))) {
    const name = cleanPersonName(l.name);
    if (!name || !name.includes(" ")) continue;
    const key = name.toLowerCase();
    const p = byName.get(key) ?? { name, source: l.source };
    p.title ??= l.title ? singleLine(l.title, 120) || undefined : undefined;
    p.linkedinUrl ??= httpUrl(l.linkedinUrl);
    p.twitterUrl ??= httpUrl(l.twitterUrl);
    p.githubUrl ??= httpUrl(l.githubUrl);
    const email = l.email?.trim().toLowerCase();
    if (!p.email && email && isValidEmailAddress(email) && !FREE_PROVIDERS.has(email.split("@")[1])) {
      p.email = email;
      p.emailFrom = l.source;
    }
    byName.set(key, p);
  }
  return [...byName.values()];
}

export interface ResolvedAddress {
  email: string | null;
  status: VerifyStatus;
  confidence: number;
  source: EmailSource;
  candidates: Candidate[];
}

export interface ResolveOptions {
  known?: { email: string; source: EmailSource };
  /** Addresses that bounced or were rejected before: never suggested again. */
  avoid?: Set<string>;
  verifyLimit?: number;
  /** Called before each address check. Answer false to stop checking (the plan's checks are used up). */
  beforeCheck?: () => Promise<boolean>;
}

/** Pick the best address for a person: the one we were given, else check the usual patterns until one is confirmed. */
export async function resolveEmail(name: string, domain: string | null, pattern: { pattern: EmailPattern | null; confidence: number }, o: ResolveOptions = {}): Promise<ResolvedAddress> {
  const avoid = o.avoid ?? new Set<string>();
  const checked: Candidate[] = [];
  let allowed = true;
  const check = async (email: string) => {
    allowed = allowed && (await (o.beforeCheck?.() ?? true));
    return allowed ? (await verifyEmail(email)).status : null;
  };

  if (o.known && !avoid.has(o.known.email)) {
    const { email, source } = o.known;
    const status = (await check(email)) ?? "unknown";
    const confidence = finalEmailConfidence(95, status, true);
    checked.push({ email, confidence, status });
    // An address somebody published or typed in stands, unless the mail server says it's wrong
    if (status !== "invalid" || source === "user" || !domain) return { email, status, confidence, source: status === "valid" && source !== "published" ? "smtp" : source, candidates: checked };
  }
  if (!domain) return { email: null, status: "unknown", confidence: 0, source: "guess", candidates: checked };

  const candidates = generateCandidates(name, domain, pattern, 5).filter((c) => !avoid.has(c.email) && !checked.some((x) => x.email === c.email));
  let best = null as { email: string; status: VerifyStatus; confidence: number } | null;
  for (const [i, c] of candidates.entries()) {
    const status: VerifyStatus | null = best?.status === "valid" || best?.status === "catch_all" || i >= (o.verifyLimit ?? 3) ? null : await check(c.email);
    const confidence = finalEmailConfidence(c.confidence, status ?? "unknown", true);
    checked.push({ email: c.email, confidence, ...(status ? { status } : {}) });
    if (status === "valid") best = { email: c.email, status, confidence };
    // Every address "works" on a catch-all domain, so the most usual pattern decides
    else if (status === "catch_all") best = { email: candidates[0].email, status, confidence: finalEmailConfidence(candidates[0].confidence, status, true) };
    else if (!best && status !== "invalid") best = { email: c.email, status: status ?? "unknown", confidence };
  }
  if (best) return { ...best, source: best.status === "valid" ? "smtp" : "guess", candidates: checked };
  return { email: null, status: checked.length ? "invalid" : "unknown", confidence: 0, source: "guess", candidates: checked };
}

/** Spends one address check, and says so instead of failing when the plan has none left. */
function checkBudget(user: PlanUser) {
  const budget = {
    ranOut: false,
    spend: async () => {
      if (budget.ranOut) return false;
      try {
        await spendQuota(user, "verifications");
        return true;
      } catch (e) {
        if (!(e instanceof HttpError) || e.status !== 402) throw e;
        budget.ranOut = true;
        return false;
      }
    },
  };
  return budget;
}

const knownBad = (c?: Contact) => new Set([...(c?.emailStatus === "invalid" && c.email ? [c.email.toLowerCase()] : []), ...(c?.emailCandidates ?? []).filter((x) => x.status === "invalid").map((x) => x.email.toLowerCase())]);

/** Would the new address be an improvement on the one we have? */
function better(old: Contact, next: ResolvedAddress): boolean {
  if (!next.email) return false;
  if (!old.email || old.emailStatus === "invalid") return next.email !== old.email?.toLowerCase();
  if (next.email === old.email.toLowerCase()) return next.status !== "unknown"; // same address, fresher check
  const strength = (c: Pick<Contact, "emailStatus" | "emailSource">) => (c.emailSource === "reply" ? 4 : isVerified(c) ? 3 : c.emailSource === "api" ? 2 : 1);
  return strength({ emailStatus: next.status, emailSource: next.source }) > strength(old);
}

/**
 * Finds founders / CTO / hiring managers / recruiters for a company, learns its email pattern and
 * checks addresses before saving. What everybody already relies on only ever gets better: a confirmed
 * address is never replaced by a guess.
 */
export async function findPeople(company: Company, user: PlanUser) {
  const domain = company.domain;
  const site = await fromWebsite(company);
  const [gh, apollo, hunter, jobs] = await Promise.all([
    site.githubOrg ? fromGithub(site.githubOrg, company.name, domain) : { leads: [], examples: [] },
    domain ? fromApollo(domain) : [],
    domain ? fromHunter(domain) : { leads: [] as PersonLead[], pattern: undefined },
    db.select({ addedBy: schema.jobs.addedByUserId, description: schema.jobs.description }).from(schema.jobs).where(and(eq(schema.jobs.companyId, company.id), openTo(user.id))).orderBy(desc(schema.jobs.createdAt)).limit(50),
  ]);
  const named = (own: boolean) => jobs.filter((j) => Boolean(j.addedBy) === own).flatMap((j) => fromJobText(j.description));
  const leads = [...site.leads, ...named(false), ...hunter.leads, ...apollo, ...gh.leads];

  // Whoever writes code there is most likely an engineer. Good enough to sort by, not to be called one
  const people = mergeLeads(leads).map((p) => ({ ...p, role: classifyTitle(p.title ?? (p.source === "github" ? "engineer" : "")) }));
  // An address printed on the page without a name belongs to somebody when exactly one person fits it
  for (const email of new Set(leads.filter((l) => !l.name && l.email).map((l) => l.email!))) {
    const fits = people.filter((p) => addressFits(email, p.name));
    if (fits.length === 1 && !fits[0].email) Object.assign(fits[0], { email, emailFrom: "website" });
  }
  people.sort((a, b) => contactPriority(a.role, company.size) - contactPriority(b.role, company.size));

  const budget = checkBudget(user);
  const shared = await db.select().from(schema.contacts).where(and(eq(schema.contacts.companyId, company.id), isNull(schema.contacts.ownerUserId)));
  // How addresses are built here: from every address we know with a name to it, and each one we confirm on the way
  const examples = [
    ...gh.examples,
    ...people.flatMap((p) => (p.email ? [{ email: p.email, name: p.name }] : [])),
    ...shared.flatMap((c) => (c.email && c.emailStatus === "valid" ? [{ email: c.email, name: c.name }] : [])),
  ];
  const told = hunter.pattern ? HUNTER_TO_PATTERN[hunter.pattern] : undefined;
  const usual = () => {
    const seen = domain ? detectPattern(examples, domain) : null;
    if (seen?.pattern) return { pattern: seen.pattern, confidence: seen.confidence, sampleSize: seen.sampleSize };
    return told ? { pattern: told, confidence: 0.8, sampleSize: 0 } : { pattern: (company.emailPattern as EmailPattern | null) ?? null, confidence: company.emailPatternConfidence, sampleSize: 0 };
  };
  const timezone = pickTimezone(company.timezone, knownTimezone(company.location));
  let engineers = 0;
  for (const p of people.slice(0, 8)) {
    const old = shared.find((c) => c.name.trim().toLowerCase() === p.name.toLowerCase());
    const skip = p.role === "engineer" && engineers++ >= 4;
    const known = p.email ? { email: p.email, source: SOURCE_OF[p.emailFrom ?? p.source] ?? "guess" } : undefined;
    const settled = old && isVerified(old) && (!known || known.email === old.email?.toLowerCase());
    const found = skip || settled ? null : await resolveEmail(p.name, domain, usual(), { known, avoid: knownBad(old), beforeCheck: budget.spend });
    if (found?.email && found.status === "valid") examples.push({ email: found.email, name: p.name });
    const address = found && {
      email: found.email,
      emailStatus: found.status,
      emailConfidence: found.confidence,
      emailCandidates: [...found.candidates, ...(old?.emailCandidates ?? []).filter((c) => c.status === "invalid" && !found.candidates.some((x) => x.email === c.email))],
      emailSource: found.source,
      verifiedAt: found.status === "unknown" ? null : new Date(),
    };
    const details = { title: p.title, role: p.title ? p.role : undefined, linkedinUrl: p.linkedinUrl, twitterUrl: p.twitterUrl, githubUrl: p.githubUrl };
    if (old) {
      const set = { ...details, ...(address && better(old, found!) ? address : {}) };
      if (Object.values(set).some((v) => v !== undefined)) await db.update(schema.contacts).set(set).where(eq(schema.contacts.id, old.id));
      continue;
    }
    await db
      .insert(schema.contacts)
      .values({ companyId: company.id, name: p.name, ...details, role: p.role, ...(address ?? {}), timezone, source: p.source, createdByUserId: user.id })
      .onConflictDoNothing();
  }
  // Named in a post that only this user saw: the person goes on their own list
  const list = await contactsFor(user.id, company.id);
  for (const p of mergeLeads(named(true))) if (p.email && !list.some((c) => c.email?.toLowerCase() === p.email)) await addContact(company, { name: p.name, email: p.email }, user);
  const pattern = usual();
  if (pattern.pattern && domain) await db.update(schema.companies).set({ emailPattern: pattern.pattern, emailPatternConfidence: pattern.confidence }).where(eq(schema.companies.id, company.id));
  const contacts = (await contactsFor(user.id, company.id)).sort((a, b) => contactPriority(a.role, company.size) - contactPriority(b.role, company.size) || b.emailConfidence - a.emailConfidence);
  return {
    contacts,
    pattern,
    sources: [...new Set(leads.map((l) => l.source))],
    note: budget.ranOut ? "You've used all your address checks for this month, so some of these addresses are only guesses. Miso won't send to them on its own." : null,
  };
}

/** A person the user typed in (say, someone they found on LinkedIn). Only they see it. */
export async function addContact(company: Company, input: { name: string; title?: string; email?: string; linkedinUrl?: string; college?: string }, user: PlanUser): Promise<Contact> {
  const mine = await contactsFor(user.id, company.id);
  const same = mine.find((c) => c.name.trim().toLowerCase() === input.name.toLowerCase());
  const own = same?.ownerUserId ? same : undefined;
  const email = input.email?.trim().toLowerCase();
  let address: Partial<typeof schema.contacts.$inferInsert> = {};
  if (same?.email && (!email || email === same.email.toLowerCase()) && same.emailStatus !== "invalid") {
    const { emailStatus, emailConfidence, emailCandidates, emailSource, verifiedAt } = same;
    address = { email: same.email, emailStatus, emailConfidence, emailCandidates, emailSource, verifiedAt };
  } else {
    const pattern = { pattern: (company.emailPattern as EmailPattern | null) ?? null, confidence: company.emailPatternConfidence };
    const r = await resolveEmail(input.name, company.domain, pattern, { known: email ? { email, source: "user" } : undefined, avoid: email ? undefined : knownBad(same), beforeCheck: checkBudget(user).spend });
    address = { email: r.email, emailStatus: r.status, emailConfidence: r.confidence, emailCandidates: r.candidates, emailSource: r.source, verifiedAt: r.status === "unknown" ? null : new Date() };
  }
  const title = input.title ?? same?.title ?? null;
  const values = {
    ...address,
    title,
    role: classifyTitle(title ?? ""),
    linkedinUrl: input.linkedinUrl ?? same?.linkedinUrl ?? null,
    college: input.college ?? same?.college ?? null,
    leftAt: null,
  };
  if (own) return (await db.update(schema.contacts).set(values).where(eq(schema.contacts.id, own.id)).returning())[0];
  const [row] = await db
    .insert(schema.contacts)
    .values({
      ...values,
      companyId: company.id,
      name: input.name,
      twitterUrl: same?.twitterUrl,
      githubUrl: same?.githubUrl,
      recentPosts: same?.recentPosts,
      timezone: pickTimezone(same?.timezone, company.timezone, knownTimezone(company.location)),
      source: "manual",
      createdByUserId: user.id,
      ownerUserId: user.id,
    })
    .onConflictDoUpdate({ target: [schema.contacts.companyId, schema.contacts.ownerUserId, schema.contacts.name], targetWhere: sql`${schema.contacts.ownerUserId} is not null`, set: values })
    .returning();
  return row;
}

/** Recent posts, blogs and talks for personalization: GitHub activity, blog RSS, X timeline (with API token). */
export async function fetchRecentPosts(userId: string, contactId: string): Promise<Contact> {
  const c = await visibleContact(userId, contactId);
  const posts: Contact["recentPosts"] = [];
  const add = (source: string, title: unknown, url?: unknown, date?: unknown) => {
    const text = singleLine(stripHtml(String(title ?? "")), 200);
    const when = date ? new Date(String(date)) : null;
    if (text) posts.push({ title: text, url: httpUrl(typeof url === "string" ? url : undefined), date: when && !Number.isNaN(when.getTime()) ? when.toISOString() : undefined, source });
  };
  const gh = c.githubUrl?.match(/github\.com\/([A-Za-z0-9-]+)/)?.[1];
  if (gh) {
    const u = await getJson<{ blog?: string }>(`https://api.github.com/users/${gh}`, { headers: ghHeaders() }).catch(() => null);
    const repos = await getJson<{ name: string; description?: string; html_url: string; pushed_at: string; fork: boolean }[]>(`https://api.github.com/users/${gh}/repos?sort=pushed&per_page=5`, { headers: ghHeaders() }).catch(() => []);
    for (const r of repos.filter((x) => !x.fork).slice(0, 3)) add("github", `GitHub: ${r.name}${r.description ? ` (${r.description})` : ""}`, r.html_url, r.pushed_at);
    const blog = u?.blog ? httpUrl(u.blog.startsWith("http") ? u.blog : `https://${u.blog}`) : undefined;
    for (const feed of blog ? ["/rss.xml", "/feed", "/atom.xml", "/index.xml", "/feed.xml"] : []) {
      try {
        const doc = new XMLParser({ ignoreAttributes: false }).parse(await getText(new URL(feed, blog).toString(), { timeoutMs: 6000 }));
        const items = [doc?.rss?.channel?.item ?? doc?.feed?.entry ?? []].flat().slice(0, 3);
        for (const it of items) add("blog", it.title?.["#text"] ?? it.title, typeof it.link === "string" ? it.link : it.link?.["@_href"], it.pubDate ?? it.updated);
        if (items.length) break;
      } catch {
        /* try next */
      }
    }
  }
  const handle = c.twitterUrl?.match(/(?:x|twitter)\.com\/([A-Za-z0-9_]+)/)?.[1];
  if (handle && config.X_BEARER_TOKEN) {
    try {
      const u = await getJson<{ data: { id: string } }>(`https://api.x.com/2/users/by/username/${handle}`, { headers: { authorization: `Bearer ${config.X_BEARER_TOKEN}` } });
      const t = await getJson<{ data?: { id: string; text: string; created_at?: string }[] }>(`https://api.x.com/2/users/${u.data.id}/tweets?max_results=5&exclude=replies,retweets&tweet.fields=created_at`, { headers: { authorization: `Bearer ${config.X_BEARER_TOKEN}` } });
      for (const tw of t.data ?? []) add("x", tw.text, `https://x.com/${handle}/status/${tw.id}`, tw.created_at);
    } catch {
      /* rate limited or private */
    }
  }
  if (!posts.length) return c;
  const [updated] = await db.update(schema.contacts).set({ recentPosts: posts.slice(0, 8) }).where(eq(schema.contacts.id, c.id)).returning();
  return updated;
}

const collegeWords = (s: string) => s.toLowerCase().replace(/[^\p{L} ]/gu, "").split(" ").filter((w) => w.length > 3);

/** Contacts at this company who went to the user's college. */
export async function referralCandidates(userId: string, companyId: string, college: string | null | undefined): Promise<Contact[]> {
  const key = collegeWords(college ?? "");
  if (!key.length) return [];
  return (await contactsFor(userId, companyId)).filter((p) => p.college && key.every((w) => p.college!.toLowerCase().includes(w)));
}

export { splitName };
