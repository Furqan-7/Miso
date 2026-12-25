import { detectEmploymentType, detectWorkMode, placesIn, readTitle, type EmploymentType } from "shared";
import { decodeEntities, getJson, stripHtml } from "../lib/http";
import { companyDomain, domainFitsName } from "../services/companies";
import { parseSalary } from "./pay";
import type { RawJob } from "./sources";

/**
 * Hacker News "Who is hiring": free text with a loose habit for the first line, like
 * "Acme | Senior Engineer | NYC or REMOTE | Full-time | https://acme.com", in any order and with anything in between.
 */
interface HnItem { id: number; text?: string; created_at?: string; children?: HnItem[] }

const LINK = /https?:\/\/[^\s)|]+/g;
const BARE_LINK = /^(?:https?:\/\/\S+|(?:[\w-]+\.)+[a-z]{2,}(?:\/\S*)?)$/i;
const MODE = /\b(?:remote(?:ly)?|on[- ]?site|hybrid|in[- ]person|in[- ]office)\b/i;
const HOURS = /\b(?:full|part)[- ]?time\b|^(?:contract|freelance|permanent|interns?|internships?|w-?2|commission only)\b/i;
/** Things a headline says that are neither the job nor the place. */
const ASIDE = /\b(?:visa|relocation|equity|benefits|pto|401k|citizen(?:s|ship)?|authorization|clearance|required|fluen(?:t|cy)|speaking|competitive|salar(?:y|ies)|bonus|start(?:s|ing)|apply|async|experience|YOE)\b|^(?:junior|senior|staff|mid|sr|jr)[\w.]*\s*(?:-|–|to|\/)\s*(?:senior|staff|principal|lead|mid)\w*$|\b(?:GMT|UTC)\s?[+-]\d/i;
const SEVERAL = /^(?:multiple|various|several|many|all|different|\d+)\b.*\b(?:roles?|positions?|openings?|jobs?|levels?)\b|^(?:roles|openings|positions)\b/i;
/** People looking for work, and notes that a post is over. */
const NOT_A_JOB = /^\W*(?:seeking (?:work|freelance\w*)|looking for (?:work|a (?:job|role))|available for|who wants|closed\b|applications? closed|update\b|contact\b|location\s*:|hi\b|hello\b)/i;
/** Without a name there's nobody to write to. */
const NO_NAME = /\b(?:stealth|confidential|undisclosed|anonymous)\b|^(?:a |an |our )?(?:small|early[- ]stage|well[- ]funded)?\s*(?:company|start-?up|agency)$|^we['’]?(?:re| are)\b/i;
/** Left over from a template somebody forgot to fill in. */
const TEMPLATE = /[[(]\s*(?:location|remote|eligible|your|company|role|title|salary|insert|city|country)\b[^\])]*[\])]/gi;

const clean = (s: string) => s.replace(/\(\s*\)/g, " ").replace(/^[\s*_|·–—,-]+|[\s*_|·–—:,-]+$/g, "").replace(/\s+/g, " ").trim();
/** Whole sentences end up on the first line when somebody forgets a break. "(" without ")" is half a remark. */
const headline = (s: string) => {
  let t = s;
  if (t.length > 90) t = t.replace(/^(.*?\b(?:full|part)[- ]?time\b)(?!\s*[),/]).*$/i, "$1");
  if (t.length > 90) t = t.split(/[.!?]\s+(?=[A-Z])/)[0];
  if (t.lastIndexOf("(") > t.lastIndexOf(")")) t = t.slice(0, t.lastIndexOf("("));
  return t.length > 160 ? "" : t;
};
/** Who somebody is, for titles the title reader doesn't know: "Commission-only appointment setter". */
const PERSON = /\b(?!(?:easier|better|faster|other|number|computer|consumer|customer|paper|power|layer|server|over|under|after|never|ever)\b)[a-z]+(?:er|or|ist|ian|founder)s?\b/i;
/** "$30-40/hr" without its figures, to see whether anything but pay is left. */
const withoutPay = (s: string) => clean(s.replace(/\([^)]*\)/g, " ").replace(/[a-z]{0,3}[$€£₹¥]?\s?\d[\d.,]*\s?(?:k|m|lpa)?\+?(?:\s?\/\s?[a-z]+)?/gi, " "));
const isRole = (s: string) => {
  const t = readTitle(s);
  return SEVERAL.test(s) || (t.work !== null && t.work !== "other") || (t.work === "other" && s.length < 120 && !placesIn(s, { cities: true }).codes.size);
};
/** "NYC", "Berlin", "Cape Coral / Fort Myers, FL", "Yerevan, Armenia" */
const isPlace = (s: string) => placesIn(s.replace(/\s*[-–]\s*hybrid.*$/i, ""), { cities: true }).codes.size > 0 || /^(?:SF|NYC|NY|LA|DC|EU|UK|EMEA|APAC|LATAM|AMER|worldwide|global|anywhere)\b/.test(s) || /^\p{Lu}[\p{L} .'-]+, \p{Lu}[\p{L} .'-]+$/u.test(s);

/** "ONSITE" → "Onsite", so a list of jobs doesn't shout. */
const calm = (s: string) =>
  s.replace(/\b(?:REMOTE|ONSITE|ON-SITE|HYBRID|IN-PERSON|WORLDWIDE|ANYWHERE|ONLY|ALMOST|PART)\b/g, (w) => w[0] + w.slice(1).toLowerCase()).replace(/ OR /g, " or ").replace(/ AND /g, " and ").replace(/\b(Remote|Hybrid|Onsite)\(/g, "$1 (");
const ONLY_MODE = /^(?:(?:fully|100%)\s+)?(?:remote|onsite|on-site|hybrid|in-person)$/i;

function employmentOf(parts: string[], title: string): EmploymentType | null {
  const own = detectEmploymentType(title);
  const said = parts.join(" ");
  return own ?? (/\bfull[- ]?time\b/i.test(said) ? "full_time" : detectEmploymentType(said));
}

export function parseHnComment(c: HnItem): RawJob | null {
  if (!c.text) return null;
  const text = stripHtml(decodeEntities(c.text.replace(/<p>/g, "\n"))).slice(0, 20_000);
  const [first, ...rest] = text.split("\n");
  const firstLine = first.slice(0, 1500);
  if (NOT_A_JOB.test(clean(firstLine))) return null;
  // "Acme is hiring: Backend Engineers | Remote"
  let parts = firstLine.replace(/^(.{2,40}?)\s+is\s+hiring\s*[:!–-]+\s*/i, "$1 | ").split(/\s*\|\s*/);
  if (parts.length < 2) parts = firstLine.split(/\s+(?:--|–|—)\s+/).length > 2 ? firstLine.split(/\s+(?:--|–|—)\s+/) : [];
  parts = parts.map((p) => clean(headline(p.replace(TEMPLATE, " ").replace(/^\[(.*)\]$/, "$1")))).filter(Boolean);
  if (parts.length < 2) return null;

  // The company comes first, unless somebody opens with the job
  const name = (s: string) => clean(s.replace(LINK, " ").replace(/\([^)]*\)?/g, " ").replace(/\bYC\s?['’]?\s?[WSFPX]?\d{2}\b/gi, " ").replace(/\s+/g, " "));
  const nameless = (s: string) => !s || BARE_LINK.test(s) === false && (s.length > 60 || s.split(" ").length > 7) || NO_NAME.test(s);
  const at = /\b(?:engineers?|developers?|designers?|scientists?|managers?|interns?)\b(?:,.*)?$/i.test(name(parts[0])) ? 1 : 0;
  const company = name(parts[at] ?? "");
  if (nameless(company) || NO_NAME.test(parts[at]) || (at && (isPlace(company) || MODE.test(company) || HOURS.test(company)))) return null;

  const roles: string[] = [];
  const places: string[] = [];
  const modes: string[] = [];
  const hours: string[] = [];
  let pay = parseSalary(null);
  parts.forEach((part, i) => {
    if (i === at) return;
    const links = part.replace(LINK, " ").trim();
    if (!links || BARE_LINK.test(part)) return;
    const money = parseSalary(part);
    if (money.min || money.max) {
      if (!pay.min && !pay.max) pay = money;
      if (roles.length || !isRole(withoutPay(part))) return;
    }
    const what = clean(links);
    if (HOURS.test(what) && !readTitle(what.replace(/\b(?:interns?|internships?)\b/gi, "")).work && !MODE.test(what)) hours.push(what);
    else if (MODE.test(what) && !roleFirst(what)) {
      // "On-site (NYC) Full-time" says two things
      const time = what.match(/\b(?:full|part)[- ]?time\b|\binterns?(?:hip)?\b/i)?.[0];
      if (time) hours.push(time);
      modes.push(clean(time ? what.replace(time, " ") : what));
    }
    else if (isRole(what) && !ASIDE.test(what.replace(/\([^)]*\)/g, ""))) roles.push(what);
    else if (isPlace(what.replace(/\([^)]*\)/g, "")) && !ASIDE.test(what.replace(/\([^)]*\)/g, ""))) places.push(what);
    else if (isRole(what)) roles.push(what);
    else if (i === at + 1 && !ASIDE.test(what) && what.split(" ").length < 8 && PERSON.test(what)) roles.push(what);
  });
  if (!roles.length && !places.length && !modes.length && !hours.length) return null;

  // A list of technologies after the job isn't another job
  const named = roles.filter((r, i) => !i || PERSON.test(r) || SEVERAL.test(r));
  const title = joined(roles.length ? named : rolesIn(rest)) || "Open roles";
  // "San Francisco, CA | ONSITE" → "San Francisco, CA (Onsite)"
  const plain = modes.length === 1 && places.length > 0 && ONLY_MODE.test(modes[0]);
  const location = calm(plain ? `${places.join("; ")} (${modes[0]})` : [...places, ...modes].join("; ")) || null;
  const mode = detectWorkMode(location ?? "") ?? detectWorkMode(parts.join(" | "));

  // The link in the headline is the company's; further down only one that carries its name
  const links = (t: string) => t.match(LINK) ?? [];
  const own = (u: string) => {
    const d = companyDomain(u, company);
    return d && domainFitsName(d, company) ? d : null;
  };
  const domain = links(firstLine).map((u) => companyDomain(u, company)).find(Boolean) ?? links(text).map(own).find(Boolean) ?? null;
  const posted = c.created_at ? new Date(c.created_at) : null;
  return {
    source: "hn",
    externalId: `hn:${c.id}`,
    url: `https://news.ycombinator.com/item?id=${c.id}`,
    title,
    company: company.slice(0, 80),
    companyDomain: domain,
    location,
    remote: mode === "remote",
    workMode: mode,
    description: text,
    salaryMin: pay.min,
    salaryMax: pay.max,
    currency: pay.currency,
    salaryPeriod: pay.period,
    postedAt: posted && !Number.isNaN(posted.getTime()) ? posted : null,
    employmentType: employmentOf(hours, title),
  };
}

/** As many as fit on a card, never half a word. */
function joined(roles: string[]): string {
  const list = roles.map((r) => clean(r.replace(/^(?:roles?|positions?|openings?|hiring)\s*:\s*/i, "")));
  const by = list.some((r) => r.includes(",")) ? "; " : ", ";
  let all = "";
  for (const r of list) {
    const more = all ? all + by + r : r;
    if (more.length > 140) break;
    all = more;
  }
  return all || (list[0] ?? "").slice(0, 140).replace(/(?<![\s,;])[\s,;]+[^\s,;]*$/, "");
}

/** "Software Engineer (remote)" is a job first, "Remote, engineers preferred" a place. */
function roleFirst(s: string): boolean {
  const at = s.search(MODE);
  return at > 0 && isRole(clean(s.slice(0, at).replace(/\($/, "")));
}

/** A headline without a job often lists them below. */
function rolesIn(lines: string[]): string[] {
  const found: string[] = [];
  for (const line of lines) {
    if (line.length > 300) continue;
    const l = clean(line.replace(/^[\s•*\d.)-]+/, "").replace(LINK, " ").replace(/\([^)]*(?:\d{3}|[$€£₹]|remote|hybrid|on-?site)[^)]*\)?/gi, " ").replace(/^(?:roles?|positions?|openings?|hiring(?: for)?|we['’]re hiring(?: for)?|open roles)\s*:\s*/i, ""));
    if (l.length < 4 || l.length > 80 || /[.!?]$/.test(line.trim()) || readTitle(l).work === null || !/^\p{Lu}/u.test(l) || l.split(" ").length > 9) continue;
    if (!/\b(?:engineers?|developers?|designers?|scientists?|managers?|leads?|architects?|interns?|analysts?|researchers?|head of|sre)\b/i.test(l)) continue;
    found.push(l.split(/\s+[-–—:]\s+|:\s+/)[0]);
    if (found.length === 3) break;
  }
  return found;
}

export async function fetchHnWhosHiring(): Promise<RawJob[]> {
  const search = await getJson<{ hits: { objectID: string; title: string }[] }>("https://hn.algolia.com/api/v1/search_by_date?tags=story,author_whoishiring&hitsPerPage=5");
  const thread = search.hits.find((h) => /who is hiring/i.test(h.title));
  if (!thread) throw new Error("Didn't find the thread with this month's jobs");
  const item = await getJson<HnItem>(`https://hn.algolia.com/api/v1/items/${thread.objectID}`);
  return (item.children ?? []).map(parseHnComment).filter((j): j is RawJob => j !== null);
}
