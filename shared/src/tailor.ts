import { numbersIn, splitSentences } from "./facts";
import { rankProjects } from "./projectMatch";
import { tidyText } from "./safeText";
import { extractSkills, normalizeSkill, skillNames, skillsNamed } from "./skills";
import type { EducationItem, ExperienceItem, Project } from "./types";

export interface TailorProfile {
  name: string;
  email?: string;
  phone?: string;
  headline?: string;
  summary?: string;
  skills: string[];
  projects: Project[];
  experience: ExperienceItem[];
  education: EducationItem[];
  links: { github?: string; linkedin?: string; portfolio?: string };
}

/** A line of the tailored resume next to the line it came from. */
export interface TailoredLine {
  id: string;
  text: string;
  original: string;
}

export interface TailoredResume {
  headline: string;
  summary: TailoredLine | null;
  skills: string[];
  experience: { company: string; title: string; start?: string; end?: string; lines: TailoredLine[] }[];
  projects: { name: string; url?: string; technologies: string[]; lines: TailoredLine[] }[];
  education: EducationItem[];
  changes: TailorChange[];
  /** Asked for in the job post, not in the resume. Shown to the user, never added. */
  missing: string[];
}

export interface TailorChange {
  kind: "moved" | "reworded";
  /** The reworded line, so it can be put back. */
  id?: string;
  where: string;
  before: string;
  after: string;
  why: string;
}

/** Each bullet or sentence on its own. A new line starts a new one, unless the text just wrapped. */
const lines = (text?: string | null): string[] =>
  tidyText(text ?? "", 30_000)
    .split(/\n(?=\n?(?:[•*▪◦●‣-]\s|[\p{Lu}\d"“(]))/u)
    .flatMap((part) => splitSentences(part.replace(/\s+/g, " ").trim().replace(/^[•\-*▪◦●‣]\s*/, "")))
    .filter((l) => l.length > 2);

/** What the user wrote about a project: the description, then the bullets that aren't in it yet. */
const projectLines = (p: Project): string[] => [...lines(p.description), ...(p.highlights ?? []).filter((h) => !p.description.includes(h.replace(/[.\s]+$/, ""))).flatMap(lines)];

/** Put what matters for this job first. Nothing is added: every line is copied from the profile. */
export function tailorResume(p: TailorProfile, job: { title: string; company: string; description: string }): TailoredResume {
  const target = `${job.title} ${job.description}`;
  const wanted = extractSkills(target);
  const want = new Set(wanted);
  const mine = skillNames(p.skills);
  const wants = (skill: string) => want.has(normalizeSkill(skill));
  const relevance = (text: string) => extractSkills(text).filter((s) => want.has(s)).length;
  const changes: TailorChange[] = [];

  const skills = [...mine.filter(wants), ...mine.filter((s) => !wants(s))];
  const moved = mine.filter((s, i) => wants(s) && skills.indexOf(s) < i);
  if (moved.length) changes.push({ kind: "moved", where: "Skills", before: mine.slice(0, 8).join(", "), after: skills.slice(0, 8).join(", "), why: `${job.company} asks for ${moved.slice(0, 5).join(", ")}, so they come first` });

  const sortLines = (id: string, where: string, list: string[]) => {
    const original = list.map((t, i) => ({ id: `${id}.${i}`, text: t, original: t }));
    const sorted = original.map((l, i) => ({ l, i, n: relevance(l.text) })).sort((a, b) => b.n - a.n || a.i - b.i).map((x) => x.l);
    if (sorted.length > 1 && sorted[0].id !== original[0].id) changes.push({ kind: "moved", where, before: original[0].text, after: sorted[0].text, why: "This line is closest to the job, so it comes first" });
    return sorted;
  };

  // Work history stays in date order; only the lines inside each job move
  const experience = p.experience.map((e, i) => ({ company: e.company, title: e.title, start: e.start, end: e.end, lines: sortLines(`e${i}`, `${e.title} at ${e.company}`, lines(e.description)) }));

  const ranked = rankProjects(p.projects, target).map((r) => r.project);
  if (ranked.length > 1 && ranked[0].name !== p.projects[0].name) changes.push({ kind: "moved", where: "Projects", before: p.projects[0].name, after: ranked[0].name, why: `${ranked[0].name} is closest to this job` });
  const projects = ranked.map((r) => ({ name: r.name, url: r.url, technologies: [...r.technologies].sort((a, b) => Number(wants(b)) - Number(wants(a))), lines: sortLines(`p${p.projects.indexOf(r)}`, r.name, projectLines(r)) }));

  const have = new Set([...mine.map(normalizeSkill), ...extractSkills([p.summary, ...p.projects.map((x) => `${x.description} ${x.technologies.join(", ")}`), ...p.experience.map((x) => `${x.description} ${(x.technologies ?? []).join(", ")}`)].join("\n"))]);
  return {
    headline: p.headline ?? "",
    summary: p.summary?.trim() ? { id: "s", text: p.summary.trim(), original: p.summary.trim() } : null,
    skills,
    experience,
    projects,
    education: p.education,
    changes,
    missing: wanted.filter((s) => !have.has(s)),
  };
}

/** Words that promote someone: "helped build" may never turn into "led". */
const STRONG = /\b(led|lead|leading|managed|headed|directed|owned|owner|architected|founded|co-?founded|spearheaded|pioneered|mentored|hired|expert|expertise|senior|principal|award|awarded|first|best|top|record|sole|single-handedly|solely|extensive|proven|world-class|industry-leading|significantly|dramatically|massive(?:ly)?|professional)\b/gi;

/**
 * Does a reworded line say only what the original says? New numbers, tools, names or bigger claims
 * are refused, and the original line stays.
 */
export function sameFacts(original: string, reworded: string, entry = ""): { ok: true } | { ok: false; problem: string } {
  const text = reworded.trim();
  if (text.length < 5) return { ok: false, problem: "Empty line" };
  if (text.length > Math.max(120, original.length * 1.7)) return { ok: false, problem: "Much longer than the original" };
  const context = `${original} ${entry}`;
  const [before, after] = [numbersIn(original), numbersIn(text)];
  const newNumber = after.find((n) => !before.some((x) => x.value === n.value));
  if (newNumber) return { ok: false, problem: `Adds a number: ${newNumber.raw}` };
  const lost = before.find((n) => !after.some((x) => x.value === n.value));
  if (lost) return { ok: false, problem: `Drops a number: ${lost.raw}` };
  // "CI/CD" for Jenkins says less, and that's fine. "GitHub Actions" for Jenkins is another tool
  const known = new Set([...skillsNamed(context), ...extractSkills(context)]);
  const newSkill = skillsNamed(text).find((s) => !known.has(s));
  if (newSkill) return { ok: false, problem: `Adds a skill: ${newSkill}` };
  const lower = ` ${context.toLowerCase().replace(/[^\p{L}\d]+/gu, " ")} `;
  const bigger = [...text.matchAll(STRONG)].find((m) => !lower.includes(` ${m[0].toLowerCase()} `));
  if (bigger) return { ok: false, problem: `Makes a bigger claim: "${bigger[0]}"` };
  const names = [...text.matchAll(/(?<=[\p{L}\d,;:)]\s)\p{Lu}[\p{L}\d&'’-]+/gu)].map((m) => m[0].replace(/['’]s$/, ""));
  const newName = names.find((n) => !lower.includes(` ${n.toLowerCase().replace(/[^\p{L}\d]+/gu, " ").trim()} `));
  if (newName) return { ok: false, problem: `Adds a name: ${newName}` };
  // At least a third of the original's own words have to survive, so it's still the same statement
  const own = (s: string) => new Set(s.toLowerCase().split(/[^\p{L}\d]+/u).filter((w) => w.length > 3).map((w) => w.replace(/(?:ing|ed|es|s)$/, "")));
  const a = own(original);
  const kept = [...own(text)].filter((w) => a.has(w)).length;
  if (a.size >= 3 && kept / a.size < 0.34) return { ok: false, problem: "Says something else than the original" };
  return { ok: true };
}

/** Apply reworded lines that pass `sameFacts`; everything else keeps the original wording. */
export function applyRewording(r: TailoredResume, reworded: { id: string; text: string; why?: string }[]): { resume: TailoredResume; refused: { id: string; text: string; problem: string }[] } {
  const byId = new Map(reworded.map((x) => [x.id, x]));
  const refused: { id: string; text: string; problem: string }[] = [];
  const changes = [...r.changes];
  const apply = (l: TailoredLine, where: string, entry: string): TailoredLine => {
    const w = byId.get(l.id);
    const text = w?.text.replace(/\s+/g, " ").trim();
    if (!w || !text || text === l.original) return l;
    const check = sameFacts(l.original, text, entry);
    if (!check.ok) {
      refused.push({ id: l.id, text, problem: check.problem });
      return l;
    }
    changes.push({ kind: "reworded", id: l.id, where, before: l.original, after: text, why: w.why?.trim() || "Uses the job's own words for the same work" });
    return { ...l, text };
  };
  const resume: TailoredResume = {
    ...r,
    summary: r.summary ? apply(r.summary, "Summary", r.skills.join(", ")) : null,
    experience: r.experience.map((e) => ({ ...e, lines: e.lines.map((l) => apply(l, `${e.title} at ${e.company}`, `${e.title} ${e.company}`)) })),
    projects: r.projects.map((p) => ({ ...p, lines: p.lines.map((l) => apply(l, p.name, `${p.name} ${p.technologies.join(", ")}`)) })),
    changes,
  };
  return { resume, refused };
}

/** Put lines back the way the user wrote them. */
export function undoRewording(r: TailoredResume, ids: string[]): TailoredResume {
  const back = (l: TailoredLine) => (ids.includes(l.id) ? { ...l, text: l.original } : l);
  return {
    ...r,
    summary: r.summary ? back(r.summary) : null,
    experience: r.experience.map((e) => ({ ...e, lines: e.lines.map(back) })),
    projects: r.projects.map((p) => ({ ...p, lines: p.lines.map(back) })),
    changes: r.changes.filter((c) => !c.id || !ids.includes(c.id)),
  };
}
