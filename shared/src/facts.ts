import { roleInWords } from "./roleNames";
import { fromTo, possessive } from "./safeText";
import { extractSkills, skillsAt, skillsNamed } from "./skills";
import type { EmailContext } from "./templates";

/** Where a statement in an email can come from. */
export type SourceKind = "resume" | "profile" | "company" | "job" | "news" | "post" | "person";
export interface SourceLine {
  kind: SourceKind;
  label: string; // "Resume, ShopSmart project"
  text: string;
  url?: string;
}

export interface SentenceCheck {
  sentence: string;
  /** backed = every checkable part has a source; not_found = something has none; no_claim = nothing to check */
  status: "backed" | "not_found" | "no_claim";
  problems: string[];
  source?: SourceLine;
}

/** Said when the words don't match. A second look for meaning may clear this one, never a wrong number or name. */
export const NOT_IN_RESUME = "We couldn't find this in your resume";
const FIRST_EMAIL = "Your first email";

/** "ShopSmart. A storefront. Next.js, Stripe": one full stop between the parts, whether or not they bring their own. */
const sentences = (parts: (string | null | undefined)[]) =>
  parts
    .map((p) => p?.trim().replace(/\.+$/, ""))
    .filter(Boolean)
    .join(". ");

const MINE: SourceKind[] = ["resume", "profile"];
const THEIRS: SourceKind[] = ["company", "job", "news", "post", "person"];

/** Everything we really know about the sender, the person, the company and the job, one fact per line. */
export function collectSources(ctx: EmailContext): SourceLine[] {
  const out: SourceLine[] = [];
  const add = (kind: SourceKind, label: string, text?: string | null, url?: string) => {
    if (text?.trim()) out.push({ kind, label, text: text.trim(), ...(url ? { url } : {}) });
  };
  const s = ctx.sender;
  add("resume", "Your headline", s.headline);
  add("resume", "Your summary", s.summary);
  add("resume", "Your skills", s.skills.join(", "));
  for (const p of s.projects) add("resume", `Your project ${p.name}`, sentences([p.name, p.description, p.technologies.join(", "), ...(p.highlights ?? []).filter((h) => !p.description.includes(h))]), p.url);
  for (const e of s.experience ?? []) add("resume", `Your work at ${e.company || e.title}`, sentences([`${e.title} at ${e.company}`, fromTo(e.start, e.end), e.description, (e.technologies ?? []).join(", ")]));
  for (const e of s.education ?? []) add("resume", "Your education", [e.degree, e.field, e.institution, e.start, e.end, e.grade].filter(Boolean).join(", "));
  add("profile", "Your college", s.college);
  const interns = (s.experience ?? []).filter((e) => /intern/i.test(e.title)).length;
  add("resume", "Your resume", [`${s.projects.length} projects`, `${interns} internships`, `${(s.experience ?? []).length} jobs`, `${s.yearsExperience ?? 0} years of experience`, `${Math.floor(s.yearsExperience ?? 0)} years`].join(", "));
  add("profile", "When you're free", s.availability);
  if (ctx.applied) add("profile", "Your application", `I applied for ${roleInWords(ctx.job, ctx.sender, ctx.company.name).role} at ${ctx.company.name}`);
  if (ctx.intro) add("profile", "Your introduction", `${ctx.intro} suggested I write`);
  if (ctx.proof) add("profile", "Your page for this company", ctx.proof.title, ctx.proof.url);
  const c = ctx.company;
  add("company", `About ${c.name}`, sentences([c.name, c.product, c.description, c.industry]), c.website);
  add("company", `${possessive(c.name)} tech stack`, (c.techStack ?? []).join(", "));
  for (const n of c.recentNews ?? []) add("news", "News", n.title, n.url);
  if (ctx.job) add("job", "The job post", sentences([ctx.job.title, ctx.job.description]), ctx.job.url);
  add("person", ctx.recipient.name, [ctx.recipient.name, ctx.recipient.title].filter(Boolean).join(", "));
  for (const p of ctx.recipient.recentPosts ?? []) add("post", `${possessive(ctx.recipient.name)} post`, p.title, p.url);
  for (const f of ctx.facts ?? []) add("profile", "What you told us", f);
  if (ctx.previous) add("profile", FIRST_EMAIL, `${ctx.previous.subject}. ${ctx.previous.body}`);
  if (ctx.received) add("person", "What they wrote", ctx.received);
  return out;
}

const ABBREV = /\b(?:e\.g|i\.e|etc|vs|mr|mrs|ms|dr|prof|inc|ltd|co|approx|no|st)\.$/i;

/** Lines and sentences of an email body, so a sentence can be taken out without breaking the layout. */
export function splitSentences(line: string): string[] {
  const out: string[] = [];
  let start = 0;
  for (const m of line.matchAll(/(?<![.!?])[.!?]+["”’)]?\s+(?=["“(]?[\p{Lu}\d])/gu)) {
    const end = m.index + m[0].trimEnd().length;
    if (ABBREV.test(line.slice(Math.max(start, end - 12), end))) continue;
    out.push(line.slice(start, end).trim());
    start = m.index + m[0].length;
  }
  const rest = line.slice(start).trim();
  if (rest) out.push(rest);
  return out;
}

const norm = (s: string) => s.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/['’]s\b/g, "").replace(/[^\p{L}\d+#.%]+/gu, " ").replace(/(?<!\.)\.+(?=\s|$)/g, "").trim();
const hasWord = (haystack: string, word: string) => ` ${haystack} `.includes(` ${norm(word)} `);

const SCALE: Record<string, number> = { k: 1e3, thousand: 1e3, lakh: 1e5, lakhs: 1e5, m: 1e6, mn: 1e6, million: 1e6, cr: 1e7, crore: 1e7, b: 1e9, bn: 1e9, billion: 1e9 };
/** "30 percent" → "30%", "10k" → "10000", "$12M" → "12000000" */
export function numbersIn(text: string): { value: string; raw: string; index: number }[] {
  const out: { value: string; raw: string; index: number }[] = [];
  for (const m of text.matchAll(/(?<![\p{L}\d.#])(\d[\d,]*(?:\.\d+)?)(?:\s?(%|percent\b|k\b|m\b|mn\b|bn\b|b\b|cr\b|x\b)|\s(thousand|lakhs?|million|crore|billion)\b)?\+?(?![\p{L}\d])/giu)) {
    const n = Number(m[1].replace(/,/g, ""));
    if (!Number.isFinite(n)) continue;
    const unit = (m[2] ?? m[3] ?? "").toLowerCase();
    const value = unit === "%" || unit === "percent" ? `${n}%` : unit === "x" ? `${n}x` : String(Number((n * (SCALE[unit] ?? 1)).toFixed(2)));
    out.push({ value, raw: m[0].trim(), index: m.index });
  }
  return out;
}

const NUMBER_WORDS: Record<string, number> = { two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12, fifteen: 15, twenty: 20 };
const COUNTED = /\b(two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|fifteen|twenty)\s+(?:\w+\s+)?(years?|months?|projects?|internships?|products?|apps?|jobs?|users?|customers?|clients?|teams?|companies|people|engineers|developers|stores)\b/gi;
const MAGNITUDE = /\b(dozens|hundreds|thousands|millions) of\b/gi;
const AT_LEAST: Record<string, number> = { dozens: 24, hundreds: 200, thousands: 2000, millions: 2e6 };

/** Numbers that are part of an ask or a clock time, not a claim. */
const NOT_A_CLAIM = /\b\d+\s?(?:-|–|to)?\s?\d*\s?-?(?:min(?:ute)?s?|hours?|hrs?)\b(?=[^.?!]{0,200}\b(?:chat|call|talk|walk|demo|time|question|coffee|show)\b)|\b(?:chat|call|talk|walk|show|meet|demo|time)\b[^.?!]{0,60}\b\d+\s?-?(?:min(?:ute)?s?|hours?)\b|\b1:1\b|\b24\/7\b|\b\d{1,2}(?:st|nd|rd|th)\b/gi;

const COMMON_CAPS = new Set(
  "I I'm I've I'd I'll AI ML API APIs UI UX CV PDF SaaS B2B B2C CEO CTO COO CPO VP HR PM AM IST GMT UTC PST EST QA OK URL SDK CLI MVP POC OSS R&D KPI KPIs OKR PR PRs TL;DR DM Hi Hey Hello Dear Thanks Thank Best Regards Kind Warm Sincerely Cheers Monday Tuesday Wednesday Thursday Friday Saturday Sunday January February March April May June July August September October November December English Hindi Resume Work Portfolio Re LinkedIn GitHub GitLab Calendar Zoom Meet Happy Looking Open Would Could Can If My We You Your The A An And But So This That It".split(" "),
);

const RELATION: { re: RegExp; says: string; ok?: (ctx: EmailContext) => boolean }[] = [
  { re: /\b(?:as (?:we )?discussed|(?:great|nice|good|lovely) (?:meeting|talking to|talking with|speaking (?:to|with)) you|when we (?:met|spoke|talked)|(?:our|the) (?:recent |last )?(?:call|chat|conversation|meeting) (?:last|on|yesterday|earlier)|we(?:['’]ve| have)? (?:met|spoke|spoken|talked) (?:at|last|before|on|in))\b/i, says: "says you already met or talked" },
  { re: /\b(?:referred by|recommended (?:me|by|that i|i)|suggested (?:i|that i|we)\b|told me to (?:reach|contact|write|e-?mail|get in touch)|mutual (?:friend|connection|contact)|introduced (?:me|us))\b/i, says: "says somebody sent you", ok: (c) => Boolean(c.intro) },
  { re: /\bi(?:['’]ve| have) (?:been )?(?:following|a (?:big |huge |long[- ]?time )?(?:user|customer|fan|follower|reader))|\bi(?:['’]m| am) (?:a |an )?(?:\w+ )?(?:user|customer|fan|follower|reader) of\b|\blong[- ]?time (?:user|fan|follower|customer|reader)\b|\bbig fan of\b/i, says: "says you already follow or use them" },
  { re: /\bi (?:just |recently |also |have |already )*applied\b|\bi['’]ve (?:just |already |also )?applied\b|\bmy application\b/i, says: "says you applied", ok: (c) => Boolean(c.applied) },
  { re: /\b(?:friends?|colleagues?|classmates?) (?:who|that) (?:work|worked)s? (?:at|there|with you)\b/i, says: "says you know somebody there", ok: (c) => Boolean(c.intro) },
];
const AVAILABLE = /\bi(?:['’]m| am)? (?:am )?(?:free|available)\b[^.?!]{0,200}\b(?:mon|tues?|wednes|thurs?|fri|satur|sun)(?:day)?\b|\bi(?:['’]m| am) (?:free|available)\b[^.?!]{0,200}\b(?:today|tomorrow|this week|next week|\d{1,2}(?::\d{2})?\s?(?:am|pm))\b/i;
const CONGRATS = /\bcongrat(?:s|ulations)\b/i;
const RECENT_EVENT = /\b(?:you(?:['’]ve| have)?|your (?:team|company))\s+(?:just |recently )(?:launched|raised|announced|acquired|shipped|opened|expanded|hired|released|won|closed|grew)\b|\byour recent (?:launch|funding|raise|round|announcement|acquisition|release|expansion)\b/i;
const DEED = /\bI(?:['’]ve| have)?\s+(?:also |recently |previously |just |personally |\w+ly )?(?:led|managed|built|launched|founded|won|published|scaled|grew|designed|created|shipped|increased|reduced|improved|cut|developed|implemented|migrated|taught|mentored|organi[sz]ed|contributed|worked|automated|optimi[sz]ed|maintained|ran|run|wrote|interned|deployed|integrated|studied|graduated)\b/i;
const EMPLOYED = /\b(?:I(?:['’]ve| have)?\s+(?:\w+ly |also )?(?:worked|work|interned|intern)|my (?:\w+ )?(?:internship|job|role|time|work))\s+(?:\w+\s+){0,5}?(at|for|with)\s+((?:\p{Lu}[\p{L}\d&.'’-]*\s?)+)/u;

const STOP = new Set("about after also been before being could from have having here into just like made make more most much over really some such than that their them then there these they this through very want were what when where which while will with would your yours work working role team using used company build built building project projects relevant thing things".split(" "));
const stem = (w: string) => w.replace(/(?:ing|ed|es|s)$/, "");
const contentWords = (s: string) => [...new Set(norm(s).split(" ").filter((w) => w.length > 3 && !STOP.has(w)).map(stem))];

interface Reading {
  text: string;
  numbers: string[];
  skills: Set<string>;
  words: Set<string>;
}
const readings = new WeakMap<SourceLine, Reading>();
/** What a source says. Worked out once, because every sentence of an email asks the same sources. */
function reading(s: SourceLine): Reading {
  const known = readings.get(s);
  if (known) return known;
  const now = { text: norm(s.text), numbers: numbersIn(s.text).map((n) => n.value), skills: new Set([...skillsNamed(s.text), ...extractSkills(s.text)]), words: new Set(contentWords(s.text)) };
  readings.set(s, now);
  return now;
}
const mentions = (s: SourceLine, word: string) => hasWord(reading(s).text, word);

/** Whose fact is this? Decided by the nearest "I/my" or "you/your/<company>" before it. Congratulations are about them. */
function side(sentence: string, index: number, company: string): "mine" | "theirs" {
  const before = sentence.slice(0, index);
  const last = (re: RegExp) => [...before.matchAll(re)].pop()?.index ?? -1;
  const me = last(/\b(?:I|I['’]\w+|my|me|we|our)\b/g);
  const you = Math.max(last(/\b(?:you|your|yours|their|they|[Tt]he (?:role|team|job|post|posting|position)|congrat(?:s|ulations))(?:['’]\w+)?\b/gi), company ? before.toLowerCase().lastIndexOf(company.toLowerCase()) : -1);
  return you > me ? "theirs" : "mine";
}

/**
 * Names aren't claims: the 3 in "Level 3", the 2 in "SDE 2" and the Go in "Go Digit" say nothing about the
 * sender. The text keeps its length, so positions still fit.
 */
function hideNames(text: string, names: (string | null | undefined)[]): string {
  const known = names.flatMap((n) => (n && n.trim().length > 1 ? [n.trim()] : [])).sort((a, b) => b.length - a.length);
  return known.reduce((t, n) => t.replace(new RegExp(`(?<![\\p{L}\\d])${n.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?![\\p{L}\\d])`, "giu"), (m) => "_".repeat(m.length)), text);
}

/**
 * Is this employer in the resume as an employer? "I worked at Zomato" isn't shown by a "Zomato clone", and
 * "at Stripe" isn't shown by Stripe among the skills. "I work with React" is about a tool, which has its own check.
 */
function workedAt(claim: RegExpMatchArray, skills: { start: number; end: number }[], mine: SourceLine[]): boolean {
  const [said, by, name] = claim;
  const start = claim.index! + said.length - name.length;
  const tool = skills.some((s) => start >= s.start && start < s.end);
  const word = name.trim().split(/\s+/)[0];
  if (by === "with" && !/\bintern(?:ed|ship)?\b/i.test(said)) return tool || mine.some((s) => mentions(s, word));
  return mine.some((s) => mentions(s, `at ${word}`) || (!tool && !/^Your (?:skills|project )/.test(s.label) && mentions(s, word)));
}

export function checkSentence(sentence: string, ctx: EmailContext, sources: SourceLine[]): SentenceCheck {
  const problems: string[] = [];
  const company = ctx.company.name;
  const pool = (kinds?: SourceKind[]) => sources.filter((s) => !kinds || kinds.includes(s.kind));
  const says = (word: string, kinds?: SourceKind[]) => pool(kinds).some((s) => mentions(s, word));
  // Links and quotes are checked on their own
  const bare = sentence.replace(/https?:\/\/\S+|\bwww\.\S+|(?<![\w.+-])[\w.+-]+@[\w-]+\.\w+/g, " ");
  const quotes = [...bare.matchAll(/["“]([^"”]{4,160})["”]/g)].map((m) => m[1]);
  const plain = bare.replace(/["“][^"”]{4,160}["”]/g, " ");
  const claims: string[] = [];
  const job = roleInWords(ctx.job, ctx.sender, company).name;
  const nameless = hideNames(plain, [company, ctx.job?.title, job, ctx.recipient.name, ctx.sender.name, ctx.intro]);

  for (const q of quotes) {
    claims.push(q);
    const words = norm(q.replace(/(?:\.\.\.|…)$/, ""));
    if (!sources.some((s) => reading(s).text.includes(words))) problems.push(`"${q}" isn't in anything we saved`);
  }
  const mineNumbers = new Set(pool(MINE).flatMap((s) => reading(s).numbers));
  const theirNumbers = new Set(pool(THEIRS).flatMap((s) => reading(s).numbers));
  const skip = [...nameless.matchAll(NOT_A_CLAIM)].map((m) => [m.index, m.index + m[0].length]);
  for (const n of numbersIn(nameless)) {
    if (skip.some(([a, b]) => n.index >= a && n.index < b)) continue;
    claims.push(n.raw);
    const mine = side(plain, n.index, company) === "mine";
    if (!(mine ? mineNumbers : theirNumbers).has(n.value)) problems.push(mine ? `"${n.raw}" isn't in your resume` : `"${n.raw}" isn't in anything we saved about ${company}`);
  }
  for (const m of nameless.matchAll(COUNTED)) {
    claims.push(m[0]);
    const mine = side(plain, m.index, company) === "mine";
    const known = mine ? mineNumbers : theirNumbers;
    if (!known.has(String(NUMBER_WORDS[m[1].toLowerCase()])) && !says(m[1], mine ? MINE : THEIRS)) problems.push(mine ? `"${m[0]}" isn't in your resume` : `"${m[0]}" isn't in anything we saved about ${company}`);
  }
  for (const m of nameless.matchAll(MAGNITUDE)) {
    claims.push(m[0]);
    const mine = side(plain, m.index, company) === "mine";
    // A year on the resume ("2023") isn't "thousands of users"
    const enough = [...(mine ? mineNumbers : theirNumbers)].some((v) => Number(v) >= AT_LEAST[m[1].toLowerCase()] && !/^(?:19|20)\d{2}$/.test(v));
    if (!enough && !says(m[1], mine ? MINE : THEIRS)) problems.push(`"${m[0]}" has no source`);
  }
  // "My GitHub" is a page, GitHub Actions is a tool
  const skills = skillsAt(nameless.replace(/\bGit(?:Hub(?! Actions?\b)|Lab(?! CI\b))\b/g, (m) => "_".repeat(m.length)));
  for (const { name: skill, start } of skills) {
    const mine = side(plain, start, company) === "mine";
    claims.push(skill);
    // Jenkins shows CI/CD, but CI/CD doesn't show Jenkins
    if (!pool(mine ? MINE : THEIRS).some((s) => reading(s).skills.has(skill) || mentions(s, skill))) problems.push(mine ? `${skill} isn't in your resume` : `Nothing we saved says ${company} uses ${skill}`);
  }

  const names = [...plain.matchAll(/(?<=[\p{L}\d,;:)'’–—-]\s)\p{Lu}[\p{L}\d&+#.'’-]*/gu)].map((m) => ({ word: m[0].replace(/(?<![.'’-])[.'’-]+$|['’]s$/g, ""), index: m.index }));
  for (const n of names) {
    // The skills were looked up above: Jenkins shows "CI/CD", though no source says "CI"
    if (skills.some((s) => n.index >= s.start && n.index < s.end)) continue;
    if (n.word.length < 2 || COMMON_CAPS.has(n.word) || says(n.word) || extractSkills(` ${n.word} `).length) continue;
    // Company and person names are known even when their page says nothing, and so is what we call the job
    if ([company, job, ctx.recipient.name, ctx.sender.name].some((k) => k && hasWord(norm(k), n.word))) continue;
    claims.push(n.word);
    problems.push(`"${n.word}" isn't in your resume or anything we saved`);
  }
  const work = plain.match(EMPLOYED);
  if (work && !workedAt(work, skills, pool(MINE))) problems.push(`Your resume doesn't mention working at ${work[2].trim().replace(/[.’'-]+$/, "")}`);

  for (const r of RELATION) {
    if (!r.re.test(plain)) continue;
    claims.push(r.says);
    if (!r.ok?.(ctx)) problems.push(`It ${r.says}, and nothing shows that`);
  }
  if (AVAILABLE.test(plain)) {
    claims.push("availability");
    if (!ctx.sender.availability) problems.push("It names times you're free, but you haven't told us any");
  }
  const event = CONGRATS.test(plain) || RECENT_EVENT.test(plain);
  if (event) {
    claims.push("news");
    const said = contentWords(plain.replace(CONGRATS, ""));
    const own = contentWords(company);
    const backed = pool(["news", "post", "company", "job"]).some((s) => said.some((w) => reading(s).words.has(w) && !own.includes(w)));
    if (!backed) problems.push(`We have no saved news that backs this up`);
  }
  if (DEED.test(plain)) {
    const said = contentWords(plain.replace(DEED, ""));
    claims.push("deed");
    const best = Math.max(0, ...pool(MINE).map((s) => said.filter((w) => reading(s).words.has(w)).length));
    if (said.length && best < Math.min(2, said.length) && !problems.length) problems.push(NOT_IN_RESUME);
  }

  if (!claims.length) return { sentence, status: "no_claim", problems: [] };
  const said = contentWords(sentence);
  const ranked = sources
    .map((s) => ({ s, n: said.filter((w) => reading(s).words.has(w)).length + claims.filter((c) => mentions(s, c)).length * 2 }))
    .sort((a, b) => b.n - a.n);
  const source = ranked[0]?.n ? ranked[0].s : undefined;
  const unique = [...new Set(problems)];
  return { sentence, status: unique.length ? "not_found" : "backed", problems: unique, ...(source && !unique.length ? { source: { ...source, text: excerpt(source.text, said) } } : {}) };
}

/** The part of a long source that the sentence is about. */
function excerpt(text: string, said: string[]): string {
  if (text.length <= 180) return text;
  const parts = splitSentences(text.replace(/\s+/g, " "));
  const best = parts.map((p) => ({ p, n: contentWords(p).filter((w) => said.includes(w)).length })).sort((a, b) => b.n - a.n)[0]?.p ?? text;
  return best.length > 180 ? `${best.slice(0, 177)}...` : best;
}

/** Every sentence of an email with the source that backs it, or what's missing. `extra` = sources we knew before. */
export function checkFacts(body: string, ctx: EmailContext, extra: SourceLine[] = []): SentenceCheck[] {
  const sources = [...collectSources(ctx), ...extra];
  const out: SentenceCheck[] = [];
  const lines = body.split("\n").map((l) => l.trim()).filter(Boolean);
  lines.forEach((line, i) => {
    const greeting = i === 0 && /^(?:hi|hey|hello|dear|good (?:morning|afternoon|evening))\b.{0,60}[,!:]?$/i.test(line);
    const signOff = i >= lines.length - 3 && (norm(line) === norm(ctx.sender.name) || norm(line) === norm(ctx.sender.name.split(" ")[0]) || /^(?:thanks|thank you|best|regards|kind regards|warm regards|sincerely|cheers|best regards|many thanks)[,.!]?$/i.test(line));
    if (greeting || signOff) return;
    for (const s of splitSentences(line.slice(0, 2000))) out.push(checkSentence(s, ctx, sources));
  });
  return out;
}

/** How a second reader words a doubt, so it can be told from what the words alone showed. */
export const noSourceFor = (what: string) => `No source for "${what}"`;

/**
 * Look at a text again with what's true right now. The sender's own facts have to hold today: an introduction
 * can be declined, a number on the resume corrected. What a second reader cleared stays cleared, and what
 * came from the other side (news, posts) counts even after we stopped keeping it.
 */
export function recheckFacts(body: string, ctx: EmailContext, before: SentenceCheck[] = []): SentenceCheck[] {
  const known = new Map(before.map((e) => [e.sentence, e]));
  const theirs = before.flatMap((e) => (e.source && THEIRS.includes(e.source.kind) ? [e.source] : []));
  return checkFacts(body, ctx, theirs).map((now) => {
    const then = known.get(now.sentence);
    if (!then) return now;
    // What we wrote before can't change, so it still holds when its text isn't at hand any more
    const saidBefore = then.source?.label === FIRST_EMAIL && !ctx.previous?.body;
    if (now.status === "not_found") return saidBefore || now.problems.every((p) => p === NOT_IN_RESUME) ? then : now;
    const doubted = then.status === "not_found" && then.problems.some((p) => p.startsWith(noSourceFor("").slice(0, -1)));
    return then.status === "not_found" && !doubted ? now : then;
  });
}

/** Take sentences without a source out of the text, keeping paragraphs intact. */
export function removeSentences(body: string, sentences: string[]): string {
  const drop = new Set(sentences);
  if (!drop.size) return body;
  return body
    .split("\n")
    .map((line) => {
      const parts = splitSentences(line.trim());
      return parts.some((p) => drop.has(p)) ? parts.filter((p) => !drop.has(p)).join(" ") : line;
    })
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}
