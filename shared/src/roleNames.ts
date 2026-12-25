import { onlyPlaces, placesIn } from "./location";
import { singleLine } from "./safeText";
import { readTitle, WORK_OF, type Work } from "./titles";
import type { TargetRole } from "./types";

/** What somebody is called at work: "engineer", "counsel", "SRE". */
const NOUN = String.raw`(?:engineer|developer|dev|programmer|scientist|researcher|architect|designer|manager|director|lead|head|analyst|specialist|consultant|coordinator|associate|assistant|representative|rep|executive|recruiter|sourcer|writer|editor|marketer|strategist|counsel|attorney|accountant|controller|advocate|evangelist|administrator|(?:sys)?admin|technician|operator|intern|internship|trainee|apprentice|fellow|partner|planner|officer|owner|tester|generalist|(?:co-?)?founder|cto|sre|swe|sde|sdet|fde|t?pm|csm|qa)`;
const ENDS_IN_NOUN = new RegExp(String.raw`\b${NOUN}s?(?:[ -](?:I{1,3}|IV|V|L?\d))?$`, "i");
const ONLY_NOUN = new RegExp(String.raw`^${NOUN}s?$`, "i");
const PLURAL = new RegExp(String.raw`\b(${NOUN})s$`, "i");
const LEVEL = /^(?:senior|sr\.?|staff|junior|jr\.?|intermediate|mid-level|lead|principal|founding)\b/i;
/** Says how high, not what: in "Manager, Account Executives" the rest is what they manage. */
const RANK_ONLY = /^(?:(?:senior|sr\.?|group|associate|assistant|global|regional|executive|managing|\/|\s)*(?:managers?|directors?|vp|vice president|head|lead))+[\s/]*$/i;
/** "PhD Intern, Security Engineer" is one job. */
const INTERN_ONLY = /^(?:(?:ph\.?d\.?|master['’]?s|mba|undergrad(?:uate)?|graduate|summer|winter|student|high school)\s+)*intern(?:ship)?s?$/i;

/** "Open roles", "Engineering roles (hiring)", "General application": an invitation, not a job. */
const NO_ROLE = /\b(?:roles|positions|openings|opportunities|vacancies|jobs)\b|^(?:now |we(?:['’]re| are) )?hiring\b(?! manager)|\btalent (?:pool|community|network)$|\b(?:open|general|speculative|spontaneous) (?:applications?|role|position)\b/i;
/** Before a list: "Two roles: …", "4 roles - …", "Multiple Roles (…)". */
const ANNOUNCED = /^(?:[\w-]+ ){0,2}(?:roles|positions|openings)\s*(?:[:–—(-]\s*)/i;
const CALL = /^(?:(?:now|urgently|we(?:['’]re| are)) hiring|hiring|urgent(?:ly)?(?: hiring| needed| required)?|wanted|looking for|job|role|position|opening)\s*[:!–—-]+\s*|^(?:now |we(?:['’]re| are) )hiring (?:an? )?/i;

/** Said about a job, not part of its name: for how long, when, in which language, for how much. The longer of two that start alike comes first. */
const ASIDE = String.raw`remote|hybrid|on-?site|in[- ]office|full[- ]?time|part[- ]?time|fractional|contract(?:or)?|fixed[- ]term|temporary|permanent|freelance|\d+ months?|based in [^,|]+|[\p{L}-]+[- ](?:speaking|speaker|fluency)|(?:weekend|night|day|morning|evening|late)[- ]shifts?|immediate(?:ly)?|start|urgent(?:ly)?|asap|joiners?|all levels|hiring|expressions? of interest|(?:(?:summer|winter|spring|fall|autumn)\s+)?20\d\d|apac|apj|emea|latam|amer|anz|aunz|cee|dach|asean|usa?|uk\s?[&/]\s?i|uk|eu|[mfwhdx](?:\/[mfwhdx]){1,3}|~?\d+\+?(?:\s*[-–]\s*\d+\+?)?\s*(?:yoe|years?|yrs?)|[^,|$€£₹]*[$€£₹][^,|]*|[a-z]{0,4}-?\d{3,}`;
const HAS_ASIDE = new RegExp(String.raw`(?<![\p{L}\d])(?:${ASIDE}|shifts?|weekends?|rotations?)(?![\p{L}\d])`, "iu");
const NEXT_ASIDE = new RegExp(String.raw`^(?:${ASIDE})(?:[\s/,&+-]+|$)`, "iu");
/** "Remote, 6 months": nothing else. One after the other, never back: as a single pattern this could go on forever. */
function allAside(s: string): boolean {
  let rest = s;
  for (let m = rest.match(NEXT_ASIDE); rest && m; m = rest.match(NEXT_ASIDE)) rest = rest.slice(m[0].length);
  return !rest && s !== "";
}
/** In brackets, a place, a level or "AU, NZ, SG" is one too. "(Backend)" and "(Go)" say what the job is. */
const inBrackets = (s: string) =>
  s.length > 25 || !s || HAS_ASIDE.test(s) || /^(?:summer|winter|spring|fall|autumn|L\d|[A-Z]\d+)$/i.test(s) || /^(?:(?:senior|staff|junior|mid|principal|lead|I{1,3}|IV|V)\b[\s/,&-]*)+$/i.test(s) || (/^[A-Z]{2,4}(?:\s*[,/]\s*[A-Z]{2,4})+$/.test(s) && !/\b(?:AI|ML|QA|UI|UX|API|SQL|CI|CD)\b/.test(s)) || placesIn(s, { cities: true }).codes.size > 0;

const LAST_PART = /^(.*\S)\s*(?:\s[-–—|]\s|[-–—]\s|[,:|]|\s–|\s—)\s*([^,:|]+?)\s*$/;
/** The title as somebody would say it: without the place, the hours, the reference number. */
function tidy(title: string): string {
  let t = title.replace(/(\s*)[([]([^)\]]*)[)\]]?/g, (_, gap: string, inside: string) => (inBrackets(inside.trim()) ? " " : `${gap}(${inside.trim()})`)).replace(/\s+/g, " ").trim();
  for (let cut = t.match(LAST_PART); cut && (allAside(cut[2]) || onlyPlaces(cut[2])); cut = t.match(LAST_PART)) t = cut[1];
  t = t.replace(/\s+([,:;)])/g, "$1").replace(/[\s,:;–—|-]+$/, "").replace(/\s+(?:role|position|job|opening|wanted|needed|required)$/i, "");
  // "Senior Backend Engineers" is a job for one
  const head = headOf(t);
  return PLURAL.test(head) && !/\bof\b/i.test(head) ? head.replace(PLURAL, "$1") + t.slice(head.length) : t;
}
const headOf = (s: string) => s.split(/\s*[,:(|]|\s[-–—]\s/)[0];
/** One job by itself: "Backend Engineer", "Head of Data", "Senior Full Stack". One word is a job only as "SRE". */
function isRole(part: string): boolean {
  const s = headOf(tidy(part));
  if ((!/\s/.test(s) && !(s.length > 1 && s === s.toUpperCase())) || INTERN_ONLY.test(s) || RANK_ONLY.test(s)) return false;
  return ENDS_IN_NOUN.test(s) || /^(?:head|director|vp|vice president|chief|member) of\b/i.test(s) || (LEVEL.test(s) && readTitle(s).work !== null);
}

/** The jobs in a title that lists several, as they stand there. `sure` = no doubt that it does. */
function listed(title: string): { jobs: string[]; sure: boolean } {
  const inside: string[] = [];
  const flat = title.replace(/\([^)]*\)/g, (m) => `\u0001${inside.push(m) - 1}\u0002`); // commas in there don't separate jobs
  const back = (s: string) => s.replace(/\u0001(\d+)\u0002/g, (_, i: string) => inside[Number(i)]).trim();
  const roles = (parts: string[]) => parts.map(back).filter(isRole);
  const slashed = (p: string) => {
    const sides = p.split(/\s*\/\s*/);
    return sides.length > 1 && sides.every((s) => isRole(back(s))) ? sides : [p];
  };
  const strong = roles(flat.split(/\s*[;|]\s*|\s\+\s/).flatMap(slashed));
  if (strong.length > 1) return { jobs: strong, sure: true };
  const parts = flat.split(/\s*,\s*/);
  if (parts.length > 1 && parts.every((p) => ONLY_NOUN.test(p))) return { jobs: parts, sure: true }; // "Engineers, Designers, PMs"
  if (parts.length === 1) return { jobs: roles(flat.split(/\s(?:&|and|or)\s/i).flatMap(slashed)), sure: true };
  const first = back(parts[0]);
  // What a manager manages and what an intern does isn't another job
  const jobs = RANK_ONLY.test(first) || INTERN_ONLY.test(headOf(tidy(first))) ? [] : roles(parts.flatMap(slashed));
  if (jobs.length > 2) return { jobs, sure: true };
  // "Solution Architect, Team Lead" is one job as often as two, and its first words are right either way
  return { jobs: isRole(first) ? jobs : [], sure: false };
}

/** Leaves out the smallest detail: what's in the last brackets, then the last subdivision, then all but the job. */
function shorter(name: string): string {
  const bare = name.replace(/\s*\([^()]*\)$/, "");
  if (bare !== name) return bare;
  const [, before, after] = name.match(/^(.*\S)(?:\s[-–—|]\s|:\s)(.*)$/) ?? [];
  if (!before) return name.split(/\s*,\s*/)[0];
  return !isRole(before) && isRole(after) ? after : before; // "Year at Acme - Software Engineer"
}
/** As much of a job's name as fits. "Senior Manager" alone would say nothing, so that stays long. */
export function shortRole(name: string, max: number): string {
  let s = name;
  while (s.length > max) {
    const next = shorter(s);
    if (next === s || RANK_ONLY.test(next)) break;
    s = next;
  }
  return s;
}

/**
 * What to call a job in a sentence ("the … role"), or null when the title names none, like "Open roles". Of
 * several jobs in one title it's the one that fits what somebody looks for.
 */
export function spokenRole(title: string, targets: TargetRole[] = [], company = ""): string | null {
  const line = singleLine(title);
  const announced = ANNOUNCED.test(line);
  let text = (announced ? line.replace(ANNOUNCED, "").replace(/^([^(]*)\)\s*$/, "$1") : line).replace(CALL, "").trim();
  if (company.trim()) {
    // "Backend Engineer at Acme" and "Acme | Backend Engineer", but not "Software Engineer, Acme Pay"
    const own = company.trim().replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    text = text.replace(new RegExp(String.raw`(?:\s(?:at|@|[-–—|])|[,:|])\s*${own}(?:\s*\([^)]*\))?$`, "i"), "").replace(new RegExp(String.raw`^${own}\s*(?:[-–—|:]\s+)`, "i"), "");
  }
  const { jobs, sure } = listed(text);
  let name = tidy(text.split(/\s*;\s*/)[0]);
  if (jobs.length > 1) {
    const fit = (s: string) => {
      const t = readTitle(s);
      return targets.some((r) => t.roles.includes(r)) ? 3 : targets.some((r) => WORK_OF[r] === t.work) ? (t.roles.length ? 2 : 1) : 0;
    };
    const above = (s: string) => Number(["senior", "top"].includes(readTitle(s).level ?? ""));
    const all = jobs.map((j) => ({ name: tidy(j), fit: fit(j) }));
    const best = sure ? all.sort((a, b) => b.fit - a.fit || above(a.name) - above(b.name))[0] : ((!all[0].fit && all.find((j) => j.fit === 3)) || all[0]);
    if (sure && targets.length && !best.fit) return null;
    name = best.name;
  } else if (announced) return null;
  name = shortRole(name, 60);
  const plain = name.replace(/\([^)]*\)/g, "");
  if (name.length > 90 || RANK_ONLY.test(name) || !/^[\p{L}.\d]/u.test(name) || !/\p{L}{2}/u.test(name) || /[\\^$*{}<>=~`?!]/.test(name) || NO_ROLE.test(plain) || /\b(?:who|you|your|we|our|is|are)\b/.test(plain)) return null;
  return name;
}

const LINES: Record<Exclude<Work, "other">, { role: string; label: string; person: string; helper: string }> = {
  build: { role: "an engineering role", label: "Engineering role", person: "Engineer", helper: "dev" },
  design: { role: "a design role", label: "Design role", person: "Designer", helper: "designer" },
  product: { role: "a product role", label: "Product role", person: "Product person", helper: "product person" },
};

export interface RoleWords {
  /** "Backend Engineer", or null when there's no job or its post names none. */
  name: string | null;
  /** For a sentence: "the Backend Engineer role", else what the sender looks for: "a design role". */
  role: string;
  /** For a subject line: "Backend Engineer", "Internship", "Design role". */
  label: string;
  /** What the sender is: "Engineer", "Designer". */
  person: string;
  helper: string;
}

/** The job, and what the sender does, in words that fit a sentence. */
export function roleInWords(job: { title: string } | undefined, sender: { targetRoles?: TargetRole[]; experienceLevel?: string }, company?: string): RoleWords {
  const name = job ? spokenRole(job.title, sender.targetRoles, company) : null;
  // By the first role they picked
  const line = LINES[(WORK_OF[sender.targetRoles?.[0] ?? "sde"] ?? "build") as Exclude<Work, "other">];
  const fresher = sender.experienceLevel === "fresher";
  return {
    name,
    role: name ? `the ${name} role` : fresher ? "an internship or junior role" : line.role,
    label: name ? name.replace(/^\p{Ll}(?=\p{Ll}*(?!\p{L}))/u, (c) => c.toUpperCase()) : fresher ? "Internship" : line.label,
    person: fresher ? "Intern" : line.person,
    helper: line.helper,
  };
}
