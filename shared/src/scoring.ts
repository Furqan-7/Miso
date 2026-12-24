import { checkEligibility, cityMatches, jobAccess, workModeOf, type JobAccess } from "./location";
import { extractSkills, knownSkill, normalizeSkills, RELATED_SKILLS } from "./skills";
import { readTitle, WORK_OF, type JobTitle } from "./titles";
import type { EmploymentType, JobForMatching, MatchResult, PayPeriod, ProfileForMatching, TargetRole, WorkMode } from "./types";

/** The roles people can pick, as a description would put them. */
const SAID: Record<TargetRole, RegExp> = {
  sde: /\bsoftware (?:development )?(?:engineer|developer)/i,
  frontend: /\b(?:front[- ]?end|ui engineer|react developer|web developer)\b/i,
  backend: /\b(?:back[- ]?end|api engineer|server[- ]side|platform engineer)\b/i,
  fullstack: /\bfull[- ]?stack\b/i,
  ai_engineer: /\b(?:ai engineer|llms?|gen ?ai|generative ai|applied ai|ai\/ml|prompt engineer)\b/i,
  ml_engineer: /\b(?:machine learning|ml engineer|ml ?ops|data scientist|research engineer)\b/i,
  data_engineer: /\b(?:data engineer|analytics engineer|etl|data platform)\b/i,
  devops: /\b(?:devops|sre|site reliability|infrastructure engineer|cloud engineer)\b/i,
  mobile: /\b(?:android|ios|react native|flutter|mobile (?:app|engineer|developer)s?)\b/i,
  designer: /\b(?:designer|ui\/ux|product design)\b/i,
  product: /\bproduct (?:manager|owner)\b/i,
};

/** In a description only the words that can't mean anything else ("graduate degree", "our associates"). */
const JUNIOR_TEXT = /\b(?:entry[- ]level|new grads?|recent graduates?|freshers?|trainees?|junior)\b/i;

export function detectEmploymentType(text: string): EmploymentType | null {
  if (/\bintern(ship)?\b/i.test(text)) return "internship";
  if (/\b(freelance|freelancer)\b/i.test(text)) return "freelance";
  if (/\b(contract|contractor|c2c|1099)\b/i.test(text)) return "contract";
  if (/\b(full[- ]?time|permanent|fte)\b/i.test(text)) return "full_time";
  return null;
}

const PER_YEAR: Record<PayPeriod, number> = { hour: 2080, day: 260, week: 52, month: 12, year: 1 };

/** Best reading of a pay figure when the posting doesn't say per what. Null when it could be either. */
export function inferPayPeriod(amount: number, currency?: string | null): PayPeriod | null {
  if (currency === "INR") return amount >= 300_000 ? "year" : amount >= 3_000 && amount < 150_000 ? "month" : null;
  if (currency && ["USD", "EUR", "GBP", "CAD", "AUD", "SGD"].includes(currency)) return amount >= 20_000 ? "year" : amount >= 1_000 && amount <= 12_000 ? "month" : amount <= 250 ? "hour" : null;
  return null;
}

/** Yearly value, so ₹40,000/month and ₹4,80,000/year compare as equal. Null when the period is unknown. */
export function annualPay(amount: number, period: PayPeriod | null | undefined, currency?: string | null): number | null {
  const p = period ?? inferPayPeriod(amount, currency);
  return p ? amount * PER_YEAR[p] : null;
}

const NUMBER_WORDS = ["zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten", "eleven", "twelve"];
const NUMBER = `(?:\\d{1,2}|${NUMBER_WORDS.slice(1).join("|")})`;
const YEARS = new RegExp(`(?<![\\w$€£₹.,]|\\d[–-])(${NUMBER})\\s*(?:\\(\\d{1,2}\\)\\s*)?(\\+|plus\\b|or more\\b)?\\s*((?:-|–|—|to)\\s*${NUMBER}\\s*)?(\\+|plus\\b|or more\\b)?\\s*(?:years?|yrs?)\\b['’]?`, "gi");
/** What follows the years when they're about the job: "of", "in", "building", "spent"… */
const YEARS_OF = /^\s*,?\s*(?:\([^)]{0,40}\)\s*)?(?:or more\s+|minimum\s+)?(?:of|in|as|with|using|on|across|spent|[a-z]+ing|professional|relevant|related|hands[- ]on|industry|work|full[- ]?time|combined|proven|prior|post|experience|exp|software|total|minimum|required|direct|practical)\b|^\s*\((?:required|minimum)/i;
/** Years of study, of company history, or still to come. */
const NOT_ASKED = /^\s*(?:ago|old|from now|into|anniversary|vesting|cliff|warranty|contract|term|visa|lease|roadmap|out of)\b|^\s*in business\s*(?:[.,;]|$)|^\s*(?:of|in)\s+(?:\w+\s+){0,2}(?:university|college|education|schooling|school|stud(?:y|ies)|vesting|growth|history|operations?\s*[.,;]|funding|runway|parental|leave)\b/i;
/** "Over the past 10 years", "for more than 25 years": a stretch of time, not a requirement. */
const A_WHILE = /\b(?:for|within|during|after|every|(?:over|in|across) the)\s+(?:(?:the|last|past|next|first|coming|more than|over|nearly|almost|about)\s+)*$|\b(?:last|past|next|first|coming)\s+$/i;
const ABOUT_US = /\b(?:we|our|us|founders?|founded|company|leadership team|team has|built on|building on|backed by)\b/i;
const ASKS = /\b(?:you|you['’]ll|you['’]ve|must|require[sd]?|requirements?|need|want|target(?:ing)?|looking for|seeking|should|ideal(?:ly)?|candidates?|someone|qualifications?|bring)\b/i;
const AT_LEAST = "at least|a minimum of|minimum(?: of)?|min\\.?";
/** Nothing before the number but "at least", "you have" or the name of a skill: it opens a requirement. */
const OPENS = new RegExp(`^\\W*(?:(?:usually|typically|ideally|about|around|roughly|${AT_LEAST}|have|has|having|with|brings?|you have|you bring|over|more than)\\s*)*$|[:(]\\s*(?:${AT_LEAST})?\\s*$|\\b(?:${AT_LEAST})\\s*$`, "i");
const AT_LEAST_BEFORE = new RegExp(`\\b(?:${AT_LEAST})\\s*$`, "i");
const AT_MOST = /\b(?:up to|less than|under|fewer than|max(?:imum)?(?: of)?|no more than)\s*$/i;

/** "3+ years of management experience" says nothing about somebody's years of doing the work. */
const LEADING = /^[^.;,\n]{0,40}\b(?:people[- ]management|management experience|managing|leading|leadership|manag\w+ (?:a |an )?(?:teams?|people|engineers?|managers?)|(?:tech|team) lead)/i;

/** Years of experience asked for: "3+ years", "2–4 years of full-cycle recruiting", "at least five years in a technical role". */
function askedYears(text: string): { years: number; leading: boolean } | null {
  let first: { years: number; leading: boolean } | null = null;
  for (const m of text.matchAll(YEARS)) {
    const start = Math.max(...["\n", ". ", "•"].map((s) => text.lastIndexOf(s, m.index - 1))) + 1;
    const before = text.slice(start, m.index);
    const after = text.slice(m.index + m[0].length).split(/\n|\. |•/)[0];
    if (NOT_ASKED.test(after)) continue;
    const opens = OPENS.test(before);
    const asked = ASKS.test(before);
    const about = YEARS_OF.test(after) || /\bexperience\b/i.test(before) || /^[^;]{0,90}\bexperience\b/i.test(after);
    // "Over the past 10 years we…" and "our founders have 20 years of experience" are about the company
    const theirs = !asked && (A_WHILE.test(before) || ABOUT_US.test(before) || (!opens && /^.{0,80}\b(?:we|our)\b/i.test(after)));
    const enough = m[2] || m[3] || m[4] || AT_LEAST_BEFORE.test(before);
    if (theirs || !(about || (enough && (opens || asked)))) continue;
    if (AT_MOST.test(before)) return { years: 0, leading: false };
    const years = /^\d/.test(m[1]) ? Number(m[1]) : NUMBER_WORDS.indexOf(m[1].toLowerCase());
    if (years >= 30) continue;
    const found = { years, leading: LEADING.test(after) };
    if (!found.leading) return found;
    first ??= found; // years of leading people only count when that's all they ask for
  }
  return first;
}
export const detectRequiredYears = (text: string): number | null => askedYears(text)?.years ?? null;

/** Everything a posting says that matters for a match, whoever looks at it. */
export interface JobFacts {
  skills: string[];
  tags: string[];
  title: JobTitle;
  /** Roles the description talks about. */
  said: TargetRole[];
  years: { years: number; leading: boolean } | null;
  junior: boolean;
  mode: WorkMode | null;
  access: JobAccess;
  employmentType: EmploymentType | null;
}

/** Read a posting once: comparing the result with a profile is then a hundred times quicker than reading it again. */
export function readJob(job: JobForMatching): JobFacts {
  const tags = job.tags ?? [];
  const mode = workModeOf(job);
  const years = askedYears(job.description);
  const start = job.description.slice(0, 1500);
  const early = job.description.slice(0, 600);
  const title = readTitle(job.title);
  const junior = !((years?.years ?? 0) > 2) && (title.level === "junior" || (!title.level && JUNIOR_TEXT.test(early) && !/\bif you(?:['’]re| are)\b/i.test(early)));
  return {
    // A tag can be anything ("8570 Consumer Network - Eng"), so only the skills among them count
    skills: [...new Set([...extractSkills(`${job.title}\n${job.description}`, job.company), ...tags.map(knownSkill).filter((s): s is string => s !== null)])],
    tags,
    title,
    said: (Object.keys(SAID) as TargetRole[]).filter((r) => SAID[r].test(start)),
    years,
    junior,
    mode,
    access: jobAccess({ ...job, workMode: mode }),
    employmentType: job.employmentType ?? detectEmploymentType(`${job.title} ${job.description.slice(0, 800)}`),
  };
}

function clamp(n: number, lo = 0, hi = 100) {
  return Math.max(lo, Math.min(hi, n));
}

/** A job outside every role somebody picked stays below what the dashboard and campaigns take. */
const OUTSIDE_ROLES = 35;
/** A job far above somebody's experience can be looked at, but isn't one to spend a cold email on. */
const FAR_ABOVE = 55;

/**
 * Deterministic 0–100 match score with human-readable reasons.
 * Weights: skills 45, role 20, seniority 15, location/work-mode 10, employment type 5, compensation 5.
 */
export function scoreJob(profile: ProfileForMatching, job: JobForMatching, facts: JobFacts = readJob(job)): MatchResult {
  const mySkills = new Set(normalizeSkills(profile.skills));
  const mine = new Map([...mySkills].map((s) => [s.toLowerCase(), s]));
  // Tools we have no entry for still count when the job tags them and the user lists them
  const jobSkills = [...new Set([...facts.skills, ...facts.tags.map((t) => mine.get(t.trim().toLowerCase())).filter((s): s is string => Boolean(s))])];
  const reasons: string[] = [];
  const breakdown: Record<string, number> = {};

  // ---- Skills (45)
  const matched: string[] = [];
  const partial: string[] = [];
  const missing: string[] = [];
  for (const s of jobSkills) {
    if (mySkills.has(s)) matched.push(s);
    else if ((RELATED_SKILLS[s] ?? []).some((r) => mySkills.has(r))) partial.push(s);
    else missing.push(s);
  }
  let skillScore: number;
  if (jobSkills.length === 0) {
    skillScore = 22; // unknown requirements: neutral
  } else {
    const ratio = (matched.length + partial.length * 0.5) / jobSkills.length;
    // Reward absolute overlap too, so a long JD listing 20 tools isn't over-penalised.
    const absolute = Math.min(1, (matched.length + partial.length * 0.5) / 5);
    skillScore = 45 * (0.6 * ratio + 0.4 * absolute);
  }
  breakdown.skills = Math.round(skillScore);
  if (matched.length) reasons.push(`Matches your ${humanList(matched.slice(0, 4))}`);
  if (partial.length) reasons.push(`Related experience for ${humanList(partial.slice(0, 3))}`);

  // ---- Role (20)
  const wanted = profile.targetRoles;
  const { work, manages, level } = facts.title;
  const fits = wanted.find((r) => facts.title.roles.includes(r));
  const said = wanted.some((r) => facts.said.includes(r));
  let roleScore = 0;
  if (!wanted.length) roleScore = 10;
  else if (fits && !manages) {
    roleScore = 20;
    reasons.push(`Title fits your target role (${fits.replace("_", " ")})`);
  } else if (work && wanted.some((r) => WORK_OF[r] === work)) roleScore = manages ? 6 : said ? 14 : 10; // the same line of work, or leading it
  else if (!work && said) roleScore = 10;
  breakdown.role = roleScore;

  // ---- Seniority (15)
  const years = profile.yearsExperience;
  const fresher = profile.experienceLevel === "fresher";
  // What the title implies counts too: a "Staff Engineer" posting often names no years at all
  const implied = level === "top" ? 8 : level === "senior" ? 4 : 0;
  const asked = facts.years && !facts.years.leading ? facts.years.years : null;
  const needed = Math.max(implied, asked ?? 0);
  let seniority = 10;
  let farAbove = false;
  if (fresher) {
    if (facts.junior) { seniority = 15; reasons.push("Open to freshers / entry level"); }
    else if (implied) seniority = 0;
    else if (needed > 2) seniority = 2;
    farAbove = !facts.junior && needed > 2;
  } else {
    const gap = needed - years;
    seniority = gap >= 3 ? 3 : gap > 0 ? 8 : facts.junior && years > 3 ? 6 : asked !== null ? 15 : 13;
    farAbove = gap >= 3 && years < needed * 0.6;
    if (asked && years >= asked) reasons.push(`You meet the ${asked}+ years requirement`);
  }
  breakdown.seniority = seniority;

  // ---- Location / work mode (10)
  const prefs = profile.preferences;
  const { mode } = facts;
  let loc = 5;
  if (prefs.workModes.length && mode) {
    if (prefs.workModes.includes(mode)) {
      loc = 7;
      if (mode === "remote") reasons.push("Remote, as you prefer");
    } else loc = 1;
  }
  if (mode !== "remote" && prefs.cities.length && job.location) {
    const city = prefs.cities.find((c) => cityMatches(c, job.location!));
    if (city) { loc = 10; reasons.push(`Located in ${job.location.length > 60 ? city : job.location}`); }
    else if (mode === "onsite" || mode === "hybrid") loc = Math.min(loc, 2);
  } else if (mode === "remote" && prefs.workModes.includes("remote")) {
    loc = 10;
  }
  const eligible = checkEligibility(prefs, { ...job, workMode: mode }, facts.access);
  if (eligible.ok && eligible.headsUp) loc = Math.min(loc, 6);
  breakdown.location = loc;

  // ---- Employment type (5)
  const et = facts.employmentType;
  let etScore = 3;
  if (prefs.employmentTypes.length && et) etScore = prefs.employmentTypes.includes(et) ? 5 : 0;
  breakdown.employmentType = etScore;

  // ---- Compensation (5): only like with like (same currency, both turned into yearly pay)
  let comp = 3;
  const sameCurrency = Boolean(job.currency && job.currency === prefs.expectedComp?.currency);
  const want = sameCurrency && prefs.expectedComp?.min ? annualPay(prefs.expectedComp.min, prefs.expectedComp.period, job.currency) : null;
  const top = job.salaryMax ?? job.salaryMin;
  const offered = sameCurrency && top ? annualPay(top, job.salaryPeriod, job.currency) : null;
  if (want && offered) {
    comp = offered >= want ? 5 : offered >= want * 0.8 ? 3 : 0;
    if (comp !== 3) reasons.push(comp ? "Pay meets your expectation" : "Pays less than you're looking for");
  }
  breakdown.compensation = comp;

  // ---- Company size / industry bonus (up to +5, capped at 100)
  let bonus = 0;
  if (job.companySize && prefs.companySizes.includes(job.companySize)) bonus += 3;
  if (job.industry && prefs.industries.some((i) => job.industry!.toLowerCase().includes(i.toLowerCase()))) bonus += 2;
  breakdown.bonus = bonus;

  // Penalty for a hard mismatch in employment type (e.g. student wants internship, job is senior full-time)
  let total = skillScore + roleScore + seniority + loc + etScore + comp + bonus;
  if (prefs.employmentTypes.length === 1 && prefs.employmentTypes[0] === "internship" && et && et !== "internship") total -= 15;

  if (missing.length && missing.length <= 4) reasons.push(`Gaps: ${humanList(missing.slice(0, 3))}`);

  if (farAbove) {
    total = Math.min(total, FAR_ABOVE);
    reasons.push(asked && asked >= implied ? `They ask for ${asked}+ years of experience` : "More senior than your experience so far");
  }
  if (wanted.length && !roleScore) {
    total = Math.min(total, OUTSIDE_ROLES);
    reasons.unshift("Not one of the roles you're looking for");
  }

  // ---- Hard filter: a job this person isn't allowed to take can't be a good match
  if (!eligible.ok) {
    total = Math.min(total, 25);
    reasons.unshift(eligible.reason!);
  }

  return {
    score: Math.round(clamp(total)),
    reasons,
    matchedSkills: matched,
    missingSkills: missing,
    breakdown,
    eligible: eligible.ok,
    ...(eligible.reason ? { ineligibleReason: eligible.reason } : {}),
    ...(eligible.headsUp ? { headsUp: eligible.headsUp } : {}),
  };
}

export function humanList(items: string[]): string {
  if (items.length <= 1) return items.join("");
  return `${items.slice(0, -1).join(", ")} and ${items[items.length - 1]}`;
}
