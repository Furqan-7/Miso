/** What a resume is made of before we know what it says: headings, bullets, wrapped lines and dates. */
import { knownSkill, skillName } from "./skills";

export type Section = "header" | "summary" | "skills" | "experience" | "projects" | "education" | "other";

export interface Line {
  text: string;
  /** 0: no bullet. 1: a bullet. 2: a bullet below a bullet. */
  level: number;
}
interface RawLine {
  text: string;
  indent: number;
  glyph: string;
}

// ---- Headings

const words = (s: string) => new Set(s.split(" "));
/** The first of these in a heading says what the section is: "Project Experience" is about projects. */
const STRONG: [Section, Set<string>][] = [
  ["summary", words("summary profile about objective overview introduction bio")],
  ["skills", words("skills skill skillset technologies tools stack competencies proficiency proficiencies expertise toolkit")],
  ["experience", words("experience experiences employment internship internships")],
  ["projects", words("projects project")],
  ["education", words("education qualification qualifications schooling")],
  ["other", words("volunteer volunteering community leadership responsibility responsibilities extracurricular extracurriculars curricular activities hobbies hobby interests certification certifications certificates certificate licenses licences courses coursework achievements achievement accomplishments awards award honors honours publications publication papers patents talks conferences workshops seminars references reference declaration links contact contacts memberships affiliations strengths training trainings scores blogs recognition scholarships miscellaneous")],
];
/** These count when none of the others is there: "Academic Projects" is about projects. */
const WEAK: [Section, Set<string>][] = [
  ["education", words("academic academics scholastic educational")],
  ["experience", words("work career history")],
  ["skills", words("technical")],
  ["other", words("personal languages details social")],
];
const FILLERS = words("a an and of in the my me i key main top selected notable major minor relevant recent other side college university professional working industry industrial corporate research teaching freelance independent software engineering development design product programming computer it data core practical prior previous full time featured open source team group course capstone final year mini client live job background information info record level web mobile science machine learning ai co extra with for done undertaken completed handled positions position");
const VOCABULARY = [...[...STRONG, ...WEAK].flatMap(([, w]) => [...w]), ...FILLERS].filter((w) => w.length > 1).sort((a, b) => b.length - a.length);
const EXACTLY: [RegExp, Section][] = [
  [/^(?:soft|interpersonal|personal|people) skills?$/, "other"],
  [/^personal (?:details?|info(?:rmation)?|data|profile)$/, "other"],
  [/^(?:coding|social|online|competitive|other) (?:profiles?|platforms?|presence)$|^profiles$/, "other"],
  [/^(?:programming|coding|scripting) languages(?: and [a-z ]+)?$|^languages (?:and )?(?:tools|frameworks|technologies|libraries|databases)(?: and [a-z ]+)?$/, "skills"],
  [/^(?:my )?tech(?:nology)? (?:stack|skills?|tools|expertise)(?: and [a-z ]+)?$/, "skills"],
  [/^(?:languages?|language skills|languages known|known languages|spoken languages)$/, "other"],
  [/^(?:selected|featured|recent|design|creative|freelance|my) works?$|^case stud(?:y|ies)$/, "projects"],
  [/^open source(?: (?:contributions?|work|software))?$/, "other"],
  [/^personal statement$/, "summary"],
  [/^(?:industrial|summer|vocational|in ?plant) trainings?$/, "experience"],
];
/** With one of these, "internship" is somebody's job ("Software Engineering Internship"), not a heading. */
const FIELD = /\b(?:software|engineering|development|design|product|programming|data|web|mobile|science|learning|ai|research|teaching)\b/;

const LETTER_SPACED = /^(?:\p{L}{1,2} ){3,}\p{L}{1,2}$/u;
/** "WORKEXPERIENCE" as the words it was made of. */
function apart(word: string): string[] | null {
  if (!word) return [];
  for (const w of VOCABULARY) {
    if (!word.startsWith(w)) continue;
    const rest = apart(word.slice(w.length));
    if (rest) return [w, ...rest];
  }
  return null;
}

/** Which section a line opens, or null when it isn't a heading. */
export function sectionOf(raw: string): Section | null {
  if (raw.length > 100) return null;
  const text = raw.replace(/^[\s\d.)(#•*|_–—-]+|[\s:_|•*#–—-]+$/g, "");
  if (!text || text.length > 50 || /[\d@.:]/.test(text)) return null;
  let tokens = text.toLowerCase().replace(/[&+/]/g, " and ").replace(/['’]/g, "").split(/[^a-z]+/).filter(Boolean);
  // Some templates space the letters of a heading: "E X P E R I E N C E"
  if (LETTER_SPACED.test(text)) tokens = apart(tokens.join("")) ?? tokens;
  if (!tokens.length || tokens.length > 7) return null;
  const said = tokens.join(" ");
  const exact = EXACTLY.find(([re]) => re.test(said));
  if (exact) return exact[1];
  const known = (kinds: [Section, Set<string>][]) => tokens.map((t) => kinds.find(([, w]) => w.has(t))?.[0]).find(Boolean);
  if (tokens.some((t) => !VOCABULARY.includes(t) && !FILLERS.has(t))) return null;
  const section = known(STRONG) ?? known(WEAK) ?? null;
  return section === "experience" && /\binternship\b/.test(said) && FIELD.test(said) ? null : section;
}

// ---- Lines

const GLYPH = /^(\s*)([•●▪◦‣○■□▫·➢➤➔✓✔»*]|[-–—](?=\s))\s*(?=\S)/;
/** Nobody ends a line on one of these, so the next one belongs to it. */
const CARRIES_ON = /(?:[,;&(/]|\b(?:and|or|with|for|to|of|in|on|at|by|the|an?|using|from|via|that|which|as|into|over|per))$/i;

const MAX_TEXT = 60_000;
const MAX_LINE = 2_000;
/** More than any resume has. Endless lines would take many seconds to look through, so the rest is left out. */
export const withinReason = (text: string): string => text.slice(0, MAX_TEXT).split("\n").map((l) => l.slice(0, MAX_LINE)).join("\n");

/** Lines as they come out of a file or the clipboard, with the ones that only wrapped put back together. */
export function linesOf(text: string): RawLine[] {
  const out: RawLine[] = [];
  const clean = withinReason(text)
    .replace(/[\uFB00-\uFB06]/g, (c) => c.normalize("NFKC")) // "ﬁ" in one letter
    .replace(/[\u200B-\u200D\uFEFF\u00AD\uE000-\uF8FF]/g, "")
    .replace(/\u00A0/g, " ");
  for (const l of clean.split(/\r?\n/)) {
    if (!l.trim() || /^\s*page \d+(?: of \d+)?\s*$/i.test(l)) continue;
    const m = l.match(GLYPH);
    const line: RawLine = m ? { text: l.slice(m[0].length).trim(), indent: m[1].length, glyph: m[2] } : { text: l.trim(), indent: l.match(/^\s*/)![0].length, glyph: "" };
    const before = out[out.length - 1];
    const wrapped = before && before.text.length < MAX_LINE && !line.glyph && !sectionOf(line.text) && !sectionOf(before.text) && !DATED.test(line.text) && !DATED.test(before.text) && (before.glyph ? /^[a-z(]/.test(line.text) || CARRIES_ON.test(before.text) : before.text.length > 40 && /^[a-z]/.test(line.text));
    if (wrapped) before.text = `${before.text} ${line.text}`;
    else out.push(line);
  }
  return out;
}

/**
 * Bullets of a section as levels. Some templates put a bullet before every job and project; what stands
 * below it is then the real list, so the first kind counts as plain lines.
 */
export function leveled(lines: RawLine[]): Line[] {
  const kinds: { indent: number; glyph: string }[] = [];
  for (const l of lines) if (l.glyph && !kinds.some((k) => k.indent === l.indent && k.glyph === l.glyph)) kinds.push(l);
  kinds.sort((a, b) => a.indent - b.indent);
  const level = (l: RawLine) => (l.glyph ? kinds.findIndex((k) => k.indent === l.indent && k.glyph === l.glyph) + 1 : 0);
  const heads = lines.length > 0 && level(lines[0]) === 1 && kinds.length > 1;
  return lines.map((l) => ({ text: l.text, level: Math.max(0, level(l) - (heads ? 1 : 0)) }));
}

// ---- Dates

const MONTH = "(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\\.?";
const YEAR = "(?:(?:19|20)\\d{2}|['’]\\d{2})";
const DAY = "(?:\\d{1,2}(?:st|nd|rd|th)? +)?";
const POINT = `(?:${DAY}${MONTH}[,\\s]*${YEAR}|\\d{1,2}\\s?[/.]\\s?(?:19|20)\\d{2}|(?:early|mid|late|summer|winter|spring|fall|autumn)[\\s-]+${YEAR}|(?:19|20)\\d{2})`;
const NOW = "(?:present|current(?:ly)?|now|ongoing|today|till\\s+(?:date|now)|to\\s+date|pursuing)";
const RANGE = new RegExp(`(?<![\\w./])(${POINT}|${DAY}${MONTH})\\s*(?:[-–—−~]|to|until|till|through)\\s*(${POINT}|${NOW}|['’]?\\d{2})(?!\\w)`, "i");
const SINCE = new RegExp(`(?<!\\w)(?:since|from)\\s+(${POINT})(?!\\w)`, "i");
const SINGLE = new RegExp(`(?<![\\w./])(?:expected\\s+)?(${POINT})(?!\\w)`, "i");
const DATED = new RegExp(`${RANGE.source}|${SINCE.source}`, "i");
/** "(2 years 4 months)", "· 6 mos" */
const LENGTH = /[·(]?\s*\b\d+\s*(?:years?|yrs?)(?:,?\s*\d+\s*(?:months?|mos?))?\b\s*\)?|[·(]?\s*\b\d+\s*(?:months?|mos?)\b\s*\)?/gi;

export interface Dates {
  start?: string;
  end?: string;
  /** The line without them. */
  rest: string;
}

const tidyDate = (d: string) => (/\d/.test(d) ? d.replace(/\s+/g, " ").trim().replace(/^\p{L}+/u, (m) => m[0].toUpperCase() + m.slice(1).toLowerCase()) : "Present");

/** The dates on a line. With `single`, one date counts as both ends ("Summer 2023"). */
export function datesIn(line: string, single = false): Dates {
  const range = line.match(RANGE);
  if (range) {
    const year = range[2].match(/(?:19|20)\d{2}/)?.[0];
    const end = /^['’]?\d{2}$/.test(range[2]) ? `20${range[2].slice(-2)}` : tidyDate(range[2]);
    // "May – July 2024" says the year once
    const start = /\d/.test(range[1].replace(new RegExp(`^${DAY}`), "")) || !year ? tidyDate(range[1]) : `${tidyDate(`${range[1]} ${year}`)}`;
    return { start, end, rest: line.replace(range[0], " ").replace(LENGTH, " ") };
  }
  const since = line.match(SINCE);
  if (since) return { start: tidyDate(since[1]), end: "Present", rest: line.replace(since[0], " ").replace(LENGTH, " ") };
  const one = single ? line.match(SINGLE) : null;
  if (one) return { start: tidyDate(one[1]), end: tidyDate(one[1]), rest: line.replace(one[0], " ") };
  return { rest: line };
}

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
/** A date as a number of months, to count with. */
export function monthOf(date: string | undefined, now = new Date()): number | null {
  if (!date) return null;
  if (!/\d/.test(date)) return now.getFullYear() * 12 + now.getMonth();
  const year = date.match(/(?:19|20)\d{2}/)?.[0] ?? (date.match(/['’](\d{2})/)?.[1] ? `20${date.match(/['’](\d{2})/)![1]}` : null);
  if (!year) return null;
  const named = MONTHS.indexOf(date.toLowerCase().match(/[a-z]{3}/)?.[0] ?? "");
  const numbered = Number(date.match(/^(\d{1,2})\s?[/.]/)?.[1] ?? 0) - 1;
  return Number(year) * 12 + Math.max(0, named, Math.min(11, numbered));
}

// ---- Words

/** What people did, at the start of a line: "Built…", "Reduced…". */
const DID = "achieved|added|administered|animated|attended|authored|benchmarked|cached|calculated|classified|cleaned|cloned|co-?founded|computed|connected|crawled|customi[sz]ed|drove|exposed|found(?:ed)?|initiated|kept|label+ed|linked|measured|parsed|ported|predicted|reached|recreated|rendered|sent|showed|simulated|sped|standardi[sz]ed|stored|surveyed|verified|analy[sz]ed|applied|architected|assisted|automated|boosted|brought|built|carried|collaborated|collected|combined|compared|completed|conducted|configured|containeri[sz]ed|contributed|converted|coordinated|created|cut|debugged|decreased|delivered|deployed|designed|detected|developed|documented|earned|enabled|engineered|enhanced|ensured|established|evaluated|executed|expanded|extended|extracted|facilitated|fine-?tuned|fixed|gained|generated|grew|guided|handled|helped|hosted|identified|implemented|improved|increased|incorporated|integrated|introduced|investigated|launched|learned|led|leveraged|maintained|made|managed|mentored|merged|migrated|modeled|modelled|monitored|moved|negotiated|optimi[sz]ed|orchestrated|organi[sz]ed|oversaw|owned|participated|performed|planned|prepared|presented|processed|produced|programmed|published|ran|ranked|received|redesigned|reduced|refactored|released|replaced|researched|resolved|reviewed|rewrote|saved|scaled|scraped|secured|selected|served|set|shipped|shortened|simplified|sold|solved|spearheaded|started|streamlined|studied|supervised|supported|taught|tested|took|tracked|trained|transformed|translated|tuned|turned|updated|upgraded|used|utili[sz]ed|validated|visuali[sz]ed|volunteered|won|worked|wrote";
const DOES = "aggregates|assigns|brings|builds|cleans|compares|compresses|computes|counts|delivers|draws|estimates|evaluates|explains|fills|flags|follows|identifies|integrates|joins|learns|loads|locates|measures|merges|moves|notifies|opens|optimi[sz]es|organi[sz]es|parses|plays|plots|prints|processes|protects|publishes|reduces|removes|replaces|replies|resolves|returns|saves|schedules|scrapes|searches|serves|simplifies|simulates|teaches|trains|updates|validates|verifies|writes|analy[sz]es|allows|answers|asks|automates|calculates|captures|checks|classifies|collects|combines|comments|connects|converts|creates|detects|displays|enables|extracts|fetches|finds|generates|gives|groups|handles|helps|keeps|lets|lists|makes|manages|marks|matches|monitors|offers|predicts|provides|pulls|ranks|reads|recogni[sz]es|recommends|records|reminds|renders|runs|scans|sends|shows|solves|sorts|splits|stores|streams|suggests|summari[sz]es|supports|syncs|tells|tracks|transcribes|translates|turns|uses|visuali[sz]es|warns|works";
const DOING = "own|run|lead|work|design|build|write|maintain|support|develop|manage|create|help|use|test|review|mentor|teach|train";
const STARTS_WITH_DID = new RegExp(`^(?:successfully |also |re-?)?(?:${DID})\\b(?! (?:engineer|developer|analyst|designer)\\b)`, "i");
/** "Records management system" is a thing, "records voice notes" is what one does. */
const STARTS_WITH_DOES = new RegExp(`^(?:${DOES})\\b(?! (?:management|tracking|keeping|system|app|application|platform|tool|portal|software)\\b)`, "i");
const STARTS_WITH_DOING = new RegExp(`^(?:currently )?(?:${DOING})(?:ing)? (?:an?|the|on|with|to|in|for|and|our|its|their|new|\\d)\\b`, "i");
export const saysDid = (text: string) => STARTS_WITH_DID.test(text);
export const saysDoes = (text: string) => STARTS_WITH_DOES.test(text);

const ABBREVIATED = /\b(?:inc|ltd|pvt|co|corp|llc|llp|sr|jr|st|dept|univ|inst|b\.?e|b\.?a|m\.?a|m\.?e|b\.?s|m\.?s|ph\.?d|b\.?sc|m\.?sc|b\.?tech|m\.?tech|hons)\.$/i;
/** Running text, not the name of a job, company or project. */
export function isSentence(text: string): boolean {
  const t = text.trim();
  if (/[.!;:]$/.test(t) && !ABBREVIATED.test(t)) return true;
  if (saysDid(t) && !/^\S+$/.test(t)) return !/^\p{Lu}[\p{L}\d&-]*(?:\s+\p{Lu}[\p{L}\d&-]*){1,3}$/u.test(t); // "Automated Trading Bot" is a name
  return (saysDoes(t) && /^\S+ [\p{Ll}\d]/u.test(t)) || STARTS_WITH_DOING.test(t) || t.split(/\s+/).length > 16;
}

/** Bullets rarely end in a full stop. Without one, two of them read like a single odd sentence. */
export const asSentences = (list: string[]) => list.map((b) => (/[.!?:]$/.test(b) ? b : `${b}.`)).join(" ");

const CAPITALS = words("AI ML UI UX QA IT HR API SQL AWS GCP SDE SDET SWE PHP CSS HTML CRM ERP SAP NLP VP CEO CTO COO CFO CPO SEO SRE DBA BI ETL II III IV");
/** "SENIOR SOFTWARE ENGINEER" the way it's written in a sentence. */
export function calm(text: string): string {
  if (/\p{Ll}/u.test(text) || text.replace(/[^\p{L}]/gu, "").length < 6) return text;
  return text.replace(/[\p{L}.+#]+/gu, (w, at: number) => {
    if (CAPITALS.has(w)) return w;
    if (w === "DEVOPS") return "DevOps";
    if (at && /^(?:AND|OF|THE|IN|AT|FOR|TO)$/.test(w)) return w.toLowerCase();
    return knownSkill(w) ? skillName(w) : w[0] + w.slice(1).toLowerCase();
  });
}
