/**
 * Semantic matching with Voyage AI embeddings. The keyword score in shared/scoring.ts only sees
 * exact skill names; embeddings also catch meaning ("RAG engineer" ≈ "LLM developer",
 * "built a payments dashboard" ≈ "fintech frontend"). Optional: without VOYAGE_API_KEY nothing
 * changes. Vectors are stored as real[] in their own tables, so no Postgres extension is needed;
 * similarity is computed in the API, which is fast for the few thousand recent jobs we score.
 */
import { createHash } from "node:crypto";
import { eq, inArray } from "drizzle-orm";
import { db, schema } from "db";
import { config } from "../config";
import { httpFetch } from "../lib/http";
import { logger } from "../lib/logger";

type Profile = typeof schema.profiles.$inferSelect;
type Job = typeof schema.jobs.$inferSelect;

export const embeddingsEnabled = () => Boolean(config.VOYAGE_API_KEY) && !config.OFFLINE;

const BATCH = 64;
const DIMENSIONS = 512; // smaller vectors, near-identical quality for matching

export function profileText(p: Pick<Profile, "headline" | "summary" | "targetRoles" | "skills" | "projects" | "experience">): string {
  return [
    p.headline,
    p.summary,
    p.targetRoles.length ? `Looking for: ${p.targetRoles.join(", ").replace(/_/g, " ")}` : "",
    p.skills.length ? `Skills: ${p.skills.join(", ")}` : "",
    ...p.projects.slice(0, 6).map((x) => `Project ${x.name}: ${x.description} (${x.technologies.join(", ")})`),
    ...p.experience.slice(0, 4).map((e) => `${e.title} at ${e.company}: ${e.description ?? ""} (${(e.technologies ?? []).join(", ")})`),
  ]
    .filter(Boolean)
    .join("\n")
    .slice(0, 6000);
}

export function jobText(j: Pick<Job, "title" | "companyName" | "description" | "tags">): string {
  return `${j.title} at ${j.companyName}\n${j.tags.join(", ")}\n${j.description}`.slice(0, 6000);
}

export const embeddingKey = (text: string) => createHash("sha256").update(`${config.VOYAGE_MODEL}:${DIMENSIONS}:${text}`).digest("hex").slice(0, 32);

/** Voyage embeddings API. `query` for the profile, `document` for jobs (asymmetric retrieval). */
export async function embed(texts: string[], inputType: "query" | "document"): Promise<number[][]> {
  const out: number[][] = [];
  for (let i = 0; i < texts.length; i += BATCH) {
    const res = await httpFetch("https://api.voyageai.com/v1/embeddings", {
      method: "POST",
      timeoutMs: 60_000,
      headers: { "content-type": "application/json", authorization: `Bearer ${config.VOYAGE_API_KEY}` },
      body: JSON.stringify({ input: texts.slice(i, i + BATCH), model: config.VOYAGE_MODEL, input_type: inputType, output_dimension: DIMENSIONS }),
    });
    if (!res.ok) throw new Error(`voyage embeddings → ${res.status} ${(await res.text()).slice(0, 200)}`);
    const json = (await res.json()) as { data: { embedding: number[]; index: number }[] };
    out.push(...json.data.sort((a, b) => a.index - b.index).map((d) => d.embedding));
  }
  return out;
}

export function cosine(a: number[], b: number[]): number {
  let dot = 0;
  let na = 0;
  let nb = 0;
  for (let i = 0; i < Math.min(a.length, b.length); i++) {
    dot += a[i] * b[i];
    na += a[i] * a[i];
    nb += b[i] * b[i];
  }
  return na && nb ? dot / Math.sqrt(na * nb) : 0;
}

/**
 * Cosine similarity → 0–100. Profile/job pairs from Voyage land roughly between 0.25 (unrelated)
 * and 0.75 (very close), so that range is stretched to the full scale.
 */
export const semanticScore = (cos: number) => Math.round(Math.max(0, Math.min(1, (cos - 0.25) / 0.5)) * 100);

/** Keyword score stays in charge (it knows seniority, location, pay); meaning adds up to 30%. */
export function blendScores(keyword: number, semantic: number | null): number {
  return semantic == null ? keyword : Math.round(keyword * 0.7 + semantic * 0.3);
}

/** The profile's vector, re-embedded only when the profile text changed. Null when off or failing. */
export async function profileVector(profile: Profile): Promise<number[] | null> {
  if (!embeddingsEnabled()) return null;
  const text = profileText(profile);
  if (text.length < 20) return null;
  const key = embeddingKey(text);
  const [row] = await db.select().from(schema.profileEmbeddings).where(eq(schema.profileEmbeddings.userId, profile.userId));
  if (row?.key === key) return row.vector;
  try {
    const [vector] = await embed([text], "query");
    await db.insert(schema.profileEmbeddings).values({ userId: profile.userId, key, vector }).onConflictDoUpdate({ target: schema.profileEmbeddings.userId, set: { key, vector, createdAt: new Date() } });
    return vector;
  } catch (e) {
    logger.warn("profile embedding failed", { error: String(e) });
    return row?.vector ?? null;
  }
}

/** Vectors for these jobs, embedding the ones that are missing or changed (at most `maxNew`). */
export async function jobVectors(jobs: Job[], maxNew = 2000): Promise<Map<string, number[]>> {
  const out = new Map<string, number[]>();
  if (!embeddingsEnabled() || !jobs.length) return out;
  const stored = new Map<string, { key: string; vector: number[] }>();
  for (let i = 0; i < jobs.length; i += 1000) {
    const ids = jobs.slice(i, i + 1000).map((j) => j.id);
    for (const r of await db.select().from(schema.jobEmbeddings).where(inArray(schema.jobEmbeddings.jobId, ids))) stored.set(r.jobId, r);
  }
  const todo: { job: Job; text: string; key: string }[] = [];
  for (const job of jobs) {
    const text = jobText(job);
    const key = embeddingKey(text);
    const s = stored.get(job.id);
    if (s?.key === key) out.set(job.id, s.vector);
    else if (todo.length < maxNew) todo.push({ job, text, key });
    else if (s) out.set(job.id, s.vector);
  }
  if (todo.length) {
    try {
      const vectors = await embed(todo.map((t) => t.text), "document");
      for (let i = 0; i < todo.length; i++) {
        const { job, key } = todo[i];
        await db.insert(schema.jobEmbeddings).values({ jobId: job.id, key, vector: vectors[i] }).onConflictDoUpdate({ target: schema.jobEmbeddings.jobId, set: { key, vector: vectors[i], createdAt: new Date() } });
        out.set(job.id, vectors[i]);
      }
    } catch (e) {
      logger.warn("job embeddings failed", { error: String(e), jobs: todo.length });
    }
  }
  return out;
}
