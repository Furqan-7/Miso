import { COUNTRIES, REGIONS } from "./countries";
import { unaccented } from "./safeText";
import type { JobForMatching, Preferences, WorkMode } from "./types";

// ---- Where the work happens

/** "In person, not remote" says the opposite of "remote". */
const NOT_REMOTE = /\b(?:not|no|non|never|isn['’]t|aren['’]t|can['’]t|cannot|unable)[\s-]+(?:(?:a|an|be|is|to|for|as|fully|currently|available|open|offer(?:ed|ing)?|support(?:ed|ing)?|consider(?:ed|ing)?|accept(?:ed|ing)?|done|eligible)\s+){0,4}remote(?:ly)?\b|\bremote(?:\s+(?:work|option|candidate|applicant|application)s?)?\s+(?:is|are|will|can)\s?(?:not|n['’]t)\b|\bremote\s*[:=]\s*no\b/gi;
/** "Some remote", "2 days remote", "hybrid (remote/office)": only part of the week at home. */
const PARTLY_REMOTE = /\b(?:part|partly|partially|partial|semi|some|occasional(?:ly)?|mostly|limited|potentially|possibly|hybrid)[\s-]+remote(?:ly)?\b|\bhybrid\s*\([^)]*\bremote\b[^)]*\)|\bremote(?:ly)?[\s-]+(?:most|some|part)\b|\bremote(?:ly)?\b[^,;|()]{0,30}\bexceptional\b|\bremote(?:ly)?\s+\d\s*(?:(?:-|–|to)\s*\d\s*)?(?:x|days?)\b|\b\d\s*(?:(?:-|–|to)\s*\d\s*)?days?\s*(?:\/|a|per)?\s*(?:week\s*)?(?:remote(?:ly)?|from home|wfh)\b/gi;
const REMOTE = /\b(?:remote(?:ly)?|anywhere|work from home|wfh|fully distributed)\b|(?:^|[;,|(/])\s*(?:worldwide|global|distributed)\s*(?:$|[;,|)/])/i;
/** "Hybrid cloud engineer" says nothing about the office. */
const HYBRID = /\bhybrid\b(?![\s-]+(?:cloud|apps?|mobile|search|infrastructure|integration|it|vehicles?|data|ai|workloads?|retrieval|electric|rocket|aircraft)\b)/i;
const ONSITE = /\b(?:on[- ]?site|in[- ](?:the[- ])?office|in[- ]person|office[- ]based)\b/i;

/** Work mode from a short line: a location or a title. A whole description needs `workModeFromText`. */
export function detectWorkMode(line: string): WorkMode | null {
  const t = line.replace(NOT_REMOTE, " onsite ").replace(PARTLY_REMOTE, " hybrid ");
  return REMOTE.test(t) ? "remote" : HYBRID.test(t) ? "hybrid" : ONSITE.test(t) ? "onsite" : null;
}

const JOB = "(?:role|position|job|opportunity|internship)s?";
/** After "remote", so "this role is key to remote monitoring" doesn't count. */
const ENDS = "(?=\\s*(?:[.,;:)(!/•–-]|$|(?:within|in|from|across|and|or|but|with|anywhere|if|for|only|based|applicants?|candidates?)\\b))";
/** What a description says about the job itself, clearest first. */
const MODE_TEXT: [WorkMode, RegExp][] = [
  ["remote", /#LI-Remote\b/i],
  ["hybrid", /#LI-Hybrid\b/i],
  ["onsite", /#LI-On-?site\b/i],
  ["remote", new RegExp(`\\b(?:fully |100% |entirely |completely )?remote ${JOB}\\b|\\b${JOB}\\b[^.\\n]{0,50}\\b(?:is|are|can be|may be|will be|also)\\b[^.\\n]{0,70}?(?<!\\b(?:our|their|your|of|managing|supporting|leading) )\\bremote(?:ly)?${ENDS}`, "i")],
  ["remote", /(?:^|\n)[^\S\n]*(?:[-•*][^\S\n]*)?(?:fully |100% )?remote[^\S\n]*(?:$|\n)|\blocation\s*:[^.\n]{0,40}\bremote\b|\bremote work\b[^.\n]{0,40}\b(?:is|are)\b[^.\n]{0,20}\b(?:supported|possible|available|welcome|an option|ok(?:ay)?|fine)\b/i],
  ["onsite", /\b(?:5|five)\b(?:\s*\(5\))?\s*days?\b[^.\n]{0,12}\bweek\b[^.\n]{0,30}\b(?:office|on-?site|in[- ]person)\b|\b(?:office|on-?site|in[- ]person)\b[^.\n]{0,40}\b(?:5|five)\b(?:\s*\(5\))?\s*days?\b[^.\n]{0,12}\bweek\b/i],
  ["hybrid", new RegExp(`\\bhybrid(?:,? (?:in-office|office|remote))? (?:${JOB}|work(?:ing|place)?|schedule|basis|policy)\\b|\\b(?:2|3|4|two|three|four)\\b[^.\\n]{0,24}\\bdays?\\b[^.\\n]{0,24}\\bweek\\b[^.\\n]{0,40}\\b(?:office|on-?site|in[- ]person|hub|HQ)\\b|\\b(?:office|on-?site|in[- ]person|hub|HQ)\\b[^.\\n]{0,70}\\b(?:2|3|4|two|three|four)\\b[^.\\n]{0,8}(?:\\bdays?\\b|x\\b)[^.\\n]{0,12}\\bweek\\b|\\boffices?\\b[^.\\n]{0,30}\\b\\d{2}% of (?:the|your) time\\b`, "i")],
  ["onsite", new RegExp(`\\b(?:on[- ]?site|in[- ]office|in[- ]person|office-based) ${JOB}\\b|\\b${JOB}\\b[^.\\n]{0,20}\\b(?:is|will be|requires)\\b[^.\\n]{0,24}\\b(?:on[- ]?site|in[- ](?:the[- ])?office|in[- ]person)\\b(?!\\s+(?:interview|meeting|onboarding|event|visit)s?)`, "i")],
  ["remote", /\b(?:remote[- ]first|all[- ]remote|fully[- ]remote|fully[- ]distributed)\b[^.\n]{0,30}\b(?:company|team|organi[sz]ation|startup)\b|\bwork(?:ing)? (?:fully )?remotely (?:from|in|within)\b/i],
];

/**
 * Work mode from a description. Only statements about the job count: "distributed systems", "customers anywhere in
 * the world" or a "work from home budget" say nothing about where this job is done. Null when it isn't said.
 */
export function workModeFromText(text: string): WorkMode | null {
  const not = text.search(NOT_REMOTE) >= 0;
  const found = MODE_TEXT.find(([mode, re]) => !(not && mode === "remote") && re.test(text));
  return found?.[0] ?? (not ? "onsite" : null);
}

type JobPlace = Pick<JobForMatching, "title" | "description" | "location" | "remote" | "workMode">;

/** The source's own word first, then the location line, the title, and last the description. */
export function workModeOf(job: JobPlace): WorkMode | null {
  if (job.workMode) return job.workMode;
  if (job.remote) return "remote";
  return detectWorkMode(job.location ?? "") ?? detectWorkMode(job.title) ?? workModeFromText(job.description ?? "");
}

// ---- Which places a text names

export type CountryCode = string;
export const COUNTRY_LIST = Object.entries(COUNTRIES).map(([code, c]) => ({ code, name: c.name.replace(/^the /, "") })).sort((a, b) => a.name.localeCompare(b.name));
export const countryName = (code: string) => COUNTRIES[code]?.name ?? code;

export interface Places {
  codes: Set<string>;
  names: string[];
}

const remembered = new Map<string, Places>();

/** Countries (and regions) named in a text. `cities: true` also counts "Berlin" as Germany and "Ohio" as the US. */
export function placesIn(text: string | null | undefined, opts: { cities?: boolean } = {}): Places {
  if (!text) return { codes: new Set(), names: [] };
  // The same places come up for thousands of jobs, and this tries every country
  const key = `${opts.cities ? "+" : "-"}${text}`;
  let found = text.length < 200 ? remembered.get(key) : undefined;
  if (!found) {
    found = { codes: new Set(), names: [] };
    for (const [code, c] of Object.entries(COUNTRIES)) {
      if (c.re.test(text) || (opts.cities && [c.cities, c.states, c.codes].some((re) => re?.test(text)))) {
        found.codes.add(code);
        found.names.push(c.name);
      }
    }
    for (const r of REGIONS) {
      if (!r.re.test(text)) continue;
      for (const c of r.countries) found.codes.add(c);
      if (!found.names.includes(r.name)) found.names.push(r.name);
    }
    if (text.length < 200) {
      if (remembered.size > 5000) remembered.clear();
      remembered.set(key, found);
    }
  }
  return { codes: new Set(found.codes), names: [...found.names] };
}

const PLACE_NAMES = [...Object.values(COUNTRIES).flatMap((c) => [c.re, c.cities, c.states]), ...REGIONS.map((r) => r.re)].flatMap((re) => (re ? [new RegExp(re.source, `g${re.flags.replace("g", "")}`)] : []));
/** Nothing but places: "London", "Japan, Singapore", "US West". Not "US Government". */
export function onlyPlaces(text: string): boolean {
  if (!placesIn(text, { cities: true }).codes.size) return false;
  const rest = PLACE_NAMES.reduce((t, re) => t.replace(re, " "), text);
  return !/\p{L}/u.test(rest.replace(/\b(?:and|or|the|remote|market|region|area|greater|metro|city|north|south|east|west|central)\b/gi, " "));
}

const WORLDWIDE = /\b(worldwide|anywhere|global(ly)?|international(ly)?|any (country|location|time ?zone)|fully distributed|all over the world)\b/i;
/** "US / EU time zones" is about hours, not about who may apply. */
const ZONES = /(?:\b(?:north(?:ern)?|south(?:ern)?|east(?:ern)?|west(?:ern)?|central|pacific|mountain|atlantic|coast|latin|the|US|USA|UK|EU|united states|europe(?:an)?|americas?|americans?|canad(?:a|ian)|asian?|africa|india(?:n)?|australia(?:n)?|apac|emea|amer|latam|(?!(?:and|or|to)\b)[A-Z]{2,4}|(?:UTC|GMT)\s?[+-]?\d*)\b[\s/&+-]*(?:(?:and|or|to|through)\b\s*)?){1,8}(?:based |friendly |compatible |aligned )?(?:time[- ]?zones?(?: overlap)?|working hours|business hours|overlap|hours|time|TZs?)\b/gi;
/** People whose day overlaps enough: "European time zones" includes Lagos and Istanbul. */
const SAME_DAY = ["the Americas", "EMEA", "Asia-Pacific"].map((name) => REGIONS.find((r) => r.name === name)!.countries);
const CITY_STATES = ["SG", "HK", "LU"];
/** Words that aren't a town, so "Home based, Poland" isn't an address. */
const NOT_A_TOWN = /\b(?:remote|hybrid|on-?site|office|hq|headquarters|home|based|flexible|field|full-?time|part-?time|contract|only|multiple|various|other|travel|global|first|friendly|within|must|or|and|time)\b|^(?:n\/?a|tbd|location|any)$/i;

interface Line {
  /** Where people have to be: places named on their own ("Remote, India"), not as part of an office address. */
  limit: Places;
  /** Countries that limit names one by one, regions left out. */
  countries: Set<string>;
  /** Everything named, offices included. */
  all: Places;
  /** Everything named one by one, regions left out. */
  spots: Set<string>;
  zones: Places;
  /** "Worldwide except the US". */
  except: Places;
  open: boolean;
}

const none = (): Places => ({ codes: new Set(), names: [] });
const add = (to: Places, from: Places) => {
  for (const c of from.codes) to.codes.add(c);
  for (const n of from.names) if (!to.names.includes(n)) to.names.push(n);
};

const plainCodes = (text: string) => text.replace(/\bU\.\s?S\.(?:\s?A\.)?/g, "US").replace(/\bU\.\s?K\./g, "UK").replace(/\bD\.\s?C\b\.?/g, "DC");

/** Reads a location line. "Remote, India" is a limit; "Athens, Greece or Remote" only says where the office is. */
function readLine(raw: string): Line {
  const zones = none();
  const wished = none();
  const except = none();
  const line = plainCodes(raw)
    .replace(/\b(?:outside(?:\s+of)?|except(?:\s+for|\s+in)?|excluding|excl\.?|other\s+than)\s+([^;|()]+)/gi, (_, w: string) => (add(except, placesIn(w)), " "))
    .replace(ZONES, (z) => (add(zones, placesIn(z)), " "))
    .replace(/[^;|()]*\bprefer(?:red|ably|ence)?\b[^;|()]*/gi, (w) => (add(wished, placesIn(w, { cities: true })), " "))
    .replace(/\bwashington,\s*DC\b/gi, "Washington DC")
    .replace(/\bCA\s*-\s*(?=(?:Toronto|Vancouver|Montr[eé]al|Ottawa|Calgary|Remote)\b)/g, "Canada-")
    .replace(/(\S)-\s*(remote)\b(?!-)/gi, "$1 $2") // "US-Remote" is one thing: remote, in the US
    .replace(/\b(remote)-(?=[A-Z])/gi, "$1 ")
    .replace(/\b([A-Z]{2,3})\s*-\s*(?=[A-Z])(?!Based|Only|First|Friendly|Preferred)/g, "$1, "); // "MX- Mexico City"
  const all = placesIn(line, { cities: true });
  const open = WORLDWIDE.test(line.replace(/\banywhere\s+(?:with)?in\s+(?!the (?:world|globe))/gi, " "));

  const limit = none();
  const countries = new Set<string>();
  const spots = new Set<string>();
  const states = none();
  const cityStates: { code: string; sure: boolean }[] = [];
  let offices = false;
  for (const group of line.split(/[;|/•·\n]|\s&\s|\b(?:or|and)\b/i)) {
    const bits = group.split(/(\s*[,()[\]]\s*|\s+[-–—]\s+|\s*:\s+)/);
    const atoms: { text: string; after: string; country: string[]; places: string[]; city: boolean; remote: boolean }[] = [];
    let sep = "";
    bits.forEach((bit, i) => {
      if (i % 2) sep = sep.trim() || bit.trim();
      const text = bit.trim();
      if (i % 2 || !text) return;
      const own = placesIn(text);
      // State codes are written after a comma, and that comma is gone here
      const near = placesIn(/^[A-Z]{2,3}$/.test(text) ? `${atoms.at(-1)?.text ?? "x"}, ${text}` : text, { cities: true });
      const city = [...near.codes].some((c) => COUNTRIES[c].cities?.test(text)) || /^(?:SF|SSF|NYC|NY)\b/.test(text);
      atoms.push({ text, after: sep, country: [...own.codes], places: [...near.codes], city, remote: /\bremote\b/i.test(text) });
      sep = "";
    });
    const cities = new Set(atoms.filter((a) => a.city).map((a) => a.text.toLowerCase()));
    let town: string[] | null = null; // the countries of the town just named; empty = a town we don't know
    atoms.forEach((a, i) => {
      const prev = atoms[i - 1];
      const next = atoms[i + 1];
      const region = REGIONS.filter((r) => r.re.test(a.text));
      if (!region.length) for (const c of a.places) spots.add(c);
      if (region.length) {
        add(limit, placesIn(a.text));
        for (const r of region) if (!limit.names.includes(r.name)) limit.names.push(r.name);
        town = null;
      } else if (a.country.length) {
        const code = a.country[0];
        const afterRemote = a.remote || Boolean(prev?.remote);
        const listed = cities.size > 1 || atoms.filter((b) => b.country.includes(code)).length > 1;
        const inAddress =
          !afterRemote &&
          (a.city ||
            (!listed && town !== null && (!town.length || town.includes(code))) ||
            (next && !next.country.length && next.places.includes(code) && /^[,–—-]$/.test(next.after)));
        if (CITY_STATES.includes(code)) cityStates.push({ code, sure: afterRemote });
        else if (inAddress) offices = true;
        else {
          for (const c of a.country) countries.add(c);
          add(limit, placesIn(a.text));
        }
        town = null;
      } else if (a.places.length) {
        if (a.city || town) {
          offices = true;
          town = a.places;
        } else add(states, { codes: new Set(a.places), names: a.places.map(countryName) });
      } else town = !a.remote && !NOT_A_TOWN.test(a.text) && /^\p{Lu}/u.test(a.text) ? [] : null;
    });
  }
  // Singapore next to San Francisco is an office; on its own, or after "Remote", it's the country
  for (const s of cityStates) {
    if (!s.sure && offices && !limit.codes.size) continue;
    countries.add(s.code);
    add(limit, { codes: new Set([s.code]), names: [countryName(s.code)] });
  }
  // "Remote, California" says where you have to live
  if (!limit.codes.size && !offices && states.codes.size) {
    add(limit, states);
    for (const c of states.codes) countries.add(c);
  }
  if (limit.codes.size) {
    add(limit, all);
    // "USA, Canada, USA time zones": the hours are one more way in
    for (const c of sameDay(zones)) limit.codes.add(c);
    for (const c of except.codes) limit.codes.delete(c);
  }
  add(all, wished);
  return { limit, countries, all, spots, zones, except, open };
}

const sameDay = (zones: Places) => SAME_DAY.filter((r) => r.some((c) => zones.codes.has(c))).flat();

// ---- Who may apply

const COUNTRY_WORD = "(?:US|USA|UK|EU|Canada|India|Europe|United States|United Kingdom|Germany|Australia)";
const LIVES = "(?:based|located|residing|reside|living|live)";

/** Citizens, and for work under export rules also "US persons": citizens, green card holders and refugees. */
const US_PERSON = "(?:US|USA|U\\.S\\.)\\s+(?:[Cc]itizens?(?:hip)?|CITIZENS?(?:HIP)?|[Pp]ersons?)";

/** Phrases in a description that say where people have to be, with the place they name. */
const LIMITS: { kind: "must" | "says" | "citizen"; re: RegExp }[] = [
  { kind: "must", re: new RegExp(`\\b(?:must|needs? to|ha(?:ve|s) to|required to|requires (?:candidates|applicants|people|you) to)\\s+(?:currently\\s+|already\\s+)?(?:be\\s+)?${LIVES}\\s+(?:\\w+\\s+){0,2}?in\\s+([^.;\\n]{2,90})`, "gi") },
  { kind: "must", re: new RegExp(`\\b(?:only|exclusively)\\s+(?:(?:open|available|hiring|hire|considering)\\s+)?(?:(?:to|for|from)\\s+)?(?:(?:candidates|applicants|residents|people|employees)\\s+)?(?:who are\\s+)?(?:${LIVES}\\s+)?(?:in|from|within)\\s+([^.;\\n]{2,90})`, "gi") },
  { kind: "must", re: /\b(?:legally\s+)?(?:authori[sz]ed|eligible|legal right|full working rights|working rights|right)\s+to\s+work\s+(?:lawfully\s+|legally\s+)?in\s+([^.;\n]{2,70})/gi },
  { kind: "must", re: /\b(?:must|need(?:s)? to|required to)\b[^.;\n]{0,50}\b(?:work (?:authori[sz]ation|permit|visa|rights?))\s+(?:in|for)\s+([^.;\n]{2,70})/gi },
  { kind: "must", re: new RegExp(`\\b(${COUNTRY_WORD}(?:\\s?(?:/|or|and|,)\\s?${COUNTRY_WORD}){0,8})[- ](?:only|based only|residents? only|citizens? only)\\b`, "g") },
  { kind: "says", re: new RegExp(`\\b(?:candidates?|applicants?|fellows)\\s+(?:must\\s+)?(?:be\\s+)?(?:who are\\s+)?(?:currently\\s+)?${LIVES}\\s+(?:only\\s+)?(?:anywhere\\s+)?(?:with)?in\\s+([^.;\\n]{2,90})`, "gi") },
  { kind: "says", re: new RegExp(`\\b(?:open|limited|restricted)\\s+(?:only\\s+)?to\\s+(?:remote\\s+)?(?:candidates|applicants|residents|people|those|individuals)\\s+(?:who are\\s+|who\\s+|currently\\s+)*(?:${LIVES}\\s+)?(?:anywhere\\s+)?(?:in|from|within|of|across)\\s+([^.;\\n]{2,90})`, "gi") },
  { kind: "says", re: /\b(?:role|position|job|internship)\s+(?:is|will be|can be|must be)\s+(?:[\w%-]+,?\s+){0,6}?(?:based|located)\s+(?:out\s+of|(?:either\s+|anywhere\s+)*(?:with)?in)\s+([^.;\n]{2,90})/gi },
  { kind: "says", re: /\bthis\s+is\s+an?\s+(?:[\w%-]+,?\s+){0,7}?(?:role|position|job|internship)\s+(?:that\s+(?:is|will\s+be)\s+)?(?:based|located)\s+(?:out\s+of|(?:either\s+|anywhere\s+)*(?:with)?in)\s+([^.;\n]{2,90})/gi },
  { kind: "says", re: /\bremote(?:ly)?\s+(?:(?:applicants|candidates|fellows|employees)\s+)?(?:(?:from\s+)?anywhere\s+)?(?:with)?in\s+([^.;\n]{2,70})/gi },
  { kind: "says", re: /\b(?:work|working|live|living|reside|residing|based|located|hire|hiring|remote|remotely|held|candidates|applicants|people)\b[^.;\n]{0,24}\banywhere\s+(?:with)?in\s+([^.;\n]{2,70})/gi },
  { kind: "says", re: /\b(?:able to|can|only)\s+(?:only\s+)?(?:hire|employ)\s+(?:\w+\s+){0,4}?(?:in|from|within)\s+([^.;\n]{2,90})/gi },
  { kind: "says", re: /\b[Rr](?:emote|EMOTE)\s*\(([^)\n]{2,90})\)/g },
  { kind: "says", re: new RegExp(`\\b[Rr](?:emote|EMOTE)\\s*[-–,]\\s*(${COUNTRY_WORD})\\b`, "g") },
  { kind: "says", re: new RegExp(`\\b(${COUNTRY_WORD})[- ]based\\s+(?:candidates?|applicants?|residents|people)\\b`, "g") },
  { kind: "says", re: new RegExp(`\\b(?:role|position|job) is (${COUNTRY_WORD})[- ]based\\b`, "g") },
  { kind: "citizen", re: new RegExp(`\\b(${US_PERSON})\\b[^.\\n]{0,40}\\b(?:[Rr]equired|[Oo]nly|[Mm]ust|[Ee]ssential|[Mm]andatory)\\b`, "g") },
  { kind: "citizen", re: new RegExp(`\\b(?:[Mm]ust|[Rr]equired|[Rr]equires|[Rr]equirements?)\\b[^.\\n]{0,40}\\b(${US_PERSON})\\b`, "g") },
  // On a line of its own, or opening one: "• US citizenship", "| US citizens", "• Are a US person."
  { kind: "citizen", re: new RegExp(`(?:^|[|\\n•])[ \\t-]*(?:(?:[Aa]re|[Bb]e)\\s+an?\\s+)?(${US_PERSON})[ \\t]*(?=$|[|\\n•.;(])`, "g") },
];
/** "Based outside the US" shuts one country out; "we can't hire outside the US" shuts out all the others. */
const OUTSIDE = /\b(?:based|located|living|live|residing|reside|hire|hiring|candidates|applicants|people|remote(?:ly)?)\s+outside(?:\s+of)?\s+((?:the\s+)?[A-Z][^.;,)\n]{1,40})/g;
const ABOUT_JOB = /\b(candidates?|applicants?|you|role|position|job|hire|hiring|looking for|seeking|open to|remote)\b/i;
const NEGATED = /\b(not|unable|cannot|can['’]?t|won['’]?t|don['’]?t|isn['’]?t|aren['’]?t|no)\b/i;
/** "You don't need to be based in the US" is the opposite of a limit. */
const LIFTED = /\b(don['’]?t|do not|not|no|never|needn['’]?t)\s+(?:\w+\s+)?$/i;
/** A place named to explain the pay, a condition or a wish isn't a limit. */
const ABOUT_PAY = /\b(salary|salaries|pay|paid|compensation|wages?|base range|ote|on[- ]target|remuneration|rate|benefits?|insurance|perks?)\b/i;
const CONDITION = /^\W*(?:if|when|where|for)\b(?! this\b| the (?:role|position|job)\b)|\b(?:if you|for (?:any |all |our )?(?:candidates|applicants|employees|those|people|residents))\b/i;
const WISHED = /\b(prefer(?:red|ence|ably|ences)?|ideal(?:ly)?|bonus|plus|nice to have)\b/i;
const WISHED_AFTER = /^[^,;(]{0,40}\b(?:preferred|a plus|ideal|desirable|encouraged)\b/i;

/** The part of the sentence that still names the place: "Dublin, with travel across EMEA" is about Dublin. */
function clause(text: string): string {
  const parts = text.split(/(\s*[,(]?\s*\b(?:with|to|who|where|while|covers?|covering|supporting|reporting|serving|leading|but|that|which|if|when|because|given|as|at least)\b|,?\s+and\s+(?!the\b)(?=[a-z]))/);
  let out = "";
  for (let i = 0; i < parts.length; i += 2) {
    out += (i ? parts[i - 1] : "") + parts[i];
    if (placesIn(out, { cities: true }).codes.size) break;
  }
  return out;
}

const NO_SPONSOR = /\b(no|not|unable to|cannot|can['’]t|don['’]t|do not|won['’]t|will not|without)\b[^.\n]{0,50}\bsponsor(s|ship|ing)?\b|\bsponsorship\b[^.\n]{0,12}\b(?:is|are|can|will)\s?(?:not|n['’]t)\b(?! guaranteed)|\bsponsorship\s*(?:is\s+)?(?:unavailable|[:=-]\s*no)\b/i;
const SPONSORS = /\b(visa sponsorship (is )?(available|offered|provided)|we (can |do |will |are able to )?sponsor|(offer|provide)s? (visa )?sponsorship|sponsors? (work )?visas?)\b/i;

/** Names of the same city. */
export const CITY_ALIASES: string[][] = [["bangalore", "bengaluru"], ["gurgaon", "gurugram"], ["mumbai", "bombay"], ["delhi", "new delhi", "ncr"], ["chennai", "madras"], ["kolkata", "calcutta"], ["trivandrum", "thiruvananthapuram"], ["new york", "nyc", "brooklyn", "manhattan"], ["san francisco", "sf", "bay area"], ["munich", "munchen"], ["cologne", "koln"], ["copenhagen", "kobenhavn"], ["warsaw", "warszawa"], ["prague", "praha"], ["vienna", "wien"]];

/** "Bengaluru, India" is in Bangalore too. */
export function cityMatches(city: string, location: string): boolean {
  const c = unaccented(city).trim().toLowerCase();
  if (!c) return false;
  const names = CITY_ALIASES.find((g) => g.includes(c)) ?? [c];
  return names.some((n) => new RegExp(`(^|[^\\p{L}])${n.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?![\\p{L}])`, "iu").test(unaccented(location)));
}

export interface JobAccess {
  /** Countries that can apply; null = no limit found. */
  countries: Set<string> | null;
  label: string | null;
  sponsors: boolean | null; // null = not mentioned
  /** Remote without a stated limit, but every place named is in these countries. */
  offices: Places | null;
  /** The hours they ask for ("US time zones"). */
  zones: Places;
  /** Countries left out by name ("anywhere except the US"). */
  except: Places;
}

const label = (names: string[]) => [...new Set(names)].slice(0, 3).join(", ");

/** Who a job is open to, from its location line and the rules in its description. */
export function jobAccess(job: JobPlace): JobAccess {
  const desc = plainCodes(job.description ?? "");
  const sponsors = NO_SPONSOR.test(desc) ? false : SPONSORS.test(desc) ? true : null;
  const line = readLine(job.location ?? "");
  // When only the description says "remote", the place in the location line is still where people have to be
  const remote = workModeOf(job) === "remote" && (Boolean(job.remote) || !line.all.codes.size || [job.location ?? "", job.title].some((t) => detectWorkMode(t) === "remote"));

  const named = none();
  const hours = none(); // "based in European time zones"
  const citizens = none();
  const mentioned = none(); // cities a remote job is "based in"
  const except = line.except;
  let also = false;
  let open = line.open;
  const startOf = (at: number) => Math.max(0, ...[". ", "! ", "? ", "\n", ";", "|"].map((s) => desc.lastIndexOf(s, at - 1) + 1));
  for (const m of desc.matchAll(OUTSIDE)) {
    const sentence = desc.slice(startOf(m.index)).split(/[.!?](?:\s|$)|[\n;|]/)[0];
    const before = desc.slice(startOf(m.index), m.index);
    if (!ABOUT_JOB.test(sentence) || CONDITION.test(before) || ABOUT_PAY.test(sentence)) continue;
    add(NEGATED.test(sentence) ? named : except, placesIn(m[1]));
  }
  for (const { kind, re } of LIMITS) {
    for (const m of desc.matchAll(re)) {
      const before = desc.slice(startOf(m.index), m.index);
      if (LIFTED.test(before.slice(-24))) continue;
      if (kind === "citizen") {
        if (!NEGATED.test(m[0])) add(citizens, placesIn(m[1])); // "US citizenship is not required"
        continue;
      }
      if (ABOUT_PAY.test(before)) continue;
      if (CONDITION.test(`${before}${m[0].split(/\s/)[0]}`) && (kind === "says" || /\b(?:in|from)\b/i.test(before))) continue;
      if (kind === "says" && (WISHED.test(before) || WISHED_AFTER.test(m[1]))) continue;
      if (/^the (?:world|globe)\b/i.test(m[1])) continue;
      const place = readLine(clause(m[1]));
      if (place.open) open = true;
      add(except, place.except);
      // "Based in European time zones" says where people live; "Remote (EU time zone)" only asks for the hours
      if (place.zones.codes.size && remote) add(/^remote\s*\(/i.test(m[0]) ? line.zones : hours, place.zones);
      if (!place.all.codes.size) continue;
      if (/\balso\b/i.test(before)) also = true;
      // "Based in San Francisco" is where a remote job's office is, "based in Europe" is where you have to be
      add(remote && kind === "says" && !place.limit.codes.size ? mentioned : named, place.all);
    }
  }
  const base = { sponsors, offices: null, zones: line.zones, except };

  // Rules spelled out in the text win over the location line, but never shut out a country the line names itself
  if (citizens.codes.size) return { ...base, countries: citizens.codes, label: label(citizens.names) };
  if (remote && open) return { ...base, countries: null, label: null };
  if (named.codes.size || hours.codes.size) {
    const limit: Places = { codes: new Set(named.codes), names: [...named.names] };
    if (hours.codes.size) add(limit, { codes: new Set(sameDay(hours)), names: hours.names.map((n) => `${n.replace(/^the /, "")} time zones`) });
    if (also) add(limit, line.all);
    else if (!named.codes.size) add(limit, line.limit);
    const extra = [...(remote ? line.countries : line.spots)].filter((c) => !limit.codes.has(c));
    add(limit, { codes: new Set(extra), names: extra.map(countryName) });
    return { ...base, countries: limit.codes, label: label(limit.names) };
  }
  if (!remote) return { ...base, countries: line.all.codes.size ? line.all.codes : null, label: line.all.names.length ? label(line.all.names) : null };
  if (/\b(?:work|working|hire|hiring|based|live|remote|remotely)\s+(?:people\s+)?(?:from\s+)?anywhere in the (?:world|globe)\b/i.test(desc)) return { ...base, countries: null, label: null };
  if (line.limit.codes.size) return { ...base, countries: line.limit.codes, label: label(line.limit.names) };
  const title = readLine(plainCodes(job.title).match(/[([][^)\]]*\bremote\b[^)\]]*[)\]]|(?:^|[-–—|,:]\s*)[^-–—|,:]*\bremote\b[^–—|:]*$/i)?.[0] ?? "");
  if (title.open) return { ...base, countries: null, label: null };
  add(line.zones, title.zones);
  if (title.limit.codes.size) {
    add(title.limit, line.all);
    return { ...base, countries: title.limit.codes, label: label(title.limit.names) };
  }
  add(mentioned, line.all);
  return { ...base, countries: null, label: null, offices: mentioned.codes.size ? mentioned : null };
}

/** Countries the user can work in: what they told us, otherwise the countries of their preferred cities. */
export function workCountriesOf(prefs: Pick<Preferences, "cities" | "workCountries">): string[] {
  if (prefs.workCountries?.length) return prefs.workCountries;
  return [...placesIn(prefs.cities.join(", "), { cities: true }).codes];
}

export interface Eligibility {
  ok: boolean;
  /** Why not, when it isn't ok. */
  reason?: string;
  /** Open as far as we can tell, but worth checking first. */
  headsUp?: string;
}

/** Can this person take this job at all? Unknown counts as yes, so nothing is hidden on a guess. */
export function checkEligibility(prefs: Preferences, job: JobForMatching, access: JobAccess = jobAccess(job)): Eligibility {
  const mine = workCountriesOf(prefs);
  if (!mine.length) return { ok: true };
  const names = mine.slice(0, 3).map(countryName);
  const outside = (p: Places | null) => Boolean(p?.codes.size && !mine.some((c) => p.codes.has(c)));
  const remote = workModeOf(job) === "remote";
  if (access.except.codes.size && mine.every((c) => access.except.codes.has(c))) return { ok: false, reason: `Not open to people in ${label(access.except.names)}` };
  if (!access.countries || mine.some((c) => access.countries!.has(c))) {
    const notes = [
      outside(access.offices) && `Remote, but they only name places in ${label(access.offices!.names)}. Check that they hire in ${names.join(" or ")}.`,
      remote && outside(access.zones) && `They ask for ${label(access.zones!.names.map((n) => n.replace(/^the /, "")))} working hours.`,
    ].filter(Boolean);
    return { ok: true, ...(notes.length ? { headsUp: notes.join(" ") } : {}) };
  }
  if (prefs.relocate && !remote && access.sponsors !== false) return { ok: true };
  const where = access.label ?? "another country";
  const visa = access.sponsors === false ? ", and they don't sponsor visas" : "";
  return { ok: false, reason: remote ? `Only open to people in ${where}${visa}` : `Based in ${where}, outside the places you can work (${names.join(", ")})${visa}` };
}
