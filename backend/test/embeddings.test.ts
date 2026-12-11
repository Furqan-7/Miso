import { and, eq } from "drizzle-orm";
import { afterAll, describe, expect, it, vi } from "vitest";
import { db, pool, schema } from "db";
import { config } from "../src/config";

// Fake Voyage: a bag-of-words vector over a small vocabulary, so similar texts get similar vectors.
const VOCAB = ["llm", "rag", "retrieval", "embedding", "python", "react", "css", "frontend", "payments", "kubernetes"];
const calls: { input: string[]; input_type: string }[] = [];
vi.mock("../src/lib/http", async (importOriginal) => {
  const real = await importOriginal<typeof import("../src/lib/http")>();
  return {
    ...real,
    httpFetch: async (url: string, init: RequestInit) => {
      if (!url.startsWith("https://api.voyageai.com/")) throw new Error(`unexpected fetch ${url}`);
      const body = JSON.parse(String(init.body)) as { input: string[]; input_type: string };
      calls.push(body);
      const data = body.input.map((t, index) => ({ index, embedding: VOCAB.map((w) => (t.toLowerCase().match(new RegExp(w, "g")) ?? []).length + 0.01) }));
      return new Response(JSON.stringify({ data }), { status: 200, headers: { "content-type": "application/json" } });
    },
  };
});

const { blendScores, cosine, semanticScore } = await import("../src/services/embeddings");
const { ingestJobs, scoreJobsForUser } = await import("../src/ingest");

afterAll(async () => {
  config.VOYAGE_API_KEY = undefined;
  config.OFFLINE = true;
  await pool.end();
});

describe("embedding math", () => {
  it("cosine, scaling and blending", () => {
    expect(cosine([1, 0], [1, 0])).toBeCloseTo(1);
    expect(cosine([1, 0], [0, 1])).toBeCloseTo(0);
    expect(cosine([0, 0], [1, 1])).toBe(0);
    expect(semanticScore(0.2)).toBe(0);
    expect(semanticScore(0.5)).toBe(50);
    expect(semanticScore(0.9)).toBe(100);
    expect(blendScores(80, null)).toBe(80);
    expect(blendScores(80, 50)).toBe(71);
  });
});

describe("semantic matching", () => {
  it("ranks the meaning-alike job higher, stores vectors and reuses them", async () => {
    config.VOYAGE_API_KEY = "test-key";
    config.OFFLINE = false;
    const [u] = await db.insert(schema.users).values({ email: "semantic@example.com", name: "Sem", passwordHash: "x", onboardedAt: new Date() }).returning();
    await db.insert(schema.profiles).values({
      userId: u.id,
      headline: "AI engineer building LLM apps",
      skills: ["Python"],
      targetRoles: ["ai_engineer"],
      projects: [{ name: "DocChat", description: "RAG over PDFs with retrieval and embedding search, LLM answers", technologies: ["Python"] }],
    });
    const r = await ingestJobs([
      { source: "test", externalId: "sem-1", url: "https://example.com/sem-1", title: "Applied AI Engineer", company: "Semantica", description: "Build retrieval augmented generation (RAG) on top of an LLM with embedding search. Python.", },
      { source: "test", externalId: "sem-2", url: "https://example.com/sem-2", title: "Frontend Engineer", company: "Pixelco", description: "React, CSS and frontend performance for our payments product.", },
    ]);
    calls.length = 0;
    await scoreJobsForUser(u.id, r.jobIds);
    expect(calls.map((c) => c.input_type).sort()).toEqual(["document", "query"]);
    const rows = await db.select().from(schema.jobMatches).where(eq(schema.jobMatches.userId, u.id));
    const ai = rows.find((x) => x.jobId === r.jobIds[0])!;
    const fe = rows.find((x) => x.jobId === r.jobIds[1])!;
    expect(ai.semanticScore).toBeGreaterThan(fe.semanticScore!);
    expect(ai.score).toBeGreaterThan(fe.score);
    expect(await db.select().from(schema.jobEmbeddings).where(eq(schema.jobEmbeddings.jobId, r.jobIds[0]))).toHaveLength(1);

    // Nothing changed: no new API calls
    calls.length = 0;
    await scoreJobsForUser(u.id, r.jobIds);
    expect(calls).toHaveLength(0);

    // Profile edited: only the profile is re-embedded
    await db.update(schema.profiles).set({ headline: "Frontend developer (React, CSS)" }).where(eq(schema.profiles.userId, u.id));
    await scoreJobsForUser(u.id, r.jobIds);
    expect(calls.map((c) => c.input_type)).toEqual(["query"]);
    const [after] = await db.select().from(schema.jobMatches).where(and(eq(schema.jobMatches.userId, u.id), eq(schema.jobMatches.jobId, r.jobIds[1])));
    expect(after.semanticScore).toBeGreaterThan(fe.semanticScore!);
  });
});
