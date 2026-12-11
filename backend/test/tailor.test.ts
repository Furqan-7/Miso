import { eq } from "drizzle-orm";
import request from "supertest";
import { afterAll, describe, expect, it } from "vitest";
import { createApp } from "../src/app";
import { db, pool, schema } from "db";
import { guardAgainstInvention, tailorFallback } from "../src/services/tailor";

const app = createApp();
afterAll(async () => {
  await pool.end();
});

const profile = {
  headline: "Full-stack developer",
  summary: null,
  experienceLevel: "fresher",
  yearsExperience: 0,
  skills: ["React", "Python", "PostgreSQL", "Figma"],
  projects: [
    { name: "PixelBoard", description: "A collaborative whiteboard in React. Real-time cursors with WebSockets.", technologies: ["React", "WebSockets"] },
    { name: "DocChat", description: "Chat with PDFs using retrieval and an LLM. Answers cite the page.", technologies: ["Python", "LangChain", "PostgreSQL"] },
  ],
  experience: [{ company: "Acme", title: "Intern", description: "Built internal dashboards. Wrote SQL reports." }],
  education: [{ institution: "NIT Trichy", degree: "B.Tech" }],
  links: { github: "https://github.com/x" },
} as never;
const job = { id: "00000000-0000-0000-0000-000000000009", title: "AI Engineer (LLM)", companyName: "Ragtime", description: "Build RAG features with Python, LangChain and PostgreSQL. Kubernetes a plus.", tags: [] } as never;

describe("tailored resume", () => {
  it("puts relevant skills and projects first without changing facts", () => {
    const r = tailorFallback({ name: "Asha", email: "a@example.com" }, profile, job);
    expect(r.projects.map((p) => p.name)).toEqual(["DocChat", "PixelBoard"]);
    expect(r.projects[0].bullets).toEqual(["Chat with PDFs using retrieval and an LLM.", "Answers cite the page."]);
    expect(r.skills.relevant).toEqual(expect.arrayContaining(["Python", "PostgreSQL"]));
    expect(r.skills.other).toEqual(expect.arrayContaining(["React", "Figma"]));
    expect(r.keywords.missing).toContain("Kubernetes");
    expect(r.experience[0].bullets).toEqual(["Built internal dashboards.", "Wrote SQL reports."]);
  });

  it("drops anything the AI invents", () => {
    const base = tailorFallback({ name: "Asha", email: "a@example.com" }, profile, job);
    const out = guardAgainstInvention(base, {
      headline: "AI engineer building RAG apps",
      summary: "Builds LLM features.",
      projects: [
        { name: "docchat", bullets: ["Built a RAG pipeline over PDFs with LangChain"] },
        { name: "Imaginary Startup", bullets: ["Raised $2M"] },
      ],
      experience: [{ company: "Google", title: "SWE", bullets: ["Led search"] }, { company: "Acme", title: "Intern", bullets: ["Built SQL dashboards for ops"] }],
    });
    expect(out.projects.map((p) => p.name)).toEqual(["DocChat", "PixelBoard"]);
    expect(out.projects[0].bullets).toEqual(["Built a RAG pipeline over PDFs with LangChain"]);
    expect(out.experience).toHaveLength(1);
    expect(out.experience[0]).toMatchObject({ company: "Acme", bullets: ["Built SQL dashboards for ops"] });
    expect(JSON.stringify(out)).not.toMatch(/Imaginary|Google|\$2M/);
  });

  it("is available per job over the API", async () => {
    const agent = request.agent(app);
    const s = await agent.post("/api/auth/signup").send({ name: "Tai Lor", email: "tailor@example.com", password: "supersecret1" });
    await db.update(schema.profiles).set({ skills: ["Python"], projects: [{ name: "DocChat", description: "RAG over PDFs.", technologies: ["Python"] }] }).where(eq(schema.profiles.userId, s.body.user.id));
    const [j] = await db.insert(schema.jobs).values({ source: "test", url: "https://example.com/t", title: "Python Developer", companyName: "Snake Co", description: "Python and FastAPI", dedupeKey: "tailor-1" }).returning();
    const res = await agent.post(`/api/jobs/${j.id}/tailored-resume`);
    expect(res.status).toBe(200);
    expect(res.body.resume).toMatchObject({ name: "Tai Lor", source: "fallback", forJob: { company: "Snake Co" } });
    expect((await agent.post("/api/jobs/00000000-0000-0000-0000-000000000000/tailored-resume")).status).toBe(404);
  });
});
