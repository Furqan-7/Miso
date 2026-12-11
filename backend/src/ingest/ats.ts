/**
 * Public job feeds of more applicant tracking systems. Each company's board is public (it's what
 * their careers page shows) and needs no key. One fetcher + one pure parser per system, so the
 * parsers can be tested against saved responses.
 */
import { XMLParser } from "fast-xml-parser";
import { detectEmploymentType } from "shared";
import { getJson, getText, httpFetch, stripHtml } from "../lib/http";
import type { RawJob } from "./sources";

const isRemote = (s?: string | null) => /remote|anywhere|worldwide|distributed/i.test(s ?? "");
const join = (...parts: (string | null | undefined)[]) => parts.filter(Boolean).join(", ") || null;
const date = (v: unknown) => {
  if (v == null || v === "") return null;
  const d = typeof v === "number" ? new Date(v < 1e12 ? v * 1000 : v) : new Date(String(v));
  return Number.isNaN(d.getTime()) ? null : d;
};

/** Run `fn` over items with at most `n` in flight (detail pages), keeping order. */
async function mapLimit<T, R>(items: T[], n: number, fn: (t: T) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let i = 0;
  await Promise.all(
    Array.from({ length: Math.min(n, items.length) }, async () => {
      while (i < items.length) {
        const k = i++;
        out[k] = await fn(items[k]);
      }
    }),
  );
  return out;
}

// ---------------------------------------------------------------- SmartRecruiters
export interface SmartRecruitersPosting {
  id: string;
  name: string;
  company?: { name?: string; identifier?: string };
  releasedDate?: string;
  location?: { city?: string; region?: string; country?: string; remote?: boolean; fullLocation?: string };
  typeOfEmployment?: { label?: string };
  department?: { label?: string };
  experienceLevel?: { label?: string };
  jobAd?: { sections?: Record<string, { title?: string; text?: string } | undefined> };
}

export function parseSmartRecruiters(company: string, postings: SmartRecruitersPosting[]): RawJob[] {
  return postings.map((p) => {
    const sections = p.jobAd?.sections ?? {};
    const description = stripHtml(["jobDescription", "qualifications", "additionalInformation"].map((k) => sections[k]?.text ?? "").join("\n"));
    const location = p.location?.fullLocation ?? join(p.location?.city, p.location?.region, p.location?.country);
    return {
      source: "smartrecruiters",
      externalId: `sr:${company}:${p.id}`,
      url: `https://jobs.smartrecruiters.com/${company}/${p.id}`,
      title: p.name,
      company: p.company?.name ?? company,
      location,
      remote: Boolean(p.location?.remote) || isRemote(location),
      description: description || [p.department?.label, p.experienceLevel?.label, p.typeOfEmployment?.label].filter(Boolean).join(" · "),
      postedAt: date(p.releasedDate),
      employmentType: detectEmploymentType(`${p.typeOfEmployment?.label ?? ""} ${p.name}`),
      tags: [p.department?.label].filter((t): t is string => Boolean(t)),
    };
  });
}

export async function fetchSmartRecruiters(company: string): Promise<RawJob[]> {
  const base = `https://api.smartrecruiters.com/v1/companies/${encodeURIComponent(company)}/postings`;
  const list = await getJson<{ content?: SmartRecruitersPosting[] }>(`${base}?limit=100`);
  // The list has no description; read details for the first 40 so matching has text to work with.
  const postings = list.content ?? [];
  const detailed = await mapLimit(postings.slice(0, 40), 4, (p) => getJson<SmartRecruitersPosting>(`${base}/${encodeURIComponent(p.id)}`).catch(() => p));
  return parseSmartRecruiters(company, [...detailed, ...postings.slice(40)]);
}

// ---------------------------------------------------------------- Recruitee
export interface RecruiteeOffer {
  id: number;
  slug?: string;
  title: string;
  description?: string;
  requirements?: string;
  location?: string;
  city?: string;
  country?: string;
  remote?: boolean;
  careers_url?: string;
  url?: string;
  published_at?: string;
  employment_type_code?: string;
  department?: string;
  company_name?: string;
  salary?: { min?: string | number | null; max?: string | number | null; currency?: string | null } | null;
}

export function parseRecruitee(company: string, data: { offers?: RecruiteeOffer[] }): RawJob[] {
  return (data.offers ?? []).map((o) => {
    const location = o.location ?? join(o.city, o.country);
    const num = (v: unknown) => (v == null || v === "" ? null : Number(v) || null);
    return {
      source: "recruitee",
      externalId: `rc:${company}:${o.id}`,
      url: o.careers_url ?? o.url ?? `https://${company}.recruitee.com/o/${o.slug ?? o.id}`,
      title: o.title,
      company: o.company_name ?? company,
      location,
      remote: Boolean(o.remote) || isRemote(location),
      description: stripHtml(`${o.description ?? ""}\n${o.requirements ?? ""}`),
      salaryMin: num(o.salary?.min),
      salaryMax: num(o.salary?.max),
      currency: o.salary?.currency ?? null,
      postedAt: date(o.published_at),
      employmentType: detectEmploymentType(`${o.employment_type_code ?? ""} ${o.title}`),
      tags: [o.department].filter((t): t is string => Boolean(t)),
    };
  });
}

export async function fetchRecruitee(company: string): Promise<RawJob[]> {
  return parseRecruitee(company, await getJson(`https://${company}.recruitee.com/api/offers/`));
}

// ---------------------------------------------------------------- Workday
/** Token format: "<tenant>.<wdN>/<site>", e.g. "nvidia.wd5/NVIDIAExternalCareerSite". */
export function parseWorkdayToken(token: string): { tenant: string; host: string; site: string } | null {
  const m = token.match(/^([a-z0-9-]+)\.(wd\d+)\/([A-Za-z0-9_-]+)$/i);
  return m ? { tenant: m[1].toLowerCase(), host: `${m[1].toLowerCase()}.${m[2].toLowerCase()}.myworkdayjobs.com`, site: m[3] } : null;
}

export interface WorkdayListing { title: string; externalPath: string; locationsText?: string; postedOn?: string; bulletFields?: string[] }
export interface WorkdayDetail { jobPostingInfo?: { jobDescription?: string; location?: string; timeType?: string; startDate?: string; externalUrl?: string; remoteType?: string } }

export function parseWorkday(token: string, company: string, items: { listing: WorkdayListing; detail?: WorkdayDetail | null }[]): RawJob[] {
  const t = parseWorkdayToken(token);
  if (!t) return [];
  return items.map(({ listing, detail }) => {
    const info = detail?.jobPostingInfo;
    const location = info?.location ?? listing.locationsText ?? null;
    return {
      source: "workday",
      externalId: `wd:${token}:${listing.externalPath}`,
      url: info?.externalUrl ?? `https://${t.host}/${t.site}${listing.externalPath}`,
      title: listing.title,
      company,
      location,
      remote: isRemote(`${location ?? ""} ${info?.remoteType ?? ""}`),
      description: stripHtml(info?.jobDescription ?? ""),
      postedAt: date(info?.startDate),
      employmentType: detectEmploymentType(`${info?.timeType ?? ""} ${listing.title}`),
    };
  });
}

export async function fetchWorkday(token: string, company?: string): Promise<RawJob[]> {
  const t = parseWorkdayToken(token);
  if (!t) throw new Error(`bad workday token ${token}`);
  const api = `https://${t.host}/wday/cxs/${t.tenant}/${t.site}`;
  const listings: WorkdayListing[] = [];
  for (let offset = 0; offset < 100; offset += 20) {
    const res = await httpFetch(`${api}/jobs`, { method: "POST", headers: { "content-type": "application/json", accept: "application/json" }, body: JSON.stringify({ appliedFacets: {}, limit: 20, offset, searchText: "" }) });
    if (!res.ok) throw new Error(`POST ${api}/jobs → ${res.status}`);
    const page = (await res.json()) as { total?: number; jobPostings?: WorkdayListing[] };
    listings.push(...(page.jobPostings ?? []));
    if (!page.jobPostings?.length || listings.length >= (page.total ?? 0)) break;
  }
  const details = await mapLimit(listings.slice(0, 40), 4, (l) => getJson<WorkdayDetail>(`${api}${l.externalPath}`).catch(() => null));
  return parseWorkday(token, company ?? t.tenant, listings.map((listing, i) => ({ listing, detail: details[i] ?? null })));
}

// ---------------------------------------------------------------- BambooHR
export interface BambooListing {
  id: string | number;
  jobOpeningName: string;
  departmentLabel?: string;
  employmentStatusLabel?: string;
  location?: { city?: string | null; state?: string | null } | null;
  atsLocation?: { city?: string | null; state?: string | null; country?: string | null } | null;
  isRemote?: boolean | null;
  locationType?: string | null; // "0" on-site, "1" remote, "2" hybrid
}

export function parseBamboo(company: string, items: { listing: BambooListing; description?: string | null }[]): RawJob[] {
  return items.map(({ listing: l, description }) => {
    const loc = l.atsLocation ?? l.location ?? {};
    const location = join(loc.city, loc.state, (loc as { country?: string | null }).country);
    return {
      source: "bamboohr",
      externalId: `bh:${company}:${l.id}`,
      url: `https://${company}.bamboohr.com/careers/${l.id}`,
      title: l.jobOpeningName,
      company,
      location,
      remote: Boolean(l.isRemote) || l.locationType === "1",
      description: stripHtml(description ?? ""),
      employmentType: detectEmploymentType(`${l.employmentStatusLabel ?? ""} ${l.jobOpeningName}`),
      tags: [l.departmentLabel].filter((t): t is string => Boolean(t)),
    };
  });
}

export async function fetchBamboo(company: string): Promise<RawJob[]> {
  const base = `https://${company}.bamboohr.com/careers`;
  const list = await getJson<{ result?: BambooListing[] }>(`${base}/list`);
  const listings = list.result ?? [];
  const details = await mapLimit(listings.slice(0, 40), 4, (l) =>
    getJson<{ result?: { jobOpening?: { description?: string } } }>(`${base}/${l.id}/detail`).then((d) => d.result?.jobOpening?.description ?? null).catch(() => null),
  );
  return parseBamboo(company, listings.map((listing, i) => ({ listing, description: details[i] ?? null })));
}

// ---------------------------------------------------------------- Personio (XML feed)
export function parsePersonio(company: string, xml: string, host = `${company}.jobs.personio.de`): RawJob[] {
  const doc = new XMLParser({ ignoreAttributes: true, parseTagValue: false }).parse(xml);
  const positions: Record<string, unknown>[] = [doc?.["workzag-jobs"]?.position ?? []].flat();
  return positions.map((p) => {
    const descs: { name?: string; value?: string }[] = [(p.jobDescriptions as { jobDescription?: unknown } | undefined)?.jobDescription ?? []].flat() as never;
    const office = String(p.office ?? "");
    const title = String(p.name ?? "");
    return {
      source: "personio",
      externalId: `ps:${company}:${p.id}`,
      url: `https://${host}/job/${p.id}`,
      title,
      company: String(p.subcompany || company),
      location: office || null,
      remote: isRemote(`${office} ${title}`),
      description: stripHtml(descs.map((d) => `${d.name ?? ""}\n${d.value ?? ""}`).join("\n")),
      postedAt: date(p.createdAt),
      employmentType: detectEmploymentType(`${p.employmentType ?? ""} ${p.schedule ?? ""} ${title}`),
      tags: [p.department, p.occupationCategory].filter((t): t is string => typeof t === "string" && t.length > 0),
    };
  });
}

export async function fetchPersonio(company: string): Promise<RawJob[]> {
  for (const host of [`${company}.jobs.personio.de`, `${company}.jobs.personio.com`]) {
    try {
      return parsePersonio(company, await getText(`https://${host}/xml`), host);
    } catch {
      /* try the other domain */
    }
  }
  throw new Error(`no Personio feed for ${company}`);
}

// ---------------------------------------------------------------- Teamtailor (RSS feed of the careers site)
export function parseTeamtailor(company: string, xml: string): RawJob[] {
  const doc = new XMLParser({ ignoreAttributes: true, parseTagValue: false }).parse(xml);
  const items: Record<string, unknown>[] = [doc?.rss?.channel?.item ?? []].flat();
  return items
    .filter((it) => it.title && it.link)
    .map((it) => {
      const loc = (it["tt:locations"] as { "tt:location"?: unknown } | undefined)?.["tt:location"];
      const first = [loc ?? []].flat()[0] as Record<string, string> | undefined;
      const location = first ? join(first["tt:city"], first["tt:country"]) : null;
      const remote = String(it.remoteStatus ?? it["tt:remoteStatus"] ?? "");
      return {
        source: "teamtailor",
        externalId: `tt:${company}:${String(it.guid ?? it.link)}`,
        url: String(it.link),
        title: String(it.title),
        company,
        location,
        remote: /fully|remote/i.test(remote) || isRemote(location),
        description: stripHtml(String(it.description ?? "")),
        postedAt: date(it.pubDate),
      };
    });
}

export async function fetchTeamtailor(company: string): Promise<RawJob[]> {
  return parseTeamtailor(company, await getText(`https://${company}.teamtailor.com/jobs.rss`));
}
