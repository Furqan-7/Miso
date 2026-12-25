import { and, eq } from "drizzle-orm";
import { PLAN_LIMITS } from "shared";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { db, pool, schema } from "db";
import { approved, campaign, colleague, connect, message, MINUTE, newUser, NO_GAP, notices, person, quiet, type TestUser } from "./helpers";

/** Set to answer for the AI. Null = the AI is off, as in every other test. */
const ai = vi.hoisted(() => ({ answer: null as null | ((task: string) => unknown) }));
vi.mock("../src/lib/http", async (orig) => ({ ...(await orig<object>()), httpFetch: (await import("./mailServer")).fakeFetch }));
vi.mock("../src/lib/llm", async (original) => {
  const real = await original<typeof import("../src/lib/llm")>();
  const aiStructured: typeof real.aiStructured = async (req) => {
    const data = ai.answer?.(req.task);
    return data ? { data: data as never, source: "ai" } : real.aiStructured(req);
  };
  return { ...real, aiStructured };
});

const { createApp } = await import("../src/app");
const { actingFor } = await import("../src/lib/actor");
const { withinAiBudget } = await import("../src/lib/aiBudget");
const { dispatchDue } = await import("../src/services/dispatch");
const { config } = await import("../src/config");
const app = createApp();

const BODY = "Hi Riya,\n\nI built ShopSmart, a storefront with payments, using Next.js and PostgreSQL. I'd love to help your team with something similar. Would you be open to a short call next week? I can show you how it works and answer any questions you have.\n\nThanks,\nAsha";
beforeEach(async () => {
  await quiet();
  ai.answer = (task) => (task === "email" ? { subjects: ["ShopSmart and your storefront"], body: BODY, projectUsed: "ShopSmart" } : task === "followup" ? { subjects: ["Again"], body: "Hi Riya,\n\nJust checking whether you saw my note. I'd still love to show you ShopSmart in a short call.\n\nThanks,\nAsha", projectUsed: null } : null);
});
afterAll(() => pool.end());

const used = async (u: TestUser, metric = "ai_drafts") => (await u.agent.get("/api/billing").expect(200)).body.usage[metric];
/** So many of the plan's AI emails are gone already. */
const spend = async (u: TestUser, count: number, period: string) => db.insert(schema.usageCounters).values({ userId: u.id, period, metric: "ai_drafts", count });
const draft = async (u: TestUser) => u.agent.post("/api/outreach/drafts").send({ contactId: (await person()).id });
const month = () => new Date().toISOString().slice(0, 7);

describe("the online trial", () => {
  it("is ten AI emails, not ten a month, and says what comes after them", async () => {
    const u = await newUser(app);
    await spend(u, 9, "ever");
    const last = await draft(u);
    expect([last.status, last.body.message.textBy]).toEqual([201, "ai"]);
    expect(await used(u)).toEqual({ used: 10, limit: 10, period: "ever" });
    const next = await draft(u);
    expect([next.status, next.body.error]).toEqual([402, "Your trial's 10 AI emails are used up. Pro has 200 a month."]);
    expect((await used(u)).used).toBe(10);
  });

  it("two clicks at once can't get an eleventh", async () => {
    const u = await newUser(app);
    await spend(u, 9, "ever");
    const both = await Promise.all([draft(u), draft(u), draft(u)]);
    expect(both.map((r) => r.status).sort()).toEqual([201, 402, 402]);
  });

  it("only what the AI wrote counts", async () => {
    const u = await newUser(app);
    ai.answer = null;
    expect((await draft(u)).body.message.textBy).toBe("template");
    expect((await used(u)).used).toBe(0);
  });

  it("follow-ups come from templates after that, wait for an OK, and the user hears it once", async () => {
    const u = await newUser(app);
    await connect(u);
    const c = await campaign(u.id);
    const planned: string[] = [];
    for (let i = 0; i < 2; i++) {
      const first = await approved(u, await person());
      await db.update(schema.messages).set({ campaignId: c.id }).where(eq(schema.messages.id, first.id));
      await dispatchDue(new Date(Date.now() + 6 * MINUTE), NO_GAP);
      planned.push((await db.select().from(schema.messages).where(eq(schema.messages.parentId, first.id)))[0].id);
    }
    expect((await used(u)).used).toBe(2);
    await db.update(schema.usageCounters).set({ count: 10 }).where(and(eq(schema.usageCounters.userId, u.id), eq(schema.usageCounters.metric, "ai_drafts")));
    for (const id of planned) await u.agent.post(`/api/outreach/messages/${id}/write`).send({}).expect(200);
    for (const id of planned) expect(await message(id)).toMatchObject({ status: "pending_approval", textBy: "template" });
    const said = (await notices(u)).filter((n) => n.type === "ai_used_up");
    expect(said).toMatchObject([{ title: "Your trial's 10 AI emails are used up", body: expect.stringContaining("templates and wait for your OK") }]);
    expect((await used(u)).used).toBe(10);
  });
});

describe("Pro", () => {
  it("has 200 AI emails a month, for the price on the page", async () => {
    const u = await newUser(app, { plan: "pro" });
    await spend(u, 199, month());
    expect((await draft(u)).status).toBe(201);
    expect(await used(u)).toEqual({ used: 200, limit: 200, period: "month" });
    expect((await draft(u)).body.error).toBe("Your Pro plan allows 200 AI emails a month. It starts again next month.");
    const { plans } = (await u.agent.get("/api/billing")).body;
    expect(plans.map((p: { id: string; priceMonthlyUsd: number }) => [p.id, p.priceMonthlyUsd])).toEqual([["trial", 0], ["pro", 12], ["college", PLAN_LIMITS.college.priceMonthlyUsd]]);
  });

  it("ending it doesn't start a second trial", async () => {
    const u = await newUser(app, { plan: "pro" });
    expect((await draft(u)).status).toBe(201);
    await u.agent.post("/api/billing/plan").send({ plan: "trial" }).expect(200);
    expect(await used(u)).toMatchObject({ used: 10, period: "ever" });
    expect((await draft(u)).status).toBe(402);
    expect((await u.agent.post("/api/billing/plan").send({ plan: "local" })).status).toBe(400); // that one is for laptops
  });
});

describe("what one person's AI may cost", () => {
  const day = new Date().toISOString().slice(0, 10);
  const cost = (u: TestUser, usd: number, on = day) => db.insert(schema.aiUsage).values({ day: on, scope: u.id, calls: 1, inputTokens: 1, outputTokens: 1, costMicros: usd * 1e6 });
  const allowed = (u: TestUser) => actingFor(u.id, () => withinAiBudget());

  it("stops at the plan's amount, for that person only", async () => {
    const [heavy, other] = [await newUser(app), await newUser(app)];
    await cost(heavy, PLAN_LIMITS.trial.aiCostStopUsd - 0.01);
    expect(await allowed(heavy)).toBe(true);
    await cost(heavy, 0.02, "2026-01-05"); // the trial has no months
    expect(await allowed(heavy)).toBe(false);
    expect(await allowed(other)).toBe(true);
    const paying = await newUser(app, { plan: "pro" });
    await cost(paying, PLAN_LIMITS.pro.aiCostStopUsd + 1, "2026-01-05"); // a month that's over
    expect(await allowed(paying)).toBe(true);
    await cost(paying, PLAN_LIMITS.pro.aiCostStopUsd);
    expect(await allowed(paying)).toBe(false);
  });

  it("isn't asked on a laptop, where the owner sets the limit", async () => {
    await db.update(schema.aiUsage).set({ costMicros: 0 }); // the laptop's own limit counts the whole day
    const u = await newUser(app);
    await cost(u, 50, "2026-01-05");
    Object.assign(config, { MISO_EDITION: "local" });
    try {
      expect(await allowed(u)).toBe(true);
    } finally {
      Object.assign(config, { MISO_EDITION: "cloud" });
    }
  });
});
