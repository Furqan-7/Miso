import { countryName, detectEmploymentType, detectWorkMode, placesIn, singleLine, type EmploymentType, type PayPeriod, type WorkMode } from "shared";
import { XMLParser } from "fast-xml-parser";
import { config } from "../config";
import { decodeEntities, getJson, getText, stripHtml } from "../lib/http";
import { companyDomain, domainFitsName } from "../services/companies";
import { parsePayPeriod, parseSalary } from "./pay";

export interface RawJob {
  source: string;
  externalId: string;
  url: string;
  title: string;
  company: string;
  companyDomain?: string | null;
  /** Every place it lists, "; " in between. */
  location?: string | null;
  remote?: boolean;
  /** What the source itself says, when it does. */
  workMode?: WorkMode | null;
  description: string;
  salaryMin?: number | null;
  salaryMax?: number | null;
  currency?: string | null;
  /** What the salary is per. Null when the source doesn't say. */
  salaryPeriod?: PayPeriod | null;
  tags?: string[];
  postedAt?: Date | null;
  employmentType?: EmploymentType | null;
  isHiringPost?: boolean;
}

/** Every place once, "; " in between. Some companies write several into one line: "Austin, TX | Denver, CO". */
const listed = (places: (string | null | undefined)[]) => [...new Set(places.slice(0, 50).flatMap((p) => singleLine(p ?? "", 300).split(/ ?[|•;] ?/)).filter(Boolean))].join("; ") || null;

/** One remote place on the list is enough. Otherwise what the source itself says, then what the line says. */
function modeOf(location: string | null, own?: string | null): WorkMode | null {
  if ((location ?? "").split("; ").some((p) => detectWorkMode(p) === "remote")) return "remote";
  const said = own?.toLowerCase().replace(/[^a-z]/g, "");
  return said === "remote" || said === "hybrid" || said === "onsite" ? said : detectWorkMode(location ?? "");
}

/**
 * Fills in where the office is when the location line doesn't name a place: "Bhopal" is in India, "N/A" says
 * nothing. A remote job with an office somewhere may still be open to people elsewhere.
 */
function withOffice(location: string | null, office: string | null): string | null {
  if (!office || placesIn(location, { cities: true }).codes.size) return location;
  if (!location || /^(?:n\/?a|tbd|locations?|multiple(?: locations)?|various(?: locations)?|hq|headquarters|office)$/i.test(location)) return office;
  if (/\b(?:worldwide|global|anywhere)\b/i.test(location)) return location;
  return detectWorkMode(location) ? `${location} (office: ${office})` : `${location}, ${office}`;
}

/** "acme-labs" → "Acme Labs", for boards that don't give the company's name. */
const nameFromToken = (token: string) => token.split("@")[0].replace(/[-_]+/g, " ").replace(/(^|\s)[a-z]/g, (c) => c.toUpperCase());

/** The company's domain, when the address clearly belongs to a company of that name. */
const ownDomain = (url: string | null | undefined, name: string) => {
  const d = companyDomain(url, name);
  return d && domainFitsName(d, name) ? d : null;
};
const validDate = (d: string | number | null | undefined) => {
  const at = d ? new Date(d) : null;
  return at && !Number.isNaN(at.getTime()) ? at : null;
};

/** Greenhouse and Lever keep European companies on servers of their own. Here such a company's name ends in "@eu". */
const server = (token: string) => (token.endsWith("@eu") ? ".eu" : "");
const greenhouseApi = (token: string) => `https://boards-api${server(token)}.greenhouse.io/v1/boards/${token.split("@")[0]}/jobs`;
const leverApi = (token: string) => `https://api${server(token)}.lever.co/v0/postings/${token.split("@")[0]}`;
/** Where to ask for a single posting. The others only answer for the whole list. */
export const postingApi = (type: string, token: string, id: string) => (type === "greenhouse" ? `${greenhouseApi(token)}/${id}` : type === "lever" ? `${leverApi(token)}/${id}` : null);

// ---------------- Greenhouse ----------------
interface GreenhouseResp { jobs: { id: number; title: string; absolute_url: string; company_name?: string; location?: { name?: string }; offices?: { name?: string }[]; content?: string; updated_at?: string; first_published?: string; departments?: { name: string }[] }[] }
export function parseGreenhouse(token: string, data: GreenhouseResp): RawJob[] {
  return data.jobs.map((j) => {
    const description = stripHtml(decodeEntities(j.content ?? ""));
    const company = j.company_name?.trim() || nameFromToken(token);
    // "Canada Locations". Some companies file jobs under teams here, so only names of places count
    const offices = (j.offices ?? []).map((o) => (o.name ?? "").replace(/\s+(?:locations?|offices?)$/i, "")).filter((o) => placesIn(o, { cities: true }).codes.size);
    const location = withOffice(listed([j.location?.name]), listed(offices.slice(0, 6)));
    const workMode = modeOf(location);
    return {
      source: "greenhouse",
      externalId: `gh:${token}:${j.id}`,
      url: j.absolute_url,
      title: j.title,
      company,
      companyDomain: ownDomain(j.absolute_url, company),
      location,
      remote: workMode === "remote",
      workMode,
      description,
      tags: (j.departments ?? []).map((d) => d.name),
      // updated_at moves with every small edit, which would make an old job look new
      postedAt: validDate(j.first_published),
      employmentType: detectEmploymentType(`${j.title} ${description.slice(0, 500)}`),
    };
  });
}
export async function fetchGreenhouse(token: string): Promise<RawJob[]> {
  return parseGreenhouse(token, await getJson<GreenhouseResp>(`${greenhouseApi(token)}?content=true`));
}

// ---------------- Lever ----------------
type LeverResp = { id: string; text: string; hostedUrl: string; categories?: { location?: string; allLocations?: string[]; commitment?: string; team?: string }; country?: string | null; descriptionPlain?: string; additionalPlain?: string; lists?: { text: string; content: string }[]; createdAt?: number; workplaceType?: string; salaryRange?: { min?: number; max?: number; currency?: string; interval?: string } }[];
export function parseLever(company: string, data: LeverResp): RawJob[] {
  return data.map((j) => {
    const lists = (j.lists ?? []).map((l) => `${l.text}\n${stripHtml(l.content)}`).join("\n");
    const description = [j.descriptionPlain, lists, j.additionalPlain].filter(Boolean).join("\n\n");
    const location = withOffice(listed([j.categories?.location, ...(j.categories?.allLocations ?? [])]), j.country ? countryName(j.country).replace(/^the /, "") : null);
    const workMode = modeOf(location, j.workplaceType);
    return {
      source: "lever",
      externalId: `lever:${company}:${j.id}`,
      url: j.hostedUrl,
      title: j.text,
      company: nameFromToken(company),
      location,
      remote: workMode === "remote",
      workMode,
      description,
      salaryMin: j.salaryRange?.min ?? null,
      salaryMax: j.salaryRange?.max ?? null,
      currency: j.salaryRange?.currency ?? null,
      salaryPeriod: parsePayPeriod(j.salaryRange?.interval),
      tags: [j.categories?.team, j.categories?.commitment].filter(Boolean) as string[],
      postedAt: j.createdAt ? new Date(j.createdAt) : null,
      employmentType: detectEmploymentType(`${j.categories?.commitment ?? ""} ${j.text}`),
    };
  });
}
export async function fetchLever(company: string): Promise<RawJob[]> {
  return parseLever(company, await getJson<LeverResp>(`${leverApi(company)}?mode=json`));
}

// ---------------- Ashby ----------------
interface AshbyPay { compensationType?: string; interval?: string; currencyCode?: string | null; minValue?: number | null; maxValue?: number | null }
interface AshbyResp { jobs: { id: string; title: string; location?: string; secondaryLocations?: { location?: string }[]; address?: { postalAddress?: { addressCountry?: string } | null } | null; isListed?: boolean; isRemote?: boolean | null; workplaceType?: string | null; descriptionPlain?: string; jobUrl: string; publishedAt?: string; employmentType?: string; compensation?: { compensationTierSummary?: string; summaryComponents?: AshbyPay[] } }[] }
export function parseAshby(org: string, data: AshbyResp): RawJob[] {
  // Unlisted postings can only be reached with a link the company hands out
  return data.jobs.filter((j) => j.isListed !== false).map((j) => {
    const base = j.compensation?.summaryComponents?.find((c) => c.compensationType === "Salary" && (c.minValue || c.maxValue));
    const pay = base
      ? { min: base.minValue ?? null, max: base.maxValue ?? null, currency: base.currencyCode ?? null, period: parsePayPeriod(base.interval) }
      : parseSalary(j.compensation?.compensationTierSummary);
    const location = withOffice(listed([j.location, ...(j.secondaryLocations ?? []).map((l) => l.location)]), j.address?.postalAddress?.addressCountry ?? null);
    // isRemote is also true for hybrid jobs, so it only counts when there's nothing better
    const workMode = modeOf(location, j.workplaceType ?? (j.isRemote ? "remote" : null));
    const et = j.employmentType === "Intern" ? "internship" : j.employmentType === "Contract" ? "contract" : j.employmentType === "FullTime" ? "full_time" : detectEmploymentType(j.title);
    return {
      source: "ashby",
      externalId: `ashby:${org}:${j.id}`,
      url: j.jobUrl,
      title: j.title,
      company: nameFromToken(org),
      location,
      remote: workMode === "remote",
      workMode,
      description: j.descriptionPlain ?? "",
      salaryMin: pay.min,
      salaryMax: pay.max,
      currency: pay.currency,
      salaryPeriod: pay.period,
      postedAt: validDate(j.publishedAt),
      employmentType: et,
    };
  });
}
const readAshby = (org: string) => getJson<AshbyResp>(`https://api.ashbyhq.com/posting-api/job-board/${encodeURIComponent(org)}?includeCompensation=true`);
export async function fetchAshby(org: string): Promise<RawJob[]> {
  return parseAshby(org, await readAshby(org));
}

// ---------------- Workable ----------------
interface WorkableResp { name?: string; jobs: { title: string; shortcode: string; city?: string; country?: string; locations?: { city?: string | null; country?: string | null }[]; telecommuting?: boolean; description?: string; employment_type?: string; published_on?: string }[] }
export function parseWorkable(account: string, data: WorkableResp): RawJob[] {
  return data.jobs.map((j) => {
    const place = (l: { city?: string | null; country?: string | null }) => [l.city, l.country].filter(Boolean).join(", ");
    const location = listed([place(j), ...(j.locations ?? []).map(place)]);
    const workMode = j.telecommuting ? "remote" : modeOf(location);
    return {
      source: "workable",
      externalId: `workable:${account}:${j.shortcode}`,
      url: `https://apply.workable.com/${account}/j/${j.shortcode}/`, // they give the short link, which leaves out the company
      title: j.title,
      company: data.name ?? nameFromToken(account),
      location,
      remote: workMode === "remote",
      workMode,
      description: stripHtml(j.description ?? ""),
      postedAt: validDate(j.published_on),
      employmentType: detectEmploymentType(`${j.employment_type ?? ""} ${j.title}`),
    };
  });
}
export async function fetchWorkable(account: string): Promise<RawJob[]> {
  return parseWorkable(account, await getJson<WorkableResp>(`https://apply.workable.com/api/v1/widget/accounts/${account}?details=true`));
}

// ---------------- Remotive ----------------
interface RemotiveResp { jobs: { id: number; url: string; title: string; company_name: string; tags?: string[]; job_type?: string; publication_date?: string; candidate_required_location?: string; salary?: string; description?: string }[] }
export function parseRemotive(data: RemotiveResp): RawJob[] {
  return data.jobs.map((j) => {
    const sal = parseSalary(j.salary);
    return {
      source: "remotive",
      externalId: `remotive:${j.id}`,
      url: j.url,
      title: j.title,
      company: j.company_name,
      location: j.candidate_required_location ? `Remote (${j.candidate_required_location})` : "Remote",
      remote: true,
      workMode: "remote",
      description: stripHtml(j.description ?? ""),
      salaryMin: sal.min,
      salaryMax: sal.max,
      currency: sal.currency,
      salaryPeriod: sal.period,
      tags: j.tags ?? [],
      postedAt: validDate(j.publication_date),
      employmentType: j.job_type === "internship" ? "internship" : j.job_type === "contract" ? "contract" : j.job_type === "freelance" ? "freelance" : j.job_type === "full_time" ? "full_time" : null,
    };
  });
}
export async function fetchRemotive(): Promise<RawJob[]> {
  return parseRemotive(await getJson<RemotiveResp>("https://remotive.com/api/remote-jobs?limit=150"));
}

// ---------------- Remote OK ----------------
type RemoteOkResp = ({ id?: string; url?: string; position?: string; company?: string; tags?: string[]; location?: string; description?: string; date?: string; salary_min?: number; salary_max?: number; legal?: string })[];
/** Their feed reads UTF-8 as if it were Latin-1: "roleâ\u0080\u0099s" is "role’s". */
const repaired = (s: string) =>
  s.replace(/[\u00c2-\u00df][\u0080-\u00bf]|[\u00e0-\u00ef][\u0080-\u00bf]{2}|[\u00f0-\u00f4][\u0080-\u00bf]{3}/g, (bytes) => {
    const text = Buffer.from(bytes, "latin1").toString("utf8");
    return text.includes("\ufffd") ? bytes : text;
  });
/**
 * Every posting ends with a word applicants should mention and a tag made from the address of whoever asked for
 * the feed. That's our server's, not the user's, so it must not end up in anybody's application.
 */
const ROBOT_TEST = /\s*Please mention the word \*{0,2}\S+?\*{0,2} and tag \S+ when applying[\s\S]*$/i;
const ROBOT_NOTE = "\n\nRemote OK asks applicants to mention a word that it shows on the posting. Open the posting there to see yours.";
export function parseRemoteOk(data: RemoteOkResp): RawJob[] {
  return data
    .filter((j) => j.id && j.position && j.company)
    .map((j) => {
      const [title, company, place] = [j.position, j.company, j.location].map((s) => decodeEntities(repaired(s ?? "")).trim());
      return {
        source: "remoteok",
        externalId: `remoteok:${j.id}`,
        url: j.url ?? `https://remoteok.com/remote-jobs/${j.id}`,
        title,
        company,
        location: !place ? "Remote" : /^all locations$/i.test(place) ? "Worldwide" : place,
        remote: true,
        workMode: "remote",
        // Some of their text is encoded twice
        description: stripHtml(decodeEntities(repaired(j.description ?? ""))).replace(ROBOT_TEST, ROBOT_NOTE),
        salaryMin: j.salary_min || null,
        salaryMax: j.salary_max || null,
        currency: j.salary_min || j.salary_max ? "USD" : null,
        salaryPeriod: j.salary_min || j.salary_max ? "year" : null,
        tags: j.tags ?? [],
        postedAt: validDate(j.date),
        employmentType: detectEmploymentType(`${j.position} ${(j.tags ?? []).join(" ")}`),
      };
    });
}
export async function fetchRemoteOk(): Promise<RawJob[]> {
  return parseRemoteOk(await getJson<RemoteOkResp>("https://remoteok.com/api"));
}

// ---------------- Y Combinator (hiring companies) ----------------
/**
 * Work at a Startup has no public API. We use the community-maintained yc-oss dataset of YC
 * companies that are currently hiring, and surface them as hiring leads. Their actual roles come
 * in through their ATS boards (most YC startups use Ashby, Lever, Greenhouse or Workable).
 */
interface YcCompany { id: number; name: string; slug: string; website?: string; one_liner?: string; long_description?: string; team_size?: number; industry?: string; all_locations?: string; batch?: string; isHiring?: boolean; regions?: string[]; url?: string }
export function parseYc(data: YcCompany[]): RawJob[] {
  return data
    .filter((c) => c.isHiring !== false)
    .map((c) => ({
      source: "yc",
      externalId: `yc:${c.id}`,
      url: `https://www.workatastartup.com/companies/${c.slug}`,
      title: "Engineering roles (hiring)",
      company: c.name,
      companyDomain: companyDomain(c.website, c.name),
      location: c.all_locations ?? null,
      // "Remote" alone also stands for "Partly Remote", where only some of the jobs are
      remote: Boolean(c.regions?.includes("Fully Remote")),
      workMode: c.regions?.includes("Fully Remote") ? "remote" : null,
      description: [c.one_liner, c.long_description, c.batch ? `YC ${c.batch}` : "", c.team_size ? `Team size: ${c.team_size}` : "", c.industry ? `Industry: ${c.industry}` : ""].filter(Boolean).join("\n"),
      tags: ["yc", c.batch ?? "", c.industry ?? ""].filter(Boolean),
      isHiringPost: true,
    }));
}
export async function fetchYc(): Promise<RawJob[]> {
  return parseYc(await getJson<YcCompany[]>("https://yc-oss.github.io/api/companies/hiring.json"));
}

// ---------------- X (Twitter) hiring posts ----------------
interface XUser { id: string; name: string; username: string; description?: string; url?: string; entities?: { url?: { urls?: { expanded_url?: string }[] } } }
interface XResp { data?: { id: string; text: string; author_id: string; created_at?: string }[]; includes?: { users?: XUser[] } }
const AT_COMPANY = /(?:\bat\s+|@\s*)@?([A-Z][\w-]{1,30}(?:\.[\w-]{2,12})?)/;
export function parseXPosts(data: XResp): RawJob[] {
  const users = new Map((data.includes?.users ?? []).map((u) => [u.id, u]));
  return (data.data ?? []).flatMap((t): RawJob[] => {
    const u = users.get(t.author_id);
    const site = u?.entities?.url?.urls?.[0]?.expanded_url ?? u?.url; // `url` itself is a t.co short link
    // The post names the company, or it comes from the company's own account, or from someone whose bio says where they work
    const company = t.text.match(AT_COMPANY)?.[1] ?? (u && ownDomain(site, u.name) ? u.name : u?.description?.match(AT_COMPANY)?.[1]);
    if (!company) return [];
    const workMode = detectWorkMode(t.text);
    const role = t.text.match(/\b(?:hiring|looking for)\s+(?:an?\s+)?((?:senior |junior |founding |full[- ]?stack |front[- ]?end |back[- ]?end |ai |ml )*(?:engineers?|developers?|interns?|designers?))/i)?.[1];
    return [{
      source: "x",
      externalId: `x:${t.id}`,
      url: `https://x.com/${u?.username ?? "i"}/status/${t.id}`,
      title: role ? role.replace(/\b\w/g, (m) => m.toUpperCase()) : "Hiring post",
      company,
      companyDomain: ownDomain(site, company),
      location: workMode === "remote" ? "Remote" : null,
      remote: workMode === "remote",
      workMode,
      description: `${t.text}\n\nPosted by ${u?.name ?? ""} (@${u?.username ?? ""})${u?.description ? `: ${u.description}` : ""}`,
      postedAt: validDate(t.created_at),
      employmentType: detectEmploymentType(t.text),
      isHiringPost: true,
    }];
  });
}
export async function fetchXHiringPosts(keywords = "engineer OR developer OR intern"): Promise<RawJob[]> {
  if (!config.X_BEARER_TOKEN) return [];
  const query = `("we're hiring" OR "we are hiring" OR "looking for interns" OR "now hiring") (${keywords}) -is:retweet lang:en`;
  const url = `https://api.x.com/2/tweets/search/recent?max_results=50&query=${encodeURIComponent(query)}&tweet.fields=created_at,author_id&expansions=author_id&user.fields=name,username,description,url,entities`;
  return parseXPosts(await getJson<XResp>(url, { headers: { authorization: `Bearer ${config.X_BEARER_TOKEN}` } }));
}

// ---------------- Funding news (RSS) ----------------
export interface FundingItem { companyName: string; amount: string | null; round: string | null; title: string; url: string; announcedAt: Date | null }

const FUNDING_RE = /^(.+?)\s+(?:raises|raised|secures|closes|lands|bags|nabs|gets|nets|scores|snags|grabs|corrals|pulls in|hauls in|picks up)\s+(?:an?\s+)?((?:US\$|[$₹€£]|Rs\.?)\s?)?([\d.,]+)\s*(?:(mn|bn|[mbk]|million|billion|crores?|cr|lakhs?)\b)?/i;
/** Money that an investor collects to hand out, not money a startup got. */
const FUND = /\b(?:to (?:back|invest in|bet on|fund)|for (?:early|late|growth|seed|mid)[- ]stage)\b|\d\s?(?:mn|bn|[mbk]|million|billion|crores?|cr)?\s+(?:[\w-]+\s+)?fund\b|\bfund (?:[ivx]+|\d+)\b|\bfinal close\b/i;
const INVESTOR = /\b(?:capital|ventures?|partners|vc|investments?|investors?|asset management|angels)$/i;
/** "Bengaluru-based fintech startup Acme" → "Acme". A name like "Platform Science" stays whole. */
const DESCRIBED = /^(?:.*-(?:backed|based|led|owned)\s+|\S.*\s(?:start-?ups?|firm|company|platform|brand|maker|unicorn|developer|provider|app|marketplace|major|giant|player|\w+tech)\s+(?=[\p{Lu}\d])|(?:fin|ed|health|agri|insur|prop|deep|bio|climate|med)tech\s+(?=[\p{Lu}\d]))/iu;
export function parseFundingTitle(title: string): Omit<FundingItem, "url" | "announcedAt" | "title"> | null {
  const m = title.match(FUNDING_RE);
  if (!m) return null;
  const [, who, sign = "", figure, unit = ""] = m;
  // "Acme gets 3 new features" is no funding round
  if (!unit && !(sign && Number(figure.replace(/,/g, "")) >= 10_000)) return null;
  const round = title.match(/pre-seed|seed|series [a-h]/i)?.[0].replace(/\b\w/g, (c) => c.toUpperCase()) ?? null;
  const subject = who.replace(/^\[[^\]]*\]\s*/, "").replace(/^(exclusive|breaking|scoop|update):\s*/i, "");
  // "Acme, a payroll startup, raises…", but "Two exits, Acme raises…"
  let companyName = subject.match(/^(.+?),\s+(?:an?|the|which)\s/i)?.[1] ?? subject.split(/,\s+/).pop()!;
  const country = companyName.match(/^(\p{Lu}[\p{L}. ]*?)['’]s\s+(?=\S)/u);
  if (country && placesIn(country[1], { cities: true }).codes.size) companyName = companyName.slice(country[0].length);
  for (let before = ""; before !== companyName; ) companyName = (before = companyName).replace(DESCRIBED, "").trim();
  if (!companyName || companyName.length > 60 || FUND.test(title) || (INVESTOR.test(companyName) && !round)) return null;
  return { companyName, amount: `${sign}${figure}${unit && /^[a-z]$/i.test(unit) ? unit : unit && ` ${unit}`}`.trim(), round };
}
export function parseFundingRss(xml: string): FundingItem[] {
  const parser = new XMLParser({ ignoreAttributes: true });
  const doc = parser.parse(xml);
  const items: { title?: string; link?: string; pubDate?: string }[] = [doc?.rss?.channel?.item ?? []].flat();
  const out: FundingItem[] = [];
  for (const it of items) {
    if (!it.title || !it.link) continue;
    const title = singleLine(decodeEntities(String(it.title)), 300);
    const parsed = parseFundingTitle(title);
    if (!parsed) continue;
    out.push({ ...parsed, title, url: String(it.link), announcedAt: validDate(it.pubDate) });
  }
  return out;
}
export const FUNDING_FEEDS = ["https://techcrunch.com/category/venture/feed/", "https://news.crunchbase.com/feed/", "https://inc42.com/buzz/feed/"];
export async function fetchFundingNews(feed: string): Promise<FundingItem[]> {
  const xml = await getText(feed);
  if (!/<item[\s>]/i.test(xml)) throw new Error("There are no articles in this feed");
  return parseFundingRss(xml);
}

// ---------------- ATS detection from a careers URL ----------------
const plainPath = (path: string) => {
  try {
    return decodeURIComponent(path);
  } catch {
    return path; // a stray % that stands for nothing
  }
};

export function detectAts(url: string): { type: "greenhouse" | "lever" | "ashby" | "workable"; token: string } | null {
  // A form shown inside a company's own site has the address greenhouse.io/embed/job_app?for=acme&token=123
  let m = url.match(/(?:boards|job-boards)(\.eu)?\.greenhouse\.io\/(?:embed\/[^?\s"']*\?(?:[^\s"']*(?:&|&amp;))?for=|(?!embed\b))([a-z0-9_-]+)/i);
  if (m) return { type: "greenhouse", token: m[2].toLowerCase() + (m[1] ? "@eu" : "") };
  m = url.match(/jobs\.(eu\.)?lever\.co\/([a-z0-9_-]+(?:\.[a-z0-9_-]+)*)/i);
  if (m) return { type: "lever", token: m[2] + (m[1] ? "@eu" : "") }; // only here "Acme" and "acme" are two companies
  m = url.match(/jobs\.ashbyhq\.com\/([a-z0-9_%-]+(?:\.[a-z0-9_%-]+)*)/i);
  if (m) return { type: "ashby", token: plainPath(m[1]).toLowerCase() };
  // A short link, apply.workable.com/j/81B46579FE, doesn't say whose posting it is
  m = url.match(/apply\.workable\.com\/(?!j\/)([a-z0-9_-]+)/i);
  if (m) return { type: "workable", token: m[1].toLowerCase() };
  return null;
}

export async function fetchAts(type: string, token: string): Promise<RawJob[]> {
  switch (type) {
    case "greenhouse": return fetchGreenhouse(token);
    case "lever": return fetchLever(token);
    case "ashby": return fetchAshby(token);
    case "workable": return fetchWorkable(token);
    default: throw new Error(`"${type}" is no hiring system we can read`);
  }
}

/**
 * Whose board is this? The lists of jobs from Lever and Ashby only know the company as its address does
 * ("openai"), and none of them says where its website is, so this asks the page that applicants see.
 */
export async function boardOwner(type: string, token: string, company?: string): Promise<{ name: string | null; domain: string | null }> {
  const id = token.split("@")[0];
  const at = type === "lever" ? `https://jobs${server(token)}.lever.co/${id}` : type === "ashby" ? `https://jobs.ashbyhq.com/${encodeURIComponent(id)}` : type === "greenhouse" ? `https://job-boards${server(token)}.greenhouse.io/${id}` : null;
  const page = at ? await getText(at).catch(() => "") : "";
  let name: string | null = null;
  let site: string | null = null;
  if (type === "ashby") {
    const [, who, where] = page.match(/"organization":\{"organizationId":"[^"]*","name":("(?:[^"\\]|\\.)*"),"publicWebsite":(null|"(?:[^"\\]|\\.)*")/) ?? [];
    if (who) [name, site] = JSON.parse(`[${who},${where}]`) as [string, string | null];
  } else if (type === "lever") {
    const [, where, who] = page.match(/<a\b[^<>]{0,1000}\bhref="([^"<>]+)"[^<>]{0,1000}>([^<]{1,200}?)\s+Home Page\s*<\/a>/) ?? [];
    if (who) [name, site] = [decodeEntities(who), decodeEntities(where)];
  } else {
    site = decodeEntities(page.match(/<a\b(?=[^<>]{0,1000}\bclass="logo")[^<>]{0,1000}\bhref="([^"<>]+)"/)?.[1] ?? "");
  }
  name = name?.trim() || null;
  const called = name ?? company ?? nameFromToken(token);
  const domain = companyDomain(site, called);
  return { name, domain: domain && (domainFitsName(domain, called) || domainFitsName(domain, id)) ? domain : null };
}

/** The numbers of all postings that can be opened there, also the ones a company only hands out a link to. */
export async function fetchPostingIds(type: string, token: string): Promise<string[]> {
  if (type === "ashby") return (await readAshby(token)).jobs.map((j) => j.id);
  // Without the texts it's a hundredth of the size
  if (type === "greenhouse") return (await getJson<GreenhouseResp>(greenhouseApi(token))).jobs.map((j) => String(j.id));
  return (await fetchAts(type, token)).map((j) => j.externalId.split(":").slice(2).join(":"));
}

/** A small default set of public boards; extend via DISCOVERY_COMPANIES or by adding companies' careers URLs. */
export interface Board {
  type: string;
  token: string;
  /** Known for sure, so it goes before whatever the board says. */
  company?: string;
  domain?: string | null;
}
export const DEFAULT_BOARDS: Board[] = [
  { type: "greenhouse", token: "vercel", company: "Vercel", domain: "vercel.com" },
  { type: "greenhouse", token: "stripe", company: "Stripe", domain: "stripe.com" },
  { type: "greenhouse", token: "discord", company: "Discord", domain: "discord.com" },
  { type: "greenhouse", token: "anthropic", company: "Anthropic", domain: "anthropic.com" },
  { type: "ashby", token: "plaid", company: "Plaid", domain: "plaid.com" },
  { type: "ashby", token: "linear", company: "Linear", domain: "linear.app" },
  { type: "ashby", token: "ramp", company: "Ramp", domain: "ramp.com" },
  { type: "ashby", token: "supabase", company: "Supabase", domain: "supabase.com" },
];

export function configuredBoards(): Board[] {
  if (!config.DISCOVERY_COMPANIES) return DEFAULT_BOARDS;
  return config.DISCOVERY_COMPANIES.split(",").map((s) => s.trim()).filter(Boolean).map((s) => {
    const [type, token = ""] = s.split(":").map((part) => part.trim());
    return { type: type.toLowerCase(), token: /^lever$/i.test(type) ? token : token.toLowerCase() }; // the same way as detectAts
  });
}

/** Boards that list every open job of a company, so a job that's missing there is closed. */
export const isWholeBoard = (source: string) => ["greenhouse", "lever", "ashby", "workable"].includes(source);
/** Jobs a user added by hand or with the extension. Never overwrites what we read at the source. */
export const isUserSource = (source: string) => ["manual", "extension", "wellfound", "linkedin"].includes(source);
