import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { eq } from "drizzle-orm";
import pg from "pg";
import request from "supertest";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

/** On a laptop the database starts with nobody in it, so these tests have one of their own next to the others'. */
const own = vi.hoisted(() => {
  const url = new URL(process.env.DATABASE_URL!);
  const main = url.href;
  url.pathname += "_laptop";
  process.env.DATABASE_URL = url.href;
  return { main, name: url.pathname.slice(1) };
});

vi.mock("../src/lib/http", async (orig) => ({ ...(await orig<object>()), httpFetch: (await import("./mailServer")).fakeFetch }));

const { db, pool, schema } = await import("db");
const { runMigrations } = await import("db/migrate");
const { config } = await import("../src/config");
const { createApp } = await import("../src/app");
const { readPdf } = await import("../src/lib/pdf");
const { openingLink, owner } = await import("../src/services/owner");
const { aiSettings, changeAiSettings } = await import("../src/services/aiSettings");
const { dispatchDue } = await import("../src/services/dispatch");
const { syncMailbox } = await import("../src/services/sync");
const { heartbeats } = await import("../src/services/platform");
const { dueTasks, startClock } = await import("../src/laptop");
const { mail } = await import("./mailServer");
const { account, approved, campaign, connect, HOUR, message, MINUTE, NO_GAP, notices, person, quiet, workday } = await import("./helpers");

const PORT = 6476;
Object.assign(config, { MISO_EDITION: "local", APP_URL: `http://localhost:${PORT}`, API_URL: `http://localhost:${PORT}` });
const app = createApp();
/** The browser on this computer. */
const browser = () => request.agent(app).set("Host", `localhost:${PORT}`);
type Browser = ReturnType<typeof browser>;

/** What the icon does: a link for this one time, opened in the browser. */
async function openMiso(who = browser()): Promise<{ agent: Browser; id: string; email: string }> {
  const code = new URL(await openingLink()).hash.slice(1);
  const res = await who.post("/api/auth/open").send({ code });
  expect(res.status, JSON.stringify(res.body)).toBe(200);
  const me = await owner();
  return { agent: who, id: me.id, email: me.email };
}

beforeAll(async () => {
  const main = new pg.Client({ connectionString: own.main });
  await main.connect();
  const { rowCount } = await main.query("select 1 from pg_database where datname = $1", [own.name]);
  if (!rowCount) await main.query(`create database "${own.name}"`);
  await main.end();
  // The same fresh start that globalSetup.ts gives the other tests
  await pool.query("drop schema if exists public cascade; drop schema if exists drizzle cascade; create schema public;");
  await runMigrations();
});
beforeEach(quiet);
afterAll(() => pool.end());

describe("one person, no account", () => {
  it("is there from the first start, also when Miso opens twice at once", async () => {
    const both = await Promise.all([owner(), owner(), owner()]);
    expect(new Set(both.map((u) => u.id)).size).toBe(1);
    expect(both[0]).toMatchObject({ email: "", name: "", plan: "local", publicSlug: null, onboardedAt: null });
    expect(await db.select().from(schema.profiles)).toHaveLength(1);
  });

  it("opens with a link that works once, for a year, in this browser", async () => {
    const link = new URL(await openingLink());
    expect(link.origin + link.pathname).toBe(`http://localhost:${PORT}/open`);
    const code = link.hash.slice(1);
    expect((await browser().get("/api/auth/me")).status).toBe(401);
    const mine = browser();
    const res = await mine.post("/api/auth/open").send({ code }).expect(200);
    const cookie = String(res.headers["set-cookie"]);
    expect(cookie).toMatch(/HttpOnly/i);
    expect(cookie).not.toMatch(/Secure/i); // there's no https on localhost
    expect(Number(cookie.match(/Max-Age=(\d+)/i)?.[1]) / 86_400).toBe(365);
    expect((await mine.get("/api/auth/me").expect(200)).body).toMatchObject({ local: true, user: { plan: "local" } });
    const again = await browser().post("/api/auth/open").send({ code });
    expect([again.status, again.body.error]).toEqual([400, expect.stringContaining("Open Miso from its icon again")]);
    await db.update(schema.authTokens).set({ expiresAt: new Date(Date.now() - 1000), usedAt: null });
    expect((await browser().post("/api/auth/open").send({ code })).status).toBe(400);
  });

  it("asks for a name and an address before anything else, and only here can they be typed in", async () => {
    const { agent } = await openMiso();
    const early = await agent.post("/api/profile/complete-onboarding").send({});
    expect([early.status, early.body.error]).toEqual([400, "Fill in your name and email address first."]);
    expect((await agent.put("/api/profile").send({ email: "not an address" })).status).toBe(400);
    await agent.put("/api/profile").send({ name: "Asha Verma", email: " Asha@Example.com " }).expect(200);
    await agent.post("/api/profile/complete-onboarding").send({}).expect(200);
    expect(await owner()).toMatchObject({ name: "Asha Verma", email: "asha@example.com", onboardedAt: expect.any(Date) });
  });

  it("somebody who had an account in this database keeps it, without its limits", async () => {
    const me = await owner();
    await db.update(schema.users).set({ plan: "trial" }).where(eq(schema.users.id, me.id));
    expect(await owner()).toMatchObject({ id: me.id, plan: "local" });
  });

  it("has no accounts, plans, colleges or pages for strangers", async () => {
    const { agent } = await openMiso();
    const gone = [
      ["post", "/auth/signup"], ["post", "/auth/login"], ["post", "/auth/logout"], ["post", "/auth/logout-everywhere"], ["post", "/auth/forgot"], ["post", "/auth/reset"], ["post", "/auth/two-step/setup"], ["get", "/auth/providers"], ["get", "/auth/google"],
      ["get", "/billing"], ["post", "/billing/plan"], ["get", "/org"], ["get", "/admin/overview"], ["get", "/public/profile/asha"], ["get", "/t/o/abc.gif"], ["get", "/t/u/abc"], ["post", "/webhooks/gmail"], ["post", "/webhooks/outlook"],
    ] as const;
    for (const [how, path] of gone) expect((await agent[how](`/api${path}`)).status, `${how} ${path}`).toBe(404);
    Object.assign(config, { MISO_EDITION: "cloud" });
    try {
      expect((await request(app).post("/api/auth/open").send({ code: "x".repeat(20) })).status).toBe(404);
      expect((await agent.put("/api/profile").send({ email: "someone@else.dev" })).status).toBe(400);
      expect((await request(app).get("/api/auth/providers")).status).toBe(200);
    } finally {
      Object.assign(config, { MISO_EDITION: "local" });
    }
  });

  it("answers this computer and nobody else", async () => {
    const { agent } = await openMiso();
    const get = (host: string, extra: Record<string, string> = {}) => agent.get("/api/auth/me").set({ Host: host, ...extra });
    for (const host of [`localhost:${PORT}`, `127.0.0.1:${PORT}`, `[::1]:${PORT}`, "localhost"]) expect((await get(host)).status, host).toBe(200);
    // A website that points its own name at this computer, or a tunnel somebody opened
    for (const host of ["evil.example", `localhost.evil.example:${PORT}`, `192.168.1.7:${PORT}`]) expect((await get(host)).status, host).toBe(403);
    expect((await get(`localhost:${PORT}`, { "X-Forwarded-Host": "evil.example" })).status).toBe(403);
    // A page from another program on this computer can't press buttons
    const patch = (origin: string, host = `localhost:${PORT}`) => agent.put("/api/profile").set({ Origin: origin, Host: host }).send({ phone: "1" });
    for (const origin of ["http://localhost:5173", "https://evil.example", "null"]) expect((await patch(origin)).status, origin).toBe(403);
    for (const host of [`localhost:${PORT}`, `127.0.0.1:${PORT}`]) expect((await patch(`http://${host}`, host)).status, host).toBe(200);
    const other = await agent.get("/api/auth/me").set("Origin", "http://localhost:5173");
    expect(other.headers["access-control-allow-origin"]).toBeUndefined();
  });

  it("the website and the API have one address", async () => {
    const seen: string[] = [];
    const site = createServer((req, res) => {
      seen.push(`${req.method} ${req.url} ${req.headers.host} ${req.headers.cookie ?? ""}`);
      res.writeHead(req.url === "/gone" ? 404 : 200, { "content-type": "text/html", "x-from": "website" }).end(`<p>${req.url}</p>`);
    });
    await new Promise<void>((ok) => site.listen(0, "127.0.0.1", ok));
    const before = config.WEB_URL;
    Object.assign(config, { WEB_URL: `http://127.0.0.1:${(site.address() as AddressInfo).port}` });
    try {
      const front = createApp();
      const at = (path: string) => request(front).get(path).set("Host", `localhost:${PORT}`);
      const page = await at("/jobs/42?tab=people").set("Cookie", "theme=dark").expect(200);
      expect([page.text, page.headers["x-from"]]).toEqual(["<p>/jobs/42?tab=people</p>", "website"]);
      expect(seen).toEqual([`GET /jobs/42?tab=people localhost:${PORT} theme=dark`]);
      expect((await at("/gone")).status).toBe(404);
      for (const path of ["/api/health", "/backend/health"]) expect((await at(path).expect(200)).body).toMatchObject({ ok: true });
      expect((await request(front).post("/jobs/42").set("Host", `localhost:${PORT}`).send({})).status).toBe(404);
      expect((await request(front).get("/jobs/42").set("Host", "evil.example")).status).toBe(403);
      expect(seen).toHaveLength(2); // nothing else ever reached it
      site.closeAllConnections();
      await new Promise((ok) => site.close(ok));
      const starting = await at("/dashboard");
      expect([starting.status, starting.headers["retry-after"], starting.text]).toEqual([502, "2", expect.stringContaining("still starting")]);
    } finally {
      Object.assign(config, { WEB_URL: before });
      if (site.listening) site.close();
    }
  });
});

describe("emails that leave from a laptop", () => {
  const IDEA = "A small page where customers follow their order, so they don't have to write to support.";
  /** Somebody at a company, and a page made for that company that goes along with the emails. */
  async function setUp(o: { page?: boolean } = {}) {
    const me = await openMiso();
    await db.update(schema.profiles).set({ timezone: "Asia/Kolkata", skills: ["TypeScript", "React"], projects: [{ name: "ShopSmart", description: "E-commerce storefront with payments", technologies: ["Next.js"] }] }).where(eq(schema.profiles.userId, me.id));
    await db.update(schema.users).set({ name: "Asha Verma", email: "asha@example.com" }).where(eq(schema.users.id, me.id));
    await db.update(schema.emailAccounts).set({ status: "paused" }); // from the test before: it's always the same person here
    const box = await connect(me as never, "gmail");
    const to = await person();
    if (!o.page) return { me, ...box, to, page: null };
    const { page } = (await me.agent.post("/api/proof").send({ companyId: to.companyId }).expect(201)).body;
    expect(page.url).toBeNull();
    const live = (await me.agent.patch(`/api/proof/${page.id}`).send({ headline: `Order tracking for ${to.company.name}`, idea: IDEA, steps: ["Read the order states", "Show them on one page"], published: true }).expect(200)).body;
    expect(live.sentWith).toBe(0);
    return { me, ...box, to, page: live.page as { id: string } };
  }
  const send = () => dispatchDue(new Date(Date.now() + 6 * MINUTE), NO_GAP);

  it("nothing in them points at this computer, and nobody is watched opening them", async () => {
    const s = await setUp();
    await db.update(schema.profiles).set({ publicVisible: true }).where(eq(schema.profiles.userId, s.me.id));
    await approved(s.me as never, s.to);
    await send();
    const [sent] = mail.sentTo(s.to.email!);
    expect(JSON.stringify(sent)).not.toMatch(/localhost|127\.0\.0\.1|<img|\.gif/i);
    expect(sent.headers).not.toHaveProperty("List-Unsubscribe-Post"); // only a web page can do that
    const [m] = await db.select().from(schema.messages).where(eq(schema.messages.toEmail, s.to.email!));
    expect(sent.headers["List-Unsubscribe"]).toBe(`<mailto:${s.email}?subject=unsubscribe%20${m.trackingId}>`);
  });

  it("the page for the company goes along as a PDF, with the first email only", async () => {
    const s = await setUp({ page: true });
    const c = await campaign(s.me.id);
    const first = await approved(s.me as never, s.to);
    expect(first).toMatchObject({ attachProof: true, body: expect.stringContaining("It's attached.") });
    await db.update(schema.messages).set({ campaignId: c.id }).where(eq(schema.messages.id, first.id));
    await send();
    expect(mail.sentTo(s.to.email!)[0].attachments).toEqual([{ name: `For_${s.to.company.name.replace(" ", "_")}.pdf`, size: expect.any(Number) }]);
    const file = await s.me.agent.get(`/api/proof/${s.page!.id}/page.pdf`).expect(200).expect("content-type", /pdf/);
    const { text } = await readPdf(new Uint8Array(file.body as Buffer));
    for (const words of [`Order tracking for ${s.to.company.name}`, "customers follow their order", "Show them on one page", "Asha Verma", "asha@example.com"]) expect(text.replace(/\s+/g, " ")).toContain(words);
    const [followup] = await db.select().from(schema.messages).where(eq(schema.messages.parentId, first.id));
    const written = (await s.me.agent.post(`/api/outreach/messages/${followup.id}/write`).send({}).expect(200)).body;
    expect(await message(followup.id), JSON.stringify(written)).toMatchObject({ attachProof: false, body: expect.not.stringMatching(/attached/i) });
  });

  it("asks when the text speaks of a file that isn't there any more", async () => {
    const s = await setUp({ page: true });
    const first = await approved(s.me as never, s.to);
    await s.me.agent.patch(`/api/proof/${s.page!.id}`).send({ published: false }).expect(200);
    await send();
    expect(await message(first.id)).toMatchObject({ status: "held", holdReasons: [{ code: "missing_attachment", canConfirm: true }] });
    expect(mail.sentTo(s.to.email!)).toHaveLength(0);
  });

  it("the user can leave the page out of one email", async () => {
    const s = await setUp({ page: true });
    const { id } = (await s.me.agent.post("/api/outreach/drafts").send({ contactId: s.to.id }).expect(201)).body.message;
    const { body } = await message(id);
    const goesAlong = async () => (await s.me.agent.get(`/api/outreach/messages/${id}`).expect(200)).body.page;
    expect(await goesAlong()).toEqual({ id: s.page!.id, headline: `Order tracking for ${s.to.company.name}` });
    await s.me.agent.patch(`/api/outreach/messages/${id}`).send({ attachProof: false, body: body.replace(/I also put together[^\n]*attached\./, "").trim() }).expect(200);
    expect(await goesAlong()).toBeNull();
    await s.me.agent.post(`/api/outreach/messages/${id}/approve`).send({ sendNow: true }).expect(200);
    await send();
    const [sent] = mail.sentTo(s.to.email!);
    expect(sent.attachments).toEqual([]);
    expect(sent.text).not.toMatch(/attached/i);
  });

  it("says at once when a PDF can't show what's on the page", async () => {
    const s = await setUp({ page: true });
    const res = await s.me.agent.patch(`/api/proof/${s.page!.id}`).send({ headline: "आशा" });
    expect([res.status, res.body.error]).toEqual([422, expect.stringMatching(/can't show these letters.*Latin letters/)]);
  });

  it.each([["the person themselves", undefined], ["the address their mail is forwarded to", "Riya <riya.private@example.net>"]])("“Unsubscribe” in a mail app works without a web page: %s", async (_, from) => {
    const s = await setUp();
    const first = await approved(s.me as never, s.to);
    await send();
    const [sent] = mail.sentTo(s.to.email!);
    const way = new URL(sent.headers["List-Unsubscribe"].slice(1, -1));
    expect(decodeURIComponent(way.pathname)).toBe(s.email);
    // Mail apps send nothing but the subject we gave them, as a new conversation
    mail.reply(s.email, sent, "", { newThread: true, subject: way.searchParams.get("subject")!, at: new Date(Date.now() + 10 * MINUTE), ...(from ? { from } : {}) });
    mail.box(s.email).add({ headers: { From: "news@shop.example", To: s.email, Subject: "unsubscribe from our newsletter?" }, text: "Not for Miso" });
    expect((await syncMailbox(await account(s.account.id))).handled).toBe(1);
    const [reply] = await db.select().from(schema.replies).where(eq(schema.replies.messageId, first.id));
    expect(reply).toMatchObject({ category: "opted_out" });
    expect(await db.select().from(schema.suppressions).where(eq(schema.suppressions.email, s.to.email!))).toMatchObject([{ reason: "unsubscribe" }]);
    expect((await notices(s.me as never)).some((n) => /asked not to be emailed again/.test(n.title))).toBe(true);
    expect((await s.me.agent.post("/api/outreach/drafts").send({ contactId: s.to.id })).status).toBe(400);
  });

  it("somebody else's number in an unsubscribe mail does nothing", async () => {
    const s = await setUp();
    await approved(s.me as never, s.to);
    await send();
    mail.box(s.email).add({ headers: { From: "stranger@example.net", To: s.email, Subject: "unsubscribe 00000000-made-up" }, text: "" });
    expect((await syncMailbox(await account(s.account.id))).handled).toBe(0);
  });

});

describe("a laptop sleeps, and catches up", () => {
  const now = workday(3, 11, Intl.DateTimeFormat().resolvedOptions().timeZone);
  const ran = (minutesAgo: number, ok = true) => ({ at: new Date(now.getTime() - minutesAgo * MINUTE).toISOString(), ok });

  it("starts what's overdue, whatever the clock says", () => {
    expect(dueTasks(now, {})).toEqual(expect.arrayContaining(["dispatch", "sync", "followups", "reminders", "launches", "jobChecks", "discovery", "health", "tidy", "dailyDigest", "weeklyReports"]));
    const fresh = Object.fromEntries(["dispatch", "sync", "followups", "reminders", "launches", "jobChecks", "discovery", "health", "tidy", "dailyDigest", "weeklyReports"].map((t) => [t, ran(0.5)]));
    expect(dueTasks(now, fresh)).toEqual([]);
    expect(dueTasks(now, { ...fresh, dispatch: ran(1), sync: ran(4), discovery: ran(7 * 60) })).toEqual(["dispatch", "discovery"]);
    // Closed for a weekend: everything once, not once per missed time
    const weekend = Object.fromEntries(Object.keys(fresh).map((t) => [t, ran(3 * 24 * 60)]));
    expect(dueTasks(now, weekend)).toHaveLength(Object.keys(fresh).length - (dueTasks(now, weekend).includes("weeklyReports") ? 0 : 1));
  });

  it("does the morning's work once, whenever the laptop opens", () => {
    const at = (h: number) => {
      const d = new Date(now);
      d.setHours(h, 0, 0, 0);
      return d;
    };
    const digest = (clock: Date, last: Date) => dueTasks(clock, { dailyDigest: { at: last.toISOString(), ok: true } }).includes("dailyDigest");
    expect(digest(at(7), at(-15))).toBe(false); // seven in the morning, and yesterday's came at nine
    expect(digest(at(11), at(-15))).toBe(true);
    expect(digest(at(18), at(11))).toBe(false);
  });

  it("tries again soon after a failure, and isn't fooled by a clock that was wrong", () => {
    const discovery = (b: { at: string; ok: boolean }) => dueTasks(now, { discovery: b }).includes("discovery");
    expect(discovery(ran(10, false))).toBe(false);
    expect(discovery(ran(16, false))).toBe(true);
    expect(discovery(ran(16))).toBe(false);
    expect(discovery(ran(-24 * 60))).toBe(true); // "tomorrow"
  });

  it("does what it can without internet, and leaves the rest waiting", async () => {
    await db.update(schema.platformSettings).set({ value: {} }).where(eq(schema.platformSettings.key, "heartbeat"));
    const { agent } = await openMiso();
    const clock = startClock(HOUR);
    await clock.first;
    await clock.stop();
    const done = await vi.waitFor(async () => {
      const beats = await heartbeats();
      for (const t of ["reminders", "health", "tidy", "dailyDigest", "weeklyReports"]) expect(beats[t], t).toMatchObject({ ok: true });
      return beats;
    }, 10_000);
    for (const t of ["dispatch", "sync", "discovery", "jobChecks", "followups", "launches"]) expect(done[t], t).toBeUndefined();
    expect((await agent.get("/api/nav-counts").expect(200)).body.offline).toBe(true);
  });
});

describe("leaving", () => {
  it("deletes everything, the AI keys too, and the next start is a new one", async () => {
    const { agent, id } = await openMiso();
    await db.update(schema.users).set({ email: "asha@example.com" }).where(eq(schema.users.id, id));
    await changeAiSettings({ provider: "claude", keys: { claude: "something encrypted" } });
    await agent.post("/api/account/delete").send({ email: "asha@example.com" }).expect(200);
    expect(await aiSettings()).toEqual({});
    expect(await db.select().from(schema.users)).toEqual([]);
    const next = await owner();
    expect(next).toMatchObject({ email: "", plan: "local" });
    expect(next.id).not.toBe(id);
  });
});
