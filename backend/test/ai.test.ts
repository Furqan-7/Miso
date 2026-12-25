import { AI_COMPANIES, AI_PROVIDERS, emailCost, keyBelongsTo, priceOf, writesEmails, type AiProvider } from "shared";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { db, pool, schema } from "db";
import { ai, complaint, KEYS, sample, startAiServers } from "./aiServers";
import { job, newUser, notices, person, quiet, type TestUser } from "./helpers";
import { makePdf } from "./pdf";
import { web } from "./web";

vi.mock("../src/lib/http", async (original) => (await import("./web")).pretend(await original()));

const { createApp } = await import("../src/app");
const { config } = await import("../src/config");
const { logger } = await import("../src/lib/logger");
const { aiStructured } = await import("../src/lib/llm");
const { jsonRules, withoutBlanks } = await import("../src/lib/ai/schema");
const { aiSpentToday } = await import("../src/lib/aiBudget");
const { changeAiSettings } = await import("../src/services/aiSettings");
const writer = await import("../src/services/writer");
const app = createApp();

type Settings = { MISO_EDITION: string; OFFLINE: boolean; AI_DISABLED: boolean; AI_PROVIDER?: AiProvider; AI_MODEL?: string; ANTHROPIC_MODEL?: string; ANTHROPIC_API_KEY?: string; OPENAI_API_KEY?: string; GEMINI_API_KEY?: string; AI_DAILY_BUDGET_USD: number };
const c = config as unknown as Settings;
const before = { ...c };
/** The online version with one company's key, as a server would be set up. */
const online = (provider: AiProvider | null, o: Partial<Settings> = {}) =>
  Object.assign(c, { ...before, OFFLINE: false, AI_DISABLED: false, MISO_EDITION: "cloud", AI_DAILY_BUDGET_USD: 0, ANTHROPIC_API_KEY: undefined, OPENAI_API_KEY: undefined, GEMINI_API_KEY: undefined, AI_PROVIDER: undefined, AI_MODEL: undefined, ...(provider ? { [{ claude: "ANTHROPIC_API_KEY", openai: "OPENAI_API_KEY", gemini: "GEMINI_API_KEY" }[provider]]: KEYS[provider] } : {}), ...o });
const laptop = () => online(null, { MISO_EDITION: "local" });

let stop: () => Promise<unknown>;
let warned: string[] = [];
beforeAll(async () => {
  stop = await startAiServers();
  const real = logger.warn.bind(logger);
  vi.spyOn(logger, "warn").mockImplementation((message, about) => {
    warned.push(`${message} ${JSON.stringify(about)}`);
    real(message, about);
  });
});
beforeEach(async () => {
  ai.reset();
  web.reset();
  warned = [];
  await quiet();
  await changeAiSettings({ provider: undefined, keys: {}, models: {}, trouble: null, dailyLimitUsd: 2 });
  await db.update(schema.aiUsage).set({ costMicros: 0 });
});
afterAll(async () => {
  Object.assign(c, before);
  await stop();
  await pool.end();
});

const Form = z.object({
  line: z.string().describe("One line"),
  score: z.number().min(0).max(1),
  place: z.number().int(),
  kind: z.enum(["warm", "cold"]),
  back: z.string().nullable().describe("A date, or null"),
  note: z.string().optional(),
  who: z.object({ name: z.string().optional(), email: z.string().optional() }).nullable(),
  steps: z.array(z.object({ text: z.string(), url: z.string().optional() })),
});
const question = { task: "try_it", schema: Form, system: "Be brief.", prompt: "What do you think?", effort: "medium" as const, fallback: () => ({ line: "by hand", score: 0, place: 0, kind: "cold" as const, back: null, who: null, steps: [] }) };

describe.each(AI_PROVIDERS)("%s", (provider) => {
  it("gets the question in its own format, and its answer comes back in ours", async () => {
    online(provider);
    ai.answer = () => ({ line: "Nice", score: 0.5, place: 3, kind: "warm", back: null, who: { name: "Riya", ...(provider === "openai" ? { email: null } : {}) }, steps: [{ text: "one", ...(provider === "openai" ? { url: null } : {}) }], ...(provider === "openai" ? { note: null } : {}) });
    const pdf = makePdf(["Asha Verma"]);
    const r = await aiStructured({ ...question, pdf });
    expect(r).toEqual({ source: "ai", data: { line: "Nice", score: 0.5, place: 3, kind: "warm", back: null, who: { name: "Riya" }, steps: [{ text: "one" }] } });
    const [asked] = ai.asked;
    expect(asked).toMatchObject({ provider, system: "Be brief.", prompt: "What do you think?", key: KEYS[provider] });
    expect(Buffer.from(asked.pdf!, "base64").equals(pdf)).toBe(true);
    expect(complaint(provider, asked.rules)).toBeNull();
    // What it cost, at that model's price
    const price = priceOf(provider, asked.model);
    expect(await aiSpentToday()).toBeCloseTo((1000 * price.input + 200 * price.output) / 1e6, 9);
  });

  it("isn't asked again when it declines or stops halfway", async () => {
    online(provider);
    for (const stop of ["refused", "cut off"] as const) {
      ai.reset();
      ai.trouble[provider] = { stop };
      expect((await aiStructured(question)).data.line).toBe("by hand");
      expect(ai.asked).toHaveLength(1);
    }
    expect(await aiSpentToday()).toBeGreaterThan(0); // they charge for it anyway
    ai.reset();
    ai.answer = () => "not JSON at all";
    expect((await aiStructured(question)).source).toBe("fallback");
    ai.answer = () => ({ line: "Nice" });
    expect((await aiStructured(question)).source).toBe("fallback");
  });

  it("gets a second try when it's busy, and no try after that when it stays busy", async () => {
    online(provider);
    ai.trouble[provider] = { status: 503, message: "overloaded", times: 1 };
    expect((await aiStructured(question)).source).toBe("ai");
    expect(ai.asked).toHaveLength(2);
    ai.reset();
    ai.trouble[provider] = { status: 503, message: "overloaded" };
    expect((await aiStructured(question)).source).toBe("fallback");
    expect(ai.asked).toHaveLength(3);
    ai.reset();
    ai.trouble[provider] = { dropped: true };
    expect((await aiStructured(question)).source).toBe("fallback");
    expect(warned.at(-1)).toContain('"trouble":"network"');
  }, 60_000);

  it("can do every kind of work Miso has", async () => {
    online(provider);
    const u = await newUser(app, { plan: "pro" });
    const p = await person();
    const j = await job(p.companyId, p.company.name, { description: "We need React and TypeScript. ".repeat(20) });
    web.page(`https://${p.company.domain}/`, "<html><title>Shop</title><body>We build storefronts for shops. Riya Kapoor, CTO</body></html>");
    web.page("https://asha.example.dev/", "<html><body>ShopSmart, a storefront in Next.js</body></html>");
    await everything(u, p.id, p.companyId, j.id);
    const { tasks } = seen();
    expect(warned.filter((w) => w.startsWith("ai:"))).toEqual([]);
    expect(ai.asked.length).toBeGreaterThanOrEqual(16);
    if (provider === "openai") expect(tasks).toEqual(["advice", "classify_reply", "company_card", "cover_letter", "email", "fact_check", "followup", "intro_ask", "linkedin_dm", "linkedin_note", "match", "portfolio", "prep_pack", "proof_page", "resume", "style", "suggest_reply", "tailor", "team_page"]);
  }, 60_000);
});

const seen = () => ({ tasks: [...new Set(ai.asked.map((q) => (q.body.text as { format: { name: string } } | undefined)?.format.name))].sort() });

/** Asks the AI for each kind of work there is. */
async function everything(u: TestUser, contactId: string, companyId: string, jobId: string) {
  const { analyzeWritingStyle, enrichPortfolio } = await import("../src/services/enrich");
  const { findPeople } = await import("../src/services/people");
  const { researchCompany } = await import("../src/services/research");
  const { classifyReply } = await import("../src/services/replies");
  const { aiAdvice } = await import("../src/services/analytics");
  const { aiMatch } = await import("../src/ingest");
  const { buildPrepPack } = await import("../src/services/prep");
  const { draftProof } = await import("../src/services/proof");
  const { parseResume } = await import("../src/services/resume");
  const user = { id: u.id, plan: "pro" as const };
  // Long enough to survive the check, and without a claim in it
  ai.answer = (q) => {
    const made = sample(q.rules) as Record<string, unknown>;
    return typeof made.body === "string" ? { ...made, body: `Hi Riya,\n\n${"Could we talk about the role this week? ".repeat(8)}\n\nBest,\nAsha Verma` } : made;
  };
  await parseResume({ pdf: makePdf(["Asha Verma", "Skills: TypeScript, React"]) });
  await analyzeWritingStyle("Hey! Quick one. Thanks, Asha");
  await enrichPortfolio("https://asha.example.dev/");
  await researchCompany(companyId);
  const [company] = await db.select().from(schema.companies).where(eq(schema.companies.id, companyId));
  await findPeople(company, user);
  await aiMatch(user, jobId);
  await aiAdvice(user);
  await classifyReply("Re: Hello", "Thanks, when are you free?");
  const ctx = await writer.loadEmailContext(u.id, contactId, { jobId, tone: "casual" });
  await writer.generateEmail(user, ctx);
  await writer.generateEmail(user, { ...ctx, step: 1, previous: { subject: "Hello", body: "Hi Riya" } });
  await writer.generateLinkedIn(user, ctx, "linkedin_note");
  await writer.generateLinkedIn(user, ctx, "linkedin_dm");
  await writer.generateCoverLetter(user, ctx);
  await writer.generateIntroAsk(user, ctx, { company: "Startup", role: "engineer" } as never);
  await writer.suggestReply({ ...ctx, received: "When are you free?" }, { category: "interested", asksForAvailability: true, hasResumeFile: false });
  await draftProof(user, companyId, { kind: "idea", jobId });
  await u.agent.post(`/api/jobs/${jobId}/resume`).expect((r) => expect(r.status, JSON.stringify(r.body)).toBeLessThan(300));
  const [application] = await db.insert(schema.applications).values({ userId: u.id, companyId, jobId, stage: "interview" }).returning();
  await buildPrepPack(user, application.id);
}

describe("which AI does the work", () => {
  it("is the one the settings file names, or the first with a key", async () => {
    const { aiConnection } = await import("../src/services/aiSettings");
    online(null);
    expect(await aiConnection()).toBeNull();
    online("openai", { GEMINI_API_KEY: KEYS.gemini });
    expect(await aiConnection()).toEqual({ provider: "openai", key: KEYS.openai, model: "gpt-6.2-sol" });
    c.AI_PROVIDER = "gemini";
    c.AI_MODEL = "gemini-3.1-flash-lite";
    expect(await aiConnection()).toEqual({ provider: "gemini", key: KEYS.gemini, model: "gemini-3.1-flash-lite" });
    c.AI_PROVIDER = "claude"; // named, but without a key: better none than another company
    expect(await aiConnection()).toBeNull();
    online("claude", { ANTHROPIC_MODEL: "claude-haiku-5-5" });
    expect(await aiConnection()).toMatchObject({ provider: "claude", model: "claude-haiku-5-5" });
    c.AI_DISABLED = true;
    expect(await aiConnection()).toBeNull();
  });

  it("tells the admins once when the key stops working, and takes it back when it works again", async () => {
    online("openai");
    ai.trouble.openai = { status: 429, code: "insufficient_quota", message: "You exceeded your current quota, please check your plan and billing details." };
    await aiStructured(question);
    await aiStructured(question);
    const { aiSettings } = await import("../src/services/aiSettings");
    expect((await aiSettings()).trouble).toMatchObject({ provider: "openai", kind: "credit" });
    ai.reset();
    await aiStructured(question);
    expect((await aiSettings()).trouble).toBeNull();
  }, 30_000);
});

describe("the AI page on a laptop", () => {
  const pick = (u: TestUser, body: object) => u.agent.put("/api/ai").send(body);

  it("isn't there online, where the AI comes with Miso", async () => {
    online("claude");
    const u = await newUser(app);
    await u.agent.get("/api/ai").expect(404);
    await pick(u, { provider: "claude", key: KEYS.claude }).expect(404);
  });

  it.each(AI_PROVIDERS)("tries a %s key, keeps it encrypted and never shows it again", async (provider) => {
    online(null);
    const u = await newUser(app);
    laptop();
    const res = await pick(u, { provider, key: `  "${KEYS[provider]}"\n`, understood: true });
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    expect(res.body.overview).toMatchObject({ provider, keys: { [provider]: `…${KEYS[provider].slice(-4)}` }, trouble: null });
    expect(JSON.stringify(res.body)).not.toContain(KEYS[provider]);
    const [kept] = await db.select().from(schema.platformSettings).where(eq(schema.platformSettings.key, "ai"));
    expect(JSON.stringify(kept.value)).not.toContain(KEYS[provider]);
    expect((await aiStructured(question)).source).toBe("ai");
    expect(ai.asked.at(-1)).toMatchObject({ provider, key: KEYS[provider] });
    // Only models that write, with what an email costs
    const ids = (res.body.models as { id: string; emailUsd: number }[]).map((m) => m.id);
    expect(ids).toEqual({ claude: ["claude-opus-5-5", "claude-sonnet-5-6", "claude-haiku-5-5", "claude-opus-4-8"], openai: ["gpt-6.2-sol", "gpt-6-luna", "gpt-5.4-mini"], gemini: ["gemini-3.8-flash", "gemini-3.1-flash-lite", "gemini-4-hydrogen"] }[provider]);
    // Another model with the same key
    await pick(u, { provider, model: ids[1] }).expect(200);
    await aiStructured(question);
    expect(ai.asked.at(-1)!.model).toBe(ids[1]);
    await pick(u, { provider, model: "nothing-like-it" }).expect(400);
    // And gone
    await u.agent.delete(`/api/ai/keys/${provider}`).expect(200);
    expect((await aiStructured(question)).source).toBe("fallback");
  });

  it("says what's wrong with a key in plain words, and keeps the one that works", async () => {
    online(null);
    const u = await newUser(app);
    laptop();
    await pick(u, { provider: "claude", key: KEYS.claude }).expect(200);
    const said = async (body: object) => {
      const r = await pick(u, body);
      expect(r.status).toBe(400);
      return r.body.error as string;
    };
    expect(await said({ provider: "claude", key: "sk-ant-this-one-is-wrong" })).toMatch(/Anthropic didn't accept this key/);
    expect(await said({ provider: "openai", key: "sk-this-one-is-wrong-too" })).toMatch(/OpenAI didn't accept this key/);
    expect(await said({ provider: "gemini", key: "AIzaThisOneIsWrong", understood: true })).toMatch(/Google didn't accept this key/);
    expect(await said({ provider: "openai", key: KEYS.claude })).toMatch(/looks like a key from Anthropic, not OpenAI/);
    expect(await said({ provider: "openai", key: "hello" })).toMatch(/doesn't look like a key/);
    expect(await said({ provider: "gemini", key: KEYS.gemini })).toMatch(/note about free Gemini keys/);
    expect(await said({ provider: "openai" })).toMatch(/Paste your OpenAI key first/);
    ai.trouble.openai = { status: 429, code: "insufficient_quota", message: "You exceeded your current quota" };
    expect(await said({ provider: "openai", key: KEYS.openai })).toMatch(/no credit left/);
    ai.trouble.claude = { status: 400, message: "Your credit balance is too low to access the Anthropic API." };
    expect(await said({ provider: "claude", key: KEYS.claude })).toMatch(/no credit left/);
    ai.reset();
    expect((await u.agent.get("/api/ai").expect(200)).body).toMatchObject({ provider: "claude", model: "claude-opus-5-5", keys: { claude: "…0001" } });
    expect((await aiStructured(question)).source).toBe("ai");
  }, 60_000);

  it("stops at the day's limit, says so, and goes on when it's raised", async () => {
    online(null);
    const u = await newUser(app);
    await db.update(schema.users).set({ createdAt: new Date(0) }).where(eq(schema.users.id, u.id)); // the one person on this laptop
    laptop();
    await pick(u, { provider: "claude", key: KEYS.claude }).expect(200);
    await u.agent.put("/api/ai/limit").send({ dailyLimitUsd: 0.5 }).expect(200);
    await u.agent.put("/api/ai/limit").send({ dailyLimitUsd: 0 }).expect(400);
    ai.used = { input: 100_000, output: 10_000 }; // 60 cents
    try {
      expect((await aiStructured(question)).source).toBe("ai");
      expect((await aiStructured(question)).source).toBe("fallback");
      expect((await notices(u)).find((n) => n.type === "ai_budget_out")).toMatchObject({ title: "AI is paused: today's $0.5 is used up", link: "/settings?tab=ai" });
      const seen = (await u.agent.get("/api/ai").expect(200)).body;
      expect(seen.spentTodayUsd).toBeGreaterThan(0.5);
      await u.agent.put("/api/ai/limit").send({ dailyLimitUsd: 5 }).expect(200);
      expect((await aiStructured(question)).source).toBe("ai");
    } finally {
      ai.used = { input: 1000, output: 200 };
      await db.update(schema.users).set({ createdAt: new Date() }).where(eq(schema.users.id, u.id));
    }
  });

  it("notices a key that stops working later, and says it on the page", async () => {
    online(null);
    const u = await newUser(app);
    laptop();
    await pick(u, { provider: "gemini", key: KEYS.gemini, understood: true }).expect(200);
    ai.trouble.gemini = { status: 403, message: "Your project has been denied access.", type: "PERMISSION_DENIED" };
    await aiStructured(question);
    expect((await u.agent.get("/api/ai").expect(200)).body.trouble).toMatchObject({ provider: "gemini", kind: "key" });
  });
});

it("compares the same emails from all three, with what they cost and what nothing backs up", async () => {
  const { CASES, compare, page } = await import("../src/compareAi");
  const ais = AI_PROVIDERS.map((provider) => ({ provider, key: KEYS[provider], model: AI_COMPANIES[provider].recommended }));
  ai.answer = ({ prompt }) => (prompt.includes("Kiran Rao") ? { subjects: ["PayLite & your <dashboard>"], body: "Hi Riya,\n\nI built PayLite, which 40 shops in my town use. I also won the Olympic games.\n\nKiran Rao" } : undefined);
  const answers = await Promise.all(ais.map((a) => compare(a, CASES[0].ctx)));
  for (const a of answers) {
    expect(a).toMatchObject({ subject: "PayLite & your <dashboard>", spam: "good" });
    expect(a.failed).toBeUndefined();
    expect(a.madeUp).toEqual(["I also won the Olympic games."]);
    expect(a.usd).toBeGreaterThan(0);
  }
  ai.trouble.openai = { status: 401, message: "Incorrect API key provided" };
  const refused = await compare(ais[1], CASES[3].ctx);
  expect(refused.failed).toContain("didn't accept this key");
  const html = page(ais, [{ name: CASES[0].name, answers: [answers[0], refused, answers[2]] }]);
  expect(html).toContain("PayLite &amp; your &lt;dashboard&gt;");
  expect(html).not.toContain(KEYS.claude);
});

describe("forms", () => {
  it("keep their meaning when a company can't read a limit", () => {
    const rules = jsonRules(Form, true) as { properties: Record<string, { description?: string; type?: string; anyOf?: { type: string }[] }>; required: string[] };
    expect(rules.properties.score).toEqual({ type: "number", description: "From 0 to 1." });
    expect(rules.properties.place).toEqual({ type: "integer" });
    expect(rules.properties.note.anyOf!.map((x) => x.type)).toEqual(["string", "null"]);
    expect(rules.required).toEqual(Object.keys(rules.properties));
    expect((jsonRules(Form) as { required: string[] }).required).not.toContain("note");
    // A null that means something stays
    expect(withoutBlanks(Form, { back: null, note: null, who: { name: null, email: "x" }, steps: [{ text: "a", url: null }] })).toEqual({ back: null, who: { email: "x" }, steps: [{ text: "a" }] });
  });

  it("know the prices, and count a model they don't know rather too high", () => {
    expect(priceOf("gemini", "gemini-3.8-flash", new Date("2026-12-25"))).toEqual({ input: 0.75, output: 3.75, known: true });
    expect(priceOf("gemini", "gemini-3.8-flash", new Date("2027-01-01"))).toEqual({ input: 1.5, output: 7.5, known: true });
    expect(priceOf("claude", "claude-sonnet-9")).toEqual({ input: 3, output: 15, known: false });
    for (const p of AI_PROVIDERS) expect(emailCost(priceOf(p, "something-new"))).toBeGreaterThanOrEqual(Math.max(...["x"].map(() => emailCost(priceOf(p, "x")))));
    expect(["gpt-6.2-sol", "gpt-5.4-mini", "gpt-7"].every((m) => writesEmails("openai", m))).toBe(true);
    expect(["gpt-4o", "gpt-5.1-codex", "gpt-5-pro", "gpt-audio-mini", "o3", "gpt-6.2-astra-law", "gpt-5-2025-08-07"].some((m) => writesEmails("openai", m))).toBe(false);
    expect([keyBelongsTo("sk-ant-x"), keyBelongsTo("sk-proj-x"), keyBelongsTo("AIzaX"), keyBelongsTo("AQ.Ab8"), keyBelongsTo("hf_x")]).toEqual(["claude", "openai", "gemini", "gemini", null]);
  });
});
