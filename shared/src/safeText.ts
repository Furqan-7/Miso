/** Names and addresses come from web pages, extensions and other users: clean them before they reach an email. */

/** Soft hyphens, zero-width characters and direction marks come along from web pages. No search finds a word that holds one, and some make text read differently from what it says. Fixed spaces become plain ones. */
export const visible = (s: string) => s.replace(/[\u00ad\u200b\u200e\u200f\u202a-\u202e\u2060\u2066-\u2069\ufeff]/g, "").replace(/[\u00a0\u2007\u202f]/g, " ");

/**
 * Text from outside with several lines: single spaces, no more than one empty line in a row, at most `max` letters.
 * Thousands of blanks say nothing, but a search pattern can take minutes to get past them.
 */
export const tidyText = (s: string, max: number) =>
  visible(s.slice(0, max * 2))
    .replace(/\r\n?|[\v\f\u0085\u2028\u2029]/g, "\n")
    .replace(/[^\S\n]+/g, " ")
    .replace(/ ?\n ?/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim()
    .slice(0, max);

/** One line, no control characters. Everything that goes into an email header passes through this. */
export function singleLine(s: string, max = 200): string {
  return visible(s)
    .replace(/[\u0000-\u001f\u007f-\u009f\u2028\u2029]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, max)
    .trim();
}

/** "Jan 2024 to Jun 2024", and "Summer 2023" only once for something that began and ended then. */
export const fromTo = (start?: string | null, end?: string | null, between = " to ") => [...new Set([start, end].filter(Boolean))].join(between);

/** "Acme's", "Grist Labs'" */
export const possessive = (name: string) => (/s$/i.test(name) ? `${name}'` : `${name}'s`);

const NOT_A_GIVEN_NAME = /^(cto|ceo|coo|cpo|cfo|vp|svp|evp|md|phd|mba|msc|bsc|jr|sr|ii|iii|esq|founder|co-?founder|engineer|developer|manager|director|head|lead|recruiter|inc|llc)\.?$/i;

/** A person's name that is safe to show, greet with and put in a To header. Null when it isn't a name. */
export function cleanPersonName(raw: string): string | null {
  if (/@|https?:|www\./i.test(raw)) return null;
  let s = singleLine(raw, 200).replace(/<\/?[a-z][^>]*>/gi, " ").replace(/\([^)]*\)|\[[^\]]*\]/g, " ").replace(/[<>"“”\\;:|{}]+/g, " ").replace(/\s+/g, " ").trim();
  const [before, after] = s.split(/\s*,\s*/);
  if (after !== undefined) {
    // "Doe, Jane" → "Jane Doe"; "José Núñez, CTO" → "José Núñez"
    const swap = !/\s/.test(before) && /^\p{Lu}[\p{L}'’-]+$/u.test(after) && !NOT_A_GIVEN_NAME.test(after);
    s = swap ? `${after} ${before}` : before;
  }
  s = s.slice(0, 100).trim();
  return (s.match(/\p{L}/gu) ?? []).length >= 2 ? s : null;
}

/** Strict on purpose: an address we can't be sure about is better held than sent. */
export function isValidEmailAddress(s: string): boolean {
  if (s.length > 254 || s.includes("..")) return false;
  const m = s.match(/^([a-z0-9.!#$%&'*+/=?^_`{|}~-]+)@((?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)$/i);
  if (!m) return false;
  return m[1].length <= 64 && !m[1].startsWith(".") && !m[1].endsWith(".") && /[a-z]/i.test(m[2].split(".").pop()!);
}

const PLAIN: Record<string, string> = { ł: "l", Ł: "L", ø: "o", Ø: "O", ß: "ss", đ: "d", Đ: "D", ı: "i" };
/** "São Paulo" → "Sao Paulo", "Wrocław" → "Wroclaw". For comparing, never for showing. */
export const unaccented = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").normalize("NFC").replace(/[łŁøØßđĐı]/g, (c) => PLAIN[c]);

const fold = (s: string) => unaccented(s).toLowerCase().replace(/[^\p{L}\s-]/gu, "").trim();
const HONORIFIC = /^(dr|mr|mrs|ms|miss|prof|professor|sir|madam)\.?\s+/i;

/** First name to greet with, or null when all we have is an initial ("J. Doe"). */
export function greetingName(fullName: string): string | null {
  const clean = cleanPersonName(fullName);
  if (!clean) return null;
  const first = clean.replace(HONORIFIC, "").split(" ")[0]?.replace(/[.,]+$/, "") ?? "";
  if (first.replace(/[^\p{L}]/gu, "").length < 2) return null;
  // "JANE" or "jane" → "Jane"; "DeShawn" and "Anne-Marie" stay as written
  const oneCase = first === first.toUpperCase() || first === first.toLowerCase();
  return oneCase ? first.toLowerCase().replace(/(^|[-'’])\p{L}/gu, (m) => m.toUpperCase()) : first;
}

/** The name an email greets ("Hi Sam," → "Sam"), or null when it doesn't open with a greeting. */
export function greetedName(body: string): string | null {
  const line = body.split("\n").map((l) => l.trim()).find(Boolean) ?? "";
  return singleLine(line).match(/^(?:hi|hey|hello|dear|good (?:morning|afternoon|evening))\s+([^,!:;\n—–]{1,60}?)\s*(?:[,!:;—–]|\.?$)/iu)?.[1]?.trim() ?? null;
}

const ANYONE = /^(there|all|team|everyone|folks|both|sir or madam|hiring (team|manager)|recruit(er|ing team))$|\bteam$/i;

/** Does the greeting fit the person this goes to? "none" = no greeting or a general one. */
export function greetingMatches(body: string, contactName: string): "match" | "mismatch" | "none" {
  const greeted = greetedName(body);
  if (!greeted || ANYONE.test(greeted)) return "none";
  const g = fold(greeted.replace(HONORIFIC, "")).split(/\s+/).filter(Boolean);
  const c = fold(contactName.replace(HONORIFIC, "")).split(/\s+/).filter(Boolean);
  if (!g.length || !c.length) return "none";
  // Any shared name counts, and so do short forms: "Sam" for "Samuel"
  const same = (a: string, b: string) => a === b || (Math.min(a.length, b.length) >= 3 && (a.startsWith(b) || b.startsWith(a)));
  return g.some((x) => c.some((y) => same(x, y))) ? "match" : "mismatch";
}
