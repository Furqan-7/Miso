import { eq } from "drizzle-orm";
import request from "supertest";
import { afterAll, describe, expect, it } from "vitest";
import { createApp } from "../src/app";
import { db, pool, schema } from "db";

const app = createApp();
afterAll(async () => {
  await pool.end();
});

describe("extension autofill endpoints", () => {
  it("returns the user's own details and drafts answers to open questions, never sensitive ones", async () => {
    const agent = request.agent(app);
    const s = await agent.post("/api/auth/signup").send({ name: "Asha Rani Verma", email: "autofill@example.com", password: "supersecret1" });
    await db
      .update(schema.profiles)
      .set({
        links: { github: "https://github.com/asha" },
        education: [{ institution: "NIT Trichy", degree: "B.Tech", field: "CSE", end: "May 2026" }],
        experience: [{ company: "Acme", title: "SDE Intern", start: "2025", end: "Present" }],
        projects: [{ name: "ShopSmart", description: "An online store with payments.", technologies: ["Next.js", "Stripe"] }],
      })
      .where(eq(schema.profiles.userId, s.body.user.id));

    const r = await agent.get("/api/extension/autofill");
    expect(r.body.fields).toMatchObject({ firstName: "Asha", lastName: "Rani Verma", email: "autofill@example.com", github: "https://github.com/asha", school: "NIT Trichy", graduationYear: "2026", currentCompany: "Acme", currentTitle: "SDE Intern" });
    expect(r.body.resume).toBeNull();
    expect((await agent.get("/api/extension/resume.pdf")).status).toBe(404);

    const a = await agent.post("/api/extension/autofill/answers").send({
      url: "https://boards.greenhouse.io/paynest/jobs/1",
      company: "PayNest",
      jobTitle: "Frontend Intern",
      jobText: "Next.js and payments",
      questions: [{ label: "Why do you want to work at PayNest?", maxLength: 400 }, { label: "What is your expected salary?" }, { label: "Do you require visa sponsorship?" }],
    });
    expect(a.status).toBe(200);
    expect(a.body.answers).toHaveLength(1);
    expect(a.body.answers[0].answer).toMatch(/PayNest/);
    expect(a.body.answers[0].answer).toMatch(/ShopSmart/);
    expect(a.body.answers[0].answer.length).toBeLessThanOrEqual(400);
  });

  it("fits answers into character limits at a clean boundary", async () => {
    const { fitLength } = await import("../src/routes/misc");
    const text = "I like your product a lot. I built a store with payments last year, which taught me a lot.";
    expect(fitLength(text, 200)).toBe(text);
    expect(fitLength(text, 50)).toBe("I like your product a lot.");
    expect(fitLength("one two three four five six", 12)).toBe("one two");
    expect(fitLength("one two three four", 13)).toBe("one two three");
  });
});
