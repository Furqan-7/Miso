import { normalizeCompany, plainWords } from "./dedupe";
import { unaccented } from "./safeText";

export interface NewsItem {
  title: string;
  url?: string;
  date?: string;
}

const RAISED = /\bcloses?\s+(?:an?\s+|its\s+|(?:oversubscribed\s+))?(?:[$€£₹]|series|seed|pre-seed|round|funding|\d)/gi;
const BAD =
  /\b(lay[- ]?offs?|lay(?:s|ing)? off|laid off|job cuts?|cuts?|cutting|slash\w*|downsiz\w+|restructur\w+|hiring freeze|freez\w+|lawsuits?|sue[sd]?|suing|court|settle\w*|breach\w*|hack\w*|leak\w*|fraud\w*|scam\w*|scandal|probe[sd]?|investigat\w+|fined|fines|penalt\w+|bans?|banned|bankrupt\w*|insolven\w+|shut(?:s|ting)?[- ]?down|shutters?|clos(?:es|ing|ed|ure)|winds? down|winding down|recall\w*|outage|down round|loss(?:es)?|plung\w+|tumbl\w+|slump\w*|falls?|fell|drops?|dropped|sinks?|declin\w+|resign\w*|steps? down|stepping down|oust\w*|fired|fires|strikes?|protest\w*|backlash|critici\w+|accus\w+|alleg\w+|deaths?|dies|died|dead|killed|arrest\w*|charged|misconduct|harass\w+|delay\w*|cancel\w*|halts?|halted|warns?|warning|crisis|struggl\w+|defaults?|worst|fails?|failed|failure|problem\w*|controvers\w+|antitrust|boycott\w*)\b/i;
const GOOD =
  /\b(rais(?:es|ed|ing)|secur(?:es|ed)|series [a-h]|seed (?:round|funding)|funding|backed|launch\w*|unveil\w*|introduc\w+|releas\w+|announc\w+|expand\w*|expansion|opens?|opening|wins?|won|award\w*|named|ranked|acquir\w+|acquisition|partner\w*|integrat\w+|hits?|reach\w*|surpass\w*|cross\w*|milestone|record|grow\w*|growth|doubl\w+|tripl\w+|profitab\w+|ipo|goes public|hiring|appoint\w*|celebrat\w+)\b/i;

export type NewsTone = "good" | "bad" | "neutral";

/** Anything that could be bad news is treated as bad: congratulating someone on layoffs can't be undone. */
export function newsTone(title: string): NewsTone {
  const t = title.replace(RAISED, " raises ");
  if (BAD.test(t)) return "bad";
  return GOOD.test(t) ? "good" : "neutral";
}

const GENERIC = new Set(["company", "platform", "software", "service", "services", "startup", "business", "online", "helps", "tools", "teams", "with", "that", "your", "from", "their", "the", "and", "for", "build", "building", "simple", "modern", "people", "make", "makes", "world"]);
const words = (s: string) => s.toLowerCase().split(/[^\p{L}\d]+/u).filter((w) => w.length > 3 && !GENERIC.has(w));

/**
 * Is a headline about this company? The full name has to be in it, and a one-word name ("Linear",
 * "Notion") also needs something else in common with what the company does.
 */
export function newsIsAbout(title: string, company: { name: string; domain?: string | null; product?: string | null; description?: string | null; industry?: string | null }): boolean {
  const norm = (s: string) => ` ${plainWords(s.toLowerCase())} `;
  const headline = norm(title);
  if (company.domain && title.toLowerCase().includes(company.domain.toLowerCase())) return true;
  const name = normalizeCompany(company.name) || company.name;
  if (!headline.includes(norm(name))) return false;
  if (name.trim().includes(" ")) return true;
  const about = new Set(words(`${company.product ?? ""} ${company.description ?? ""} ${company.industry ?? ""}`));
  const own = norm(name).trim();
  return words(title).some((w) => w !== own && about.has(w));
}

/** Headlines that are safe to mention in an email: good news, and certainly about this company. */
export function usableNews(items: NewsItem[], company: Parameters<typeof newsIsAbout>[1]): NewsItem[] {
  return items.filter((n) => newsTone(n.title) === "good" && newsIsAbout(n.title, company));
}

const TROUBLE = /\b(lay[- ]?offs?|lay(?:s|ing)? off|laid off|job cuts?|cuts? (?:\d|jobs|staff|workforce)|hiring freeze|freez\w+ hiring|bankrupt\w*|insolven\w+|shut(?:s|ting)?[- ]?down|winds? down|winding down)\b/i;
// Words in Title Case Headlines that aren't part of a name
const BEFORE_NAME = /^(?:at|by|from|in|of|as|after|inside|why|how|and|startup|start-up|unicorn|firm|company|maker|giant|platform|fintech|edtech|saas|breaking|update|report|exclusive)$/i;
const AFTER_NAME = /^(?:lays?|laying|laid|layoffs?|cuts?|cutting|slashes|trims|sheds|axes|fires|sacks|job|jobs|staff|employees|to|is|has|will|and|in|on|as|after|amid|over|plans|announces|announced|confirms|begins|starts|faces|freezes|hiring|shuts?|shutting|winds?|winding|files|goes|says|ceo|reportedly|restructures|restructuring)$/i;

/** "Razorpay lays off 150" and "Layoffs at Razorpay" name the whole company. "Linear Technology lays off 150" isn't about Linear. */
function namesOnly(headline: string, company: string): boolean {
  const title = unaccented(headline);
  const name = (normalizeCompany(company) || company).trim();
  if (name.length < 2) return false;
  const pattern = name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/\s+/g, "\\s+");
  return [...title.matchAll(new RegExp(`(?<![\\p{L}\\d])${pattern}(?![\\p{L}\\d])`, "giu"))].some((m) => {
    const before = title.slice(0, m.index).match(/([\p{L}\d&'’-]+)\s+$/u)?.[1] ?? "";
    const after = title.slice(m.index + m[0].length).match(/^(?:['’]s)?\s+([\p{L}\d&'’-]+)/u)?.[1] ?? "";
    return (!/^\p{Lu}/u.test(before) || BEFORE_NAME.test(before)) && (!/^\p{Lu}/u.test(after) || AFTER_NAME.test(after));
  });
}

/**
 * Layoffs, a hiring freeze, closing down. Such a headline seldom says what the company does, so here the
 * name alone is enough. It only makes the user look twice, and they see the headline itself.
 */
export const isTrouble = (title: string, company: Parameters<typeof newsIsAbout>[1]): boolean => TROUBLE.test(title) && (newsIsAbout(title, company) || namesOnly(title, company.name));

/** "Series B round at Acme" is fine to celebrate; is there a reason not to write to them at all? */
export function troublingNews(items: NewsItem[], company: Parameters<typeof newsIsAbout>[1], now = new Date(), days = 120): NewsItem | null {
  const hit = items.find((n) => {
    const when = n.date ? new Date(n.date).getTime() : NaN;
    const recent = !Number.isFinite(when) || now.getTime() - when < days * 86400000;
    return recent && isTrouble(n.title, company);
  });
  return hit ?? null;
}
