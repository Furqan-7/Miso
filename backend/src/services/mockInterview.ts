/**
 * Mock interviews: practice the questions from an application's prep pack (or general questions
 * for your target role), answer one at a time by typing or by speaking (the browser transcribes),
 * and get feedback on each answer plus a summary. Claude gives the feedback; without AI a
 * rule-based coach checks structure, specifics and length so the feature still works.
 */
import { desc, eq } from "drizzle-orm";
import { extractSkills, normalizeSkills } from "shared";
import { z } from "zod";
import { db, schema } from "db";
import type { MockAnswer, MockQuestion } from "db/schema";
import { aiEnabled } from "../config";
import { badRequest, notFound } from "../lib/errors";
import { aiStructured } from "../lib/llm";
import { buildPrepPack } from "./prep";
import { assertQuota, incrementUsage } from "./usage";

type User = typeof schema.users.$inferSelect;
type Profile = typeof schema.profiles.$inferSelect;

const GENERAL: MockQuestion[] = [
  { question: "Tell me about yourself.", category: "behavioral", why: "The opener in almost every interview" },
  { question: "Walk me through a project you're proud of. What was hard about it?", category: "behavioral", why: "Tests depth and ownership" },
  { question: "Tell me about a time you disagreed with someone on your team. What happened?", category: "behavioral", why: "Collaboration" },
  { question: "Tell me about a bug that took you a long time to find. How did you find it?", category: "technical", why: "Debugging approach" },
  { question: "How would you design a URL shortener? What breaks first at 10× traffic?", category: "technical", why: "Basic system design" },
  { question: "Why do you want to work here?", category: "company", why: "Motivation and research" },
  { question: "Where do you want to be in two years?", category: "behavioral", why: "Growth and fit" },
];

export type Focus = "mixed" | "technical" | "behavioral";

/** Pick `count` questions, spread across categories unless a focus is asked for. */
export function pickQuestions(pool: MockQuestion[], focus: Focus, count: number): MockQuestion[] {
  const seen = new Set<string>();
  const unique = pool.filter((q) => !seen.has(q.question) && seen.add(q.question));
  if (focus !== "mixed") {
    // Questions in the focus first; top up with the rest if there aren't enough.
    const wanted = (q: MockQuestion) => (focus === "technical" ? q.category === "technical" : q.category !== "technical");
    return [...unique.filter(wanted), ...unique.filter((q) => !wanted(q))].slice(0, count);
  }
  const source = unique;
  // round-robin: behavioral, technical, company, …
  const buckets = ["behavioral", "technical", "company"].map((c) => source.filter((q) => q.category === c));
  const out: MockQuestion[] = [];
  while (out.length < count && buckets.some((b) => b.length)) for (const b of buckets) if (b.length && out.length < count) out.push(b.shift()!);
  return out;
}

export async function startMockInterview(user: User, opts: { applicationId?: string; focus: Focus; count: number }) {
  let title = "Practice interview";
  let pool: MockQuestion[] = GENERAL;
  if (opts.applicationId) {
    const [app] = await db.select().from(schema.applications).where(eq(schema.applications.id, opts.applicationId));
    if (!app || app.userId !== user.id) throw notFound("Application not found");
    const [company] = await db.select().from(schema.companies).where(eq(schema.companies.id, app.companyId));
    let [pack] = await db.select().from(schema.prepPacks).where(eq(schema.prepPacks.applicationId, app.id)).orderBy(desc(schema.prepPacks.createdAt)).limit(1);
    pack ??= await buildPrepPack(user.id, app.id);
    pool = [...pack.content.likelyQuestions.map((q) => ({ question: q.question, category: q.category, why: q.why })), ...GENERAL];
    title = `${app.roleTitle ?? "Interview"} at ${company?.name ?? "the company"}`;
  }
  const questions = pickQuestions(pool, opts.focus, opts.count);
  const [row] = await db.insert(schema.mockInterviews).values({ userId: user.id, applicationId: opts.applicationId ?? null, title, questions }).returning();
  return row;
}

// ---------------------------------------------------------------- feedback

const FeedbackSchema = z.object({
  score: z.number().int().min(0).max(10),
  strengths: z.array(z.string()).max(4),
  improvements: z.array(z.string()).max(4),
  betterAnswer: z.string(),
});

/** Rule-based coach used without AI: structure, specifics, numbers, length. */
export function ruleFeedback(question: MockQuestion, answer: string, profile: Pick<Profile, "skills" | "projects">): Omit<MockAnswer["feedback"], "source"> {
  const words = answer.trim().split(/\s+/).filter(Boolean).length;
  const strengths: string[] = [];
  const improvements: string[] = [];
  let score = 3;
  const star = {
    situation: /\b(when|at the time|situation|context|we were|our team|in my|during)\b/i.test(answer),
    action: /\b(i (built|wrote|designed|led|decided|implemented|fixed|added|created|set up|talked|proposed|debugged|measured|profiled))\b/i.test(answer),
    result: /\b(result|so that|which (cut|reduced|increased|improved|saved)|reduced|increased|improved|saved|shipped|launched|went from)\b/i.test(answer),
  };
  const hasNumber = /\d/.test(answer);
  const mine = new Set(normalizeSkills(profile.skills));
  const mentioned = normalizeSkills(extractSkills(answer)).filter((s) => mine.has(s));
  const project = profile.projects.find((p) => answer.toLowerCase().includes(p.name.toLowerCase()));

  if (words < 40) improvements.push("Too short: aim for 1–2 minutes (about 150–250 words) with a concrete example.");
  else if (words > 400) improvements.push("Long: keep it under 2 minutes. Lead with the point, then one example.");
  else { score += 2; strengths.push("Good length for a spoken answer."); }

  if (question.category !== "technical") {
    const parts = Object.values(star).filter(Boolean).length;
    score += parts;
    if (parts === 3) strengths.push("Clear story: context, what you did, and the outcome.");
    else improvements.push(`Use STAR: ${[!star.situation && "set the scene", !star.action && "say what *you* did (\"I built…\")", !star.result && "end with the result"].filter(Boolean).join(", ")}.`);
  } else {
    if (/\b(trade-?off|because|instead of|depends|complexity|o\(|scale|cache|index|latency)\b/i.test(answer)) { score += 2; strengths.push("You explain reasoning and trade-offs, not just the answer."); }
    else improvements.push("Explain why: name the trade-offs (speed vs. cost, simplicity vs. scale).");
    if (mentioned.length) { score += 1; strengths.push(`Grounded in tools you know (${mentioned.slice(0, 3).join(", ")}).`); }
  }
  if (hasNumber) { score += 1; strengths.push("Uses numbers, which makes impact believable."); }
  else improvements.push("Add a number: users, time saved, latency, %, team size.");
  if (project) strengths.push(`Ties back to your ${project.name} project.`);
  else if (profile.projects.length && question.category !== "company") improvements.push(`Use a real example, e.g. ${profile.projects[0].name}.`);

  const example = profile.projects[0];
  const betterAnswer = question.category === "technical"
    ? "Start with a one-line answer, then explain how it works, name one trade-off, and close with where you've used it (a project, a bug you hit, a number)."
    : `Situation: one sentence of context${example ? ` (e.g. building ${example.name})` : ""}. Task: what you were responsible for. Action: two or three things *you* did, with tools. Result: what changed, with a number, and what you learned.`;
  return { score: Math.max(0, Math.min(10, score)), strengths: strengths.slice(0, 4), improvements: improvements.slice(0, 4), betterAnswer };
}

export async function answerQuestion(user: User, interviewId: string, index: number, answer: string) {
  const [mi] = await db.select().from(schema.mockInterviews).where(eq(schema.mockInterviews.id, interviewId));
  if (!mi || mi.userId !== user.id) throw notFound("Mock interview not found");
  if (mi.status === "completed") throw badRequest("This practice session is finished. Start a new one.");
  const question = mi.questions[index];
  if (!question) throw badRequest("No such question");
  if (aiEnabled()) await assertQuota(user, "ai_drafts");
  const [profile] = await db.select().from(schema.profiles).where(eq(schema.profiles.userId, user.id));
  const { data, source } = await aiStructured({
    task: "mock_interview_feedback",
    schema: FeedbackSchema,
    system: `You are a friendly, honest interview coach. Score the candidate's answer 0-10 (7 = would pass a typical first round). Give up to 3 specific strengths and up to 3 specific improvements, quoting their words where useful. betterAnswer: a short model answer (under 150 words) that uses ONLY facts from the candidate's profile and answer; never invent projects, numbers or employers. For behavioral questions, judge STAR structure; for technical ones, correctness, reasoning and trade-offs.`,
    prompt: `<question category="${question.category}">${question.question}</question>
<candidate>${JSON.stringify({ level: profile?.experienceLevel, skills: profile?.skills, projects: profile?.projects?.map((p) => ({ name: p.name, description: p.description, tech: p.technologies })), experience: profile?.experience })}</candidate>
<answer>${answer.slice(0, 8000)}</answer>`,
    effort: "low",
    maxTokens: 2000,
    fallback: () => ruleFeedback(question, answer, profile ?? { skills: [], projects: [] }),
  });
  if (source === "ai") await incrementUsage(user.id, "ai_drafts");
  const entry: MockAnswer = { index, answer, feedback: { ...data, source }, answeredAt: new Date().toISOString() };
  const answers = [...mi.answers.filter((a) => a.index !== index), entry].sort((a, b) => a.index - b.index);
  const done = answers.length === mi.questions.length;
  const [row] = await db
    .update(schema.mockInterviews)
    .set({ answers, ...(done ? { status: "completed" as const, completedAt: new Date(), summary: summarize(answers) } : {}) })
    .where(eq(schema.mockInterviews.id, mi.id))
    .returning();
  return { interview: row, feedback: entry.feedback };
}

/** Overall score (0–100) and the themes that came up most. */
export function summarize(answers: MockAnswer[]) {
  if (!answers.length) return { overall: 0, strengths: [], focusAreas: [] };
  const overall = Math.round((answers.reduce((a, x) => a + x.feedback.score, 0) / answers.length) * 10);
  const top = (lists: string[][]) => {
    const counts = new Map<string, number>();
    for (const s of lists.flat()) counts.set(s, (counts.get(s) ?? 0) + 1);
    return [...counts.entries()].sort((a, b) => b[1] - a[1]).map(([s]) => s).slice(0, 3);
  };
  return { overall, strengths: top(answers.map((a) => a.feedback.strengths)), focusAreas: top(answers.map((a) => a.feedback.improvements)) };
}

export async function finishMockInterview(userId: string, interviewId: string) {
  const [mi] = await db.select().from(schema.mockInterviews).where(eq(schema.mockInterviews.id, interviewId));
  if (!mi || mi.userId !== userId) throw notFound("Mock interview not found");
  if (!mi.answers.length) throw badRequest("Answer at least one question first");
  const [row] = await db.update(schema.mockInterviews).set({ status: "completed", completedAt: mi.completedAt ?? new Date(), summary: summarize(mi.answers) }).where(eq(schema.mockInterviews.id, mi.id)).returning();
  return row;
}
