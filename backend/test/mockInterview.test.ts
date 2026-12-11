import { eq } from "drizzle-orm";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createApp } from "../src/app";
import { db, pool, schema } from "db";
import { pickQuestions, ruleFeedback, summarize } from "../src/services/mockInterview";

const app = createApp();
const agent = request.agent(app);
let userId = "";

beforeAll(async () => {
  const res = await agent.post("/api/auth/signup").send({ name: "Mo Ck", email: "mock@example.com", password: "supersecret1" });
  userId = res.body.user.id;
  await db
    .update(schema.profiles)
    .set({ skills: ["React", "Node.js", "PostgreSQL"], projects: [{ name: "ShopSmart", description: "E-commerce store with payments", technologies: ["Next.js", "PostgreSQL"] }] })
    .where(eq(schema.profiles.userId, userId));
});
afterAll(async () => {
  await pool.end();
});

const STRONG =
  "When I was building ShopSmart, our checkout page took 4 seconds to load and people were dropping off. I was responsible for the checkout flow. I profiled the page and found three slow PostgreSQL queries without an index, so I added two indexes and cached the product data in Redis. I also moved the payment widget to load after the main content. The result: checkout loaded in 900 ms and completed orders increased by 18% over the next two weeks. I learned to measure first before guessing.";

describe("question picking", () => {
  const pool = [
    { question: "B1", category: "behavioral" as const },
    { question: "B2", category: "behavioral" as const },
    { question: "T1", category: "technical" as const },
    { question: "T2", category: "technical" as const },
    { question: "C1", category: "company" as const },
    { question: "B1", category: "behavioral" as const },
  ];
  it("spreads a mixed session across categories without repeats", () => {
    expect(pickQuestions(pool, "mixed", 4).map((q) => q.question)).toEqual(["B1", "T1", "C1", "B2"]);
  });
  it("honours a focus", () => {
    expect(pickQuestions(pool, "technical", 3).map((q) => q.question)).toEqual(["T1", "T2", "B1"]);
    expect(pickQuestions(pool, "behavioral", 2).map((q) => q.question)).toEqual(["B1", "B2"]);
  });
});

describe("rule-based coach", () => {
  const profile = { skills: ["React", "PostgreSQL"], projects: [{ name: "ShopSmart", description: "", technologies: [] }] };
  it("scores a specific STAR story above a vague one", () => {
    const q = { question: "Tell me about a problem you solved.", category: "behavioral" as const };
    const good = ruleFeedback(q, STRONG, profile);
    const weak = ruleFeedback(q, "I am a hard worker and I solve problems.", profile);
    expect(good.score).toBeGreaterThanOrEqual(8);
    expect(weak.score).toBeLessThanOrEqual(4);
    expect(good.strengths.join(" ")).toMatch(/ShopSmart/);
    expect(weak.improvements.join(" ")).toMatch(/Too short/);
    expect(weak.improvements.join(" ")).toMatch(/STAR/);
  });
  it("summarizes a session", () => {
    const fb = (score: number, s: string[], i: string[]) => ({ index: 0, answer: "", answeredAt: "", feedback: { score, strengths: s, improvements: i, betterAnswer: "", source: "fallback" as const } });
    expect(summarize([fb(8, ["A"], ["X"]), fb(6, ["A", "B"], ["X"])])).toEqual({ overall: 70, strengths: ["A", "B"], focusAreas: ["X"] });
  });
});

describe("mock interview API", () => {
  it("runs a general practice session to completion", async () => {
    const start = await agent.post("/api/mock-interviews").send({ count: 3 });
    expect(start.status).toBe(201);
    const mi = start.body.interview;
    expect(mi.questions).toHaveLength(3);
    expect(new Set(mi.questions.map((q: { category: string }) => q.category)).size).toBe(3);

    const a0 = await agent.post(`/api/mock-interviews/${mi.id}/answers`).send({ index: 0, answer: STRONG });
    expect(a0.status).toBe(200);
    expect(a0.body.feedback.source).toBe("fallback");
    expect(a0.body.interview.status).toBe("in_progress");
    expect((await agent.post(`/api/mock-interviews/${mi.id}/answers`).send({ index: 9, answer: "x" })).status).toBe(400);
    await agent.post(`/api/mock-interviews/${mi.id}/answers`).send({ index: 1, answer: "It depends on the trade-off between latency and cost; I'd add a cache and an index." }).expect(200);
    const last = await agent.post(`/api/mock-interviews/${mi.id}/answers`).send({ index: 2, answer: "Because I like your product." });
    expect(last.body.interview.status).toBe("completed");
    expect(last.body.interview.summary.overall).toBeGreaterThan(0);
    expect((await agent.post(`/api/mock-interviews/${mi.id}/answers`).send({ index: 0, answer: "again" })).status).toBe(400);

    const list = await agent.get("/api/mock-interviews");
    expect(list.body.items[0]).toMatchObject({ id: mi.id, answered: 3, status: "completed" });
  });

  it("uses the application's prep pack and keeps sessions private", async () => {
    const [company] = await db.insert(schema.companies).values({ name: "Interview Co", techStack: ["React", "TypeScript"] }).returning();
    const [application] = await db.insert(schema.applications).values({ userId, companyId: company.id, roleTitle: "Frontend Intern", stage: "interview" }).returning();
    const res = await agent.post("/api/mock-interviews").send({ applicationId: application.id, focus: "mixed", count: 5 });
    expect(res.status).toBe(201);
    expect(res.body.interview.title).toBe("Frontend Intern at Interview Co");
    expect(res.body.interview.questions.map((q: { question: string }) => q.question)).toContain("Why Interview Co?");
    expect(await db.select().from(schema.prepPacks).where(eq(schema.prepPacks.applicationId, application.id))).toHaveLength(1);

    const stranger = request.agent(app);
    await stranger.post("/api/auth/signup").send({ name: "Other", email: "mock-other@example.com", password: "supersecret1" });
    expect((await stranger.get(`/api/mock-interviews/${res.body.interview.id}`)).status).toBe(404);
    expect((await stranger.post("/api/mock-interviews").send({ applicationId: application.id })).status).toBe(404);
    expect((await stranger.post(`/api/mock-interviews/${res.body.interview.id}/answers`).send({ index: 0, answer: "hi" })).status).toBe(404);
    expect((await agent.post(`/api/mock-interviews/${res.body.interview.id}/finish`)).status).toBe(400);
  });
});
