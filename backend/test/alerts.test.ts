import { and, eq } from "drizzle-orm";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { db, pool, schema } from "db";
import { config } from "../src/config";

const telegram: { url: string; body: { chat_id: string; text: string } }[] = [];
vi.mock("../src/lib/http", async (importOriginal) => {
  const real = await importOriginal<typeof import("../src/lib/http")>();
  return {
    ...real,
    httpFetch: async (url: string, init: RequestInit) => {
      if (!url.startsWith("https://api.telegram.org/")) throw new Error(`unexpected fetch ${url}`);
      telegram.push({ url, body: JSON.parse(String(init.body)) });
      return new Response(JSON.stringify({ ok: true }), { status: 200 });
    },
  };
});

const { createApp } = await import("../src/app");
const { sendJobAlerts } = await import("../src/services/alerts");
const { systemOutbox } = await import("../src/lib/mailer");
const app = createApp();

beforeAll(() => {
  Object.assign(config, { OFFLINE: false, TELEGRAM_BOT_TOKEN: "123:abc", TELEGRAM_BOT_USERNAME: "JobPilotTestBot", TELEGRAM_WEBHOOK_SECRET: "tg-secret" });
});
afterAll(async () => {
  Object.assign(config, { OFFLINE: true, TELEGRAM_BOT_TOKEN: undefined, TELEGRAM_BOT_USERNAME: undefined, TELEGRAM_WEBHOOK_SECRET: undefined });
  await pool.end();
});

let n = 0;
async function userWithMatches(opts: { verified: boolean; email: boolean; threshold?: number; scores: number[] }) {
  n++;
  const [u] = await db
    .insert(schema.users)
    .values({ email: `alert${n}@example.com`, name: `Alert ${n}`, passwordHash: "x", onboardedAt: new Date(), emailVerifiedAt: opts.verified ? new Date() : null, notificationPrefs: { push: false, whatsapp: false, email: opts.email }, alertThreshold: opts.threshold ?? 85 })
    .returning();
  const ids: string[] = [];
  for (const [i, score] of opts.scores.entries()) {
    const [job] = await db.insert(schema.jobs).values({ source: "test", url: `https://example.com/a${n}-${i}`, title: `Role ${i}`, companyName: `Co ${n}`, dedupeKey: `alert-${n}-${i}` }).returning();
    await db.insert(schema.jobMatches).values({ userId: u.id, jobId: job.id, score, reasons: ["Matches your React"] });
    ids.push(job.id);
  }
  return { user: u, jobIds: ids };
}
const alertsFor = (userId: string) => db.select().from(schema.notifications).where(and(eq(schema.notifications.userId, userId), eq(schema.notifications.type, "job_alert")));

describe("instant job alerts", () => {
  it("sends one alert for one strong match, by email to verified addresses, and never twice", async () => {
    const { user, jobIds } = await userWithMatches({ verified: true, email: true, scores: [91, 60] });
    await sendJobAlerts();
    const [a] = await alertsFor(user.id);
    expect(a.title).toBe(`91/100 match: Role 0 at Co ${n}`);
    expect(a.link).toBe(`/jobs/${jobIds[0]}`);
    // No SMTP in tests: the email is captured in the outbox instead of delivered
    expect(systemOutbox.at(-1)).toMatchObject({ to: user.email, subject: a.title });
    await sendJobAlerts();
    expect(await alertsFor(user.id)).toHaveLength(1);
    const [low] = await db.select().from(schema.jobMatches).where(and(eq(schema.jobMatches.userId, user.id), eq(schema.jobMatches.jobId, jobIds[1])));
    expect(low.alertedAt).toBeNull();
  });

  it("batches several matches and skips email for unverified addresses", async () => {
    const { user } = await userWithMatches({ verified: false, email: true, scores: [88, 95, 86] });
    const before = systemOutbox.length;
    await sendJobAlerts();
    const [a] = await alertsFor(user.id);
    expect(a.title).toBe("3 new jobs match you 86+ out of 100");
    expect(a.body.split("\n")[0]).toContain("95");
    expect(a.channels).toEqual(["in_app"]);
    expect(systemOutbox.length).toBe(before);
  });

  it("respects the threshold, including 0 = off", async () => {
    const { user: custom } = await userWithMatches({ verified: true, email: false, threshold: 70, scores: [72] });
    const { user: off } = await userWithMatches({ verified: true, email: false, threshold: 0, scores: [99] });
    await sendJobAlerts();
    expect(await alertsFor(custom.id)).toHaveLength(1);
    expect(await alertsFor(off.id)).toHaveLength(0);
  });
});

describe("Telegram alerts", () => {
  it("links with a t.me deep link, delivers alerts and unlinks with /stop", async () => {
    const agent = request.agent(app);
    await agent.post("/api/auth/signup").send({ name: "Tara Gram", email: "tg@example.com", password: "supersecret1" }).expect(201);
    expect((await agent.put("/api/notifications/prefs").send({ push: false, whatsapp: false, email: false, telegram: true })).status).toBe(400);

    const link = await agent.post("/api/notifications/telegram/link");
    expect(link.body.url).toMatch(/^https:\/\/t\.me\/JobPilotTestBot\?start=[\w-]+$/);
    const code = link.body.url.split("start=")[1];

    const hook = (text: string, secret = "tg-secret", type = "private") => request(app).post("/api/webhooks/telegram").set("x-telegram-bot-api-secret-token", secret).send({ message: { text, chat: { id: 555, type } } });
    expect((await hook(`/start ${code}`, "wrong")).status).toBe(403);
    await hook(`/start ${code}`, "tg-secret", "group").expect(200); // group chats are ignored
    expect((await agent.get("/api/auth/me")).body.user.telegramLinked).toBe(false);
    await hook(`/start ${code}`).expect(200);
    const me = (await agent.get("/api/auth/me")).body.user;
    expect(me.telegramLinked).toBe(true);
    expect(me.notificationPrefs.telegram).toBe(true);
    expect(telegram.at(-1)!.body).toMatchObject({ chat_id: "555" });
    expect(telegram.at(-1)!.body.text).toMatch(/^Connected, Tara/);

    // the link is single use
    await hook(`/start ${code}`).expect(200);
    expect(telegram.at(-1)!.body.text).toMatch(/expired/);

    // alerts reach the chat
    const [job] = await db.insert(schema.jobs).values({ source: "test", url: "https://example.com/tg", title: "AI Engineer", companyName: "Tele Co", dedupeKey: "tg-1" }).returning();
    await db.insert(schema.jobMatches).values({ userId: me.id, jobId: job.id, score: 93 });
    telegram.length = 0;
    await sendJobAlerts();
    expect(telegram).toHaveLength(1);
    expect(telegram[0].body.text).toContain("93/100 match: AI Engineer at Tele Co");

    await hook("/stop").expect(200);
    expect((await agent.get("/api/auth/me")).body.user.telegramLinked).toBe(false);
  });

  it("saves the alert threshold with the other preferences", async () => {
    const agent = request.agent(app);
    await agent.post("/api/auth/signup").send({ name: "Thresh", email: "thresh@example.com", password: "supersecret1" }).expect(201);
    await agent.put("/api/notifications/prefs").send({ push: true, whatsapp: false, email: true, alertThreshold: 75 }).expect(200);
    const me = (await agent.get("/api/auth/me")).body.user;
    expect(me.alertThreshold).toBe(75);
    expect(me.notificationPrefs).toMatchObject({ push: true, email: true, telegram: false });
    expect((await agent.put("/api/notifications/prefs").send({ push: true, whatsapp: false, email: true, alertThreshold: 101 })).status).toBe(400);
  });
});
