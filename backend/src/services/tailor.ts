/**
 * Tailored resume content for one job: the same true facts, reordered and reworded so the most
 * relevant skills and projects come first and the job's own words are used where they honestly
 * apply. Nothing is invented: Claude may only rephrase what's in the profile, and the result is
 * checked against it (unknown projects, employers or skills are dropped). Rendering this to a PDF
 * uses a template the user picks; this module only decides what goes on the page.
 */
import { extractSkills, normalizeSkills, rankProjects, type EducationItem, type ExperienceItem } from "shared";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { db, schema } from "db";
import { aiEnabled } from "../config";
import { notFound } from "../lib/errors";
import { aiStructured } from "../lib/llm";
import { assertQuota, incrementUsage } from "./usage";

type User = typeof schema.users.$inferSelect;
type Profile = typeof schema.profiles.$inferSelect;
type Job = typeof schema.jobs.$inferSelect;

export interface TailoredResume {
  name: string;
  email: string;
  links: Profile["links"];
  headline: string;
  summary: string;
  skills: { relevant: string[]; other: string[] };
  projects: { name: string; technologies: string[]; bullets: string[]; url?: string }[];
  experience: (ExperienceItem & { bullets: string[] })[];
  education: EducationItem[];
  keywords: { covered: string[]; missing: string[] };
  forJob: { id: string; title: string; company: string };
  source: "ai" | "fallback";
}

const AiSchema = z.object({
  headline: z.string(),
  summary: z.string(),
  projects: z.array(z.object({ name: z.string(), bullets: z.array(z.string()).max(4) })),
  experience: z.array(z.object({ company: z.string(), title: z.string(), bullets: z.array(z.string()).max(4) })),
});

const sentences = (text?: string) =>
  (text ?? "")
    .split(/(?<=[.!?])\s+|\n+|•/)
    .map((s) => s.trim().replace(/^[-–•]\s*/, ""))
    .filter((s) => s.length > 3);

/** Deterministic tailoring: reorder, keep wording. */
export function tailorFallback(user: Pick<User, "name" | "email">, profile: Profile, job: Job): Omit<TailoredResume, "source"> {
  const target = `${job.title}\n${job.description}\n${job.tags.join(", ")}`;
  const jobSkills = normalizeSkills([...extractSkills(target), ...job.tags]);
  const mine = normalizeSkills(profile.skills);
  const jobSet = new Set(jobSkills);
  const relevant = mine.filter((s) => jobSet.has(s));
  const other = mine.filter((s) => !jobSet.has(s));
  const projects = rankProjects(profile.projects, target)
    .slice(0, 4)
    .map(({ project }) => ({
      name: project.name,
      url: project.url,
      technologies: [...project.technologies].sort((a, b) => Number(jobSet.has(normalizeSkills([b])[0])) - Number(jobSet.has(normalizeSkills([a])[0]))),
      bullets: (project.highlights?.length ? project.highlights : sentences(project.description)).slice(0, 3),
    }));
  const experience = profile.experience.map((e) => ({ ...e, bullets: sentences(e.description).slice(0, 4) }));
  const role = job.title.replace(/\s*[-–(].*$/, "");
  return {
    name: user.name,
    email: user.email,
    links: profile.links,
    headline: profile.headline || `${role} candidate`,
    summary: profile.summary || [`${profile.experienceLevel === "fresher" ? "Early-career" : `${profile.yearsExperience}+ years`} ${role.toLowerCase()}`, relevant.length ? `working with ${relevant.slice(0, 4).join(", ")}` : ""].filter(Boolean).join(" ") + ".",
    skills: { relevant, other },
    projects,
    experience,
    education: profile.education,
    keywords: { covered: relevant, missing: jobSkills.filter((s) => !mine.includes(s)).slice(0, 10) },
    forJob: { id: job.id, title: job.title, company: job.companyName },
  };
}

/** Keep only what the profile backs up: known projects and employers, bullets that aren't empty. */
export function guardAgainstInvention(base: Omit<TailoredResume, "source">, ai: z.infer<typeof AiSchema>): Omit<TailoredResume, "source"> {
  const byName = new Map(base.projects.map((p) => [p.name.toLowerCase(), p]));
  const projects = ai.projects
    .filter((p) => byName.has(p.name.toLowerCase()))
    .map((p) => ({ ...byName.get(p.name.toLowerCase())!, bullets: p.bullets.map((b) => b.trim()).filter(Boolean) }))
    .map((p) => (p.bullets.length ? p : byName.get(p.name.toLowerCase())!));
  // Projects the model left out keep their original place at the end.
  for (const p of base.projects) if (!projects.some((x) => x.name === p.name)) projects.push(p);
  const experience = base.experience.map((e) => {
    const rewrite = ai.experience.find((x) => x.company.toLowerCase() === e.company.toLowerCase() && x.title.toLowerCase() === e.title.toLowerCase());
    const bullets = rewrite?.bullets.map((b) => b.trim()).filter(Boolean) ?? [];
    return bullets.length ? { ...e, bullets } : e;
  });
  return { ...base, headline: ai.headline.trim() || base.headline, summary: ai.summary.trim() || base.summary, projects, experience };
}

export async function tailorResume(user: User, jobId: string): Promise<TailoredResume> {
  const [job] = await db.select().from(schema.jobs).where(eq(schema.jobs.id, jobId));
  if (!job) throw notFound("Job not found");
  const [profile] = await db.select().from(schema.profiles).where(eq(schema.profiles.userId, user.id));
  if (!profile) throw notFound("Profile not found");
  const base = tailorFallback(user, profile, job);
  if (aiEnabled()) await assertQuota(user, "ai_drafts");
  const { data, source } = await aiStructured({
    task: "tailor_resume",
    schema: AiSchema,
    system: `You tailor a resume to one job without lying. Rules:
- Use ONLY facts in <candidate>. Never add a project, employer, skill, tool, number or result that isn't there.
- You may reorder, shorten, and reword so the job's vocabulary is used where it truly applies (e.g. "built a chat over PDFs" → "built a RAG pipeline" only if it was one).
- headline: under 12 words. summary: 2 sentences, first person implied (no "I").
- projects: the given projects, most relevant first, 2-3 bullets each, starting with a strong verb, under 25 words each.
- experience: same companies and titles as given, 2-4 bullets each.`,
    prompt: `<job>${job.title} at ${job.companyName}\n${job.description.slice(0, 6000)}</job>
<candidate>${JSON.stringify({ headline: profile.headline, summary: profile.summary, level: profile.experienceLevel, years: profile.yearsExperience, skills: profile.skills, projects: profile.projects, experience: profile.experience })}</candidate>
<suggested_order>${base.projects.map((p) => p.name).join(", ")}</suggested_order>`,
    effort: "medium",
    maxTokens: 4000,
    fallback: () => ({ headline: base.headline, summary: base.summary, projects: base.projects.map((p) => ({ name: p.name, bullets: p.bullets })), experience: base.experience.map((e) => ({ company: e.company, title: e.title, bullets: e.bullets })) }),
  });
  if (source === "ai") await incrementUsage(user.id, "ai_drafts");
  return { ...(source === "ai" ? guardAgainstInvention(base, data) : base), source };
}
