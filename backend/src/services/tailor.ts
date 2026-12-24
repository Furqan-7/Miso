import { applyRewording, tailorResume, undoRewording, type TailoredLine, type TailoredResume, type TailorProfile } from "shared";
import { and, eq } from "drizzle-orm";
import { z } from "zod";
import type { SessionUser } from "../lib/auth";
import { db, schema } from "db";
import { badRequest, notFound } from "../lib/errors";
import { aiStructured } from "../lib/llm";
import { UNTRUSTED_RULE, untrusted } from "../lib/untrusted";
import { resumePdf } from "./resumePdf";
import { incrementUsage, spendQuota } from "./usage";

type Row = typeof schema.tailoredResumes.$inferSelect;
export type Tailored = Row & { /** The profile changed since, so this may leave something out. */ stale: boolean };

const RewordSchema = z.object({
  lines: z.array(z.object({ id: z.string(), text: z.string(), why: z.string().describe("Under 12 words: which part of the job post this wording matches") })),
});

const withAge = (row: Row, profileChanged: Date): Tailored => ({ ...row, stale: profileChanged > row.updatedAt });

async function load(user: SessionUser, jobId: string) {
  const [job] = await db.select().from(schema.jobs).where(eq(schema.jobs.id, jobId));
  if (!job) throw notFound("Job not found");
  const [profile] = await db.select().from(schema.profiles).where(eq(schema.profiles.userId, user.id));
  if (!profile) throw notFound("Profile not found");
  const [row] = await db.select().from(schema.tailoredResumes).where(and(eq(schema.tailoredResumes.userId, user.id), eq(schema.tailoredResumes.jobId, jobId)));
  return { job, profile, row };
}

export async function tailoredFor(user: SessionUser, jobId: string): Promise<Tailored | null> {
  const { profile, row } = await load(user, jobId);
  return row ? withAge(row, profile.updatedAt) : null;
}

/**
 * The user's own resume, arranged and worded for one job. Every line comes from the profile: the AI may
 * only suggest other words, and a suggestion with a new number, name, skill or bigger claim is refused.
 */
export async function tailorFor(user: SessionUser, jobId: string): Promise<{ resume: Tailored; refused: number }> {
  const { job, profile } = await load(user, jobId);
  if (!profile.projects.length && !profile.experience.length) throw badRequest("Add your resume first: there's nothing to tailor yet.");
  const me: TailorProfile = {
    name: user.name,
    email: user.email,
    phone: user.phone ?? undefined,
    headline: profile.headline ?? undefined,
    summary: profile.summary ?? undefined,
    skills: profile.skills,
    projects: profile.projects,
    experience: profile.experience,
    education: profile.education,
    links: profile.links,
  };
  const base = tailorResume(me, { title: job.title, company: job.companyName, description: job.description });
  await spendQuota(user, "ai_drafts");
  const lines = (where: string, list: TailoredLine[]) => list.map((l) => ({ id: l.id, where, text: l.original }));
  const all = [
    ...(base.summary ? lines("Summary", [base.summary]) : []),
    ...base.experience.flatMap((e) => lines(`${e.title} at ${e.company}`, e.lines)),
    ...base.projects.slice(0, 6).flatMap((p) => lines(`Project ${p.name}`, p.lines)),
  ].slice(0, 50);
  const { data, source } = await aiStructured({
    task: "tailor",
    schema: RewordSchema,
    system: `You reword lines of a resume so they use the words of a job post for work the person really did.
- Never change a fact. No new numbers, tools, employers, titles or results, and no stronger role ("helped" stays "helped").
- Keep every number that is in the line. Keep the length about the same. Start with a verb where the line does.
- Return only lines that get better. Leave the rest out. When unsure, leave it out.
${UNTRUSTED_RULE}`,
    prompt: `<resume_lines>\n${JSON.stringify(all)}\n</resume_lines>\n${untrusted("the job post", { title: job.title, description: job.description.slice(0, 5000) })}`,
    effort: "medium",
    fallback: () => ({ lines: [] }),
  });
  if (source === "fallback") await incrementUsage(user.id, "ai_drafts", -1);
  const { resume: content, refused } = applyRewording(base, data.lines);
  const [row] = await db
    .insert(schema.tailoredResumes)
    .values({ userId: user.id, jobId, content, source })
    .onConflictDoUpdate({ target: [schema.tailoredResumes.userId, schema.tailoredResumes.jobId], set: { content, source, updatedAt: new Date() } })
    .returning();
  return { resume: withAge(row, profile.updatedAt), refused: refused.length };
}

/** Put reworded lines back the way they were. */
export async function undoLines(user: SessionUser, jobId: string, ids: string[]): Promise<Tailored> {
  const { profile, row } = await load(user, jobId);
  if (!row) throw notFound("There's no tailored resume for this job yet");
  const [updated] = await db.update(schema.tailoredResumes).set({ content: undoRewording(row.content, ids) }).where(eq(schema.tailoredResumes.id, row.id)).returning();
  return withAge(updated, profile.updatedAt);
}

export const pdfOf = (user: SessionUser, content: TailoredResume, links: { github?: string; linkedin?: string; portfolio?: string }) => resumePdf(content, { name: user.name, email: user.email, phone: user.phone, links });

export async function tailoredPdf(user: SessionUser, jobId: string): Promise<Buffer> {
  const { profile, row } = await load(user, jobId);
  if (!row) throw notFound("There's no tailored resume for this job yet");
  return pdfOf(user, row.content, profile.links);
}
