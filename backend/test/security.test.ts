import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { once } from "node:events";
import { readdirSync, readFileSync } from "node:fs";
import { createServer, type AddressInfo } from "node:net";
import { and, eq, sql } from "drizzle-orm";
import { SignJWT, UnsecuredJWT } from "jose";
import request from "supertest";
import { afterAll, beforeEach, describe, expect, it, onTestFinished, vi } from "vitest";
import { db, pool, schema } from "db";
import { decodeWords, mail } from "./mailServer";
import { account, after, approved, campaign, colleague, connect, DAY, HOUR, job, message, MINUTE, newUser, NO_GAP, notices, person, quiet, type TestUser } from "./helpers";

const google = vi.hoisted(() => {
  Object.assign(process.env, { GOOGLE_CLIENT_ID: "test-google", GOOGLE_CLIENT_SECRET: "test-google-secret", MICROSOFT_CLIENT_ID: "test-microsoft", MICROSOFT_CLIENT_SECRET: "test-microsoft-secret", ADMIN_EMAILS: "Boss@Miso.test, other@miso.test" });
  return { idToken: "", form: {} as Record<string, string> };
});
vi.mock("../src/lib/http", async (orig) => {
  const { fakeFetch } = await import("./mailServer");
  return {
    ...(await orig<object>()),
    httpFetch: async (url: string, init?: { body?: unknown }) => {
      const form = init?.body instanceof URLSearchParams ? Object.fromEntries(init.body) : {};
      // Signing in with Google, as opposed to connecting a mailbox
      if (url === "https://oauth2.googleapis.com/token" && form.code_verifier) {
        google.form = form;
        return Response.json({ access_token: "login", expires_in: 3600, id_token: google.idToken });
      }
      return fakeFetch(url, init as never);
    },
  };
});

const { createApp } = await import("../src/app");
const { config, productionProblems } = await import("../src/config");
const { signSession } = await import("../src/lib/auth");
const { codeAt } = await import("../src/lib/totp");
const { limit } = await import("../src/lib/rateLimit");
const { aiSpentToday, recordAiUse, withinAiBudget } = await import("../src/lib/aiBudget");
const { actingFor } = await import("../src/lib/actor");
const { systemOutbox } = await import("../src/services/systemMail");
const { dispatchDue } = await import("../src/services/dispatch");
const { outlookClientState } = await import("../src/services/mail/providers");
const { readResume } = await import("../src/lib/storage");
const { makePdf } = await import("./pdf");
const app = createApp();

beforeEach(quiet);
afterAll(() => pool.end());

const userRow = async (id: string) => (await db.select().from(schema.users).where(eq(schema.users.id, id)))[0];
const visitor = () => request.agent(app);
const signIn = async (email: string, password: string) => {
  const agent = visitor();
  return { agent, res: await agent.post("/api/auth/login").send({ email, password }) };
};
const isIn = async (agent: ReturnType<typeof visitor>) => (await agent.get("/api/auth/me")).status === 200;
/** The link in the newest account email to this address. */
const linkTo = (email: string, subject: RegExp) => new URL(systemOutbox.findLast((m) => m.to === email && subject.test(m.subject))?.button?.url ?? "https://nothing.sent/");
const codeOf = (secret: string, shift = 0) => codeAt(secret, Math.floor(Date.now() / 30_000) + shift);
/** Run something as if this were the live server. */
async function live<T>(work: () => Promise<T>): Promise<T> {
  const c = config as { NODE_ENV: string };
  const before = c.NODE_ENV;
  c.NODE_ENV = "production";
  try {
    return await work();
  } finally {
    c.NODE_ENV = before;
  }
}
async function admin() {
  const u = await newUser(app, { name: "Boss", email: "boss@miso.test" }).catch(async () => {
    const { agent } = await signIn("boss@miso.test", "supersecret1");
    return { agent, id: (await db.select().from(schema.users).where(eq(schema.users.email, "boss@miso.test")))[0].id, email: "boss@miso.test" } as TestUser;
  });
  await db.update(schema.users).set({ emailVerifiedAt: new Date() }).where(eq(schema.users.id, u.id));
  return u;
}

describe("signing in", () => {
  it("doesn't tell whether an address has an account", async () => {
    const u = await newUser(app);
    const wrong = await visitor().post("/api/auth/login").send({ email: u.email, password: "not the password" });
    const nobody = await visitor().post("/api/auth/login").send({ email: "nobody@nowhere.test", password: "not the password" });
    expect([wrong.status, nobody.status]).toEqual([401, 401]);
    expect(nobody.body).toEqual(wrong.body);
    const before = systemOutbox.length;
    expect((await visitor().post("/api/auth/forgot").send({ email: "nobody@nowhere.test" })).body).toEqual({ ok: true });
    await new Promise((ok) => setTimeout(ok, 50));
    expect(systemOutbox).toHaveLength(before);
  });

  it("the answer never carries a password hash or another secret", async () => {
    const u = await newUser(app);
    const me = JSON.stringify((await u.agent.get("/api/auth/me")).body);
    expect(me).not.toMatch(/hash|totp|backup|sessionVersion|pushSubscriptions/i);
  });

  it("counts attempts, and says when to try again", async () => {
    const key = `someone-${Date.now()}`;
    for (let i = 0; i < 5; i++) await limit("test-login", key, 5, 60_000);
    const refused = await limit("test-login", key, 5, 60_000).catch((e) => e);
    expect(refused).toMatchObject({ status: 429 });
    expect(refused.retryAfter).toBeGreaterThan(50);
    await limit("test-login", `${key}-else`, 5, 60_000); // others aren't affected
    await db.update(schema.rateLimits).set({ resetAt: new Date(Date.now() - 1000) });
    await limit("test-login", key, 5, 60_000); // and it opens again
  });

  it("only our own signature opens a session", async () => {
    const u = await newUser(app);
    const as = (token: string) => request(app).get("/api/auth/me").set("authorization", `Bearer ${token}`);
    expect((await as(await signSession(u.id))).status).toBe(200);
    const forged = await new SignJWT({ v: 1, scope: "web" }).setProtectedHeader({ alg: "HS256" }).setSubject(u.id).setExpirationTime("1d").sign(new TextEncoder().encode("dev-secret-change-me-please-32chars"));
    const unsigned = new UnsecuredJWT({ v: 1, scope: "web" }).setSubject(u.id).setExpirationTime("1d").encode();
    const old = await new SignJWT({ v: 1, scope: "web" }).setProtectedHeader({ alg: "HS256" }).setSubject(u.id).setExpirationTime(Math.floor(Date.now() / 1000) - 10).sign(new TextEncoder().encode(config.JWT_SECRET));
    for (const token of [forged, unsigned, old, "", "nonsense"]) expect((await as(token)).status).toBe(401);
    // The session version is part of it
    expect((await as(await signSession(u.id, 99))).status).toBe(401);
  });

  it("signs out everywhere, except here", async () => {
    const u = await newUser(app);
    const other = await signIn(u.email, "supersecret1");
    expect(await isIn(other.agent)).toBe(true);
    await u.agent.post("/api/auth/logout-everywhere").expect(200);
    expect(await isIn(other.agent)).toBe(false);
    expect(await isIn(u.agent)).toBe(true);
  });

  it("changing the password asks for the old one and signs out the other browsers", async () => {
    const u = await newUser(app);
    const other = await signIn(u.email, "supersecret1");
    expect((await u.agent.post("/api/auth/password").send({ current: "wrong", password: "brand-new-one" })).status).toBe(403);
    expect((await u.agent.post("/api/auth/password").send({ password: "brand-new-one" })).status).toBe(403);
    await u.agent.post("/api/auth/password").send({ current: "supersecret1", password: "brand-new-one" }).expect(200);
    expect(await isIn(other.agent)).toBe(false);
    expect(await isIn(u.agent)).toBe(true);
    expect((await signIn(u.email, "supersecret1")).res.status).toBe(401);
    expect((await signIn(u.email, "brand-new-one")).res.status).toBe(200);
  });
});

describe("password reset and email confirmation", () => {
  it("a reset link works once, signs everybody out and makes older links useless", async () => {
    const u = await newUser(app);
    const ask = async () => {
      const n = systemOutbox.length;
      await visitor().post("/api/auth/forgot").send({ email: u.email.toUpperCase() }).expect(200);
      await vi.waitFor(() => expect(systemOutbox.length).toBeGreaterThan(n));
      return linkTo(u.email, /reset/i);
    };
    const [older, link] = [await ask(), await ask()];
    expect(link.pathname).toBe("/auth/reset");
    const token = link.searchParams.get("token")!;
    // What's stored can't be used to get in
    expect(JSON.stringify(await db.select().from(schema.authTokens))).not.toContain(token);
    await visitor().post("/api/auth/reset").send({ token, password: "short" }).expect(400);
    await visitor().post("/api/auth/reset").send({ token, password: "from-the-email" }).expect(200);
    expect(await isIn(u.agent)).toBe(false);
    expect((await signIn(u.email, "from-the-email")).res.status).toBe(200);
    for (const used of [token, older.searchParams.get("token")!]) expect((await visitor().post("/api/auth/reset").send({ token: used, password: "somebody-elses" })).status).toBe(400);
    expect((await signIn(u.email, "from-the-email")).res.status).toBe(200);
  });

  it("an old link doesn't work", async () => {
    const u = await newUser(app);
    await visitor().post("/api/auth/forgot").send({ email: u.email });
    await vi.waitFor(() => expect(linkTo(u.email, /reset/i).pathname).toBe("/auth/reset"));
    await db.update(schema.authTokens).set({ expiresAt: new Date(Date.now() - 1000) }).where(eq(schema.authTokens.userId, u.id));
    expect((await visitor().post("/api/auth/reset").send({ token: linkTo(u.email, /reset/i).searchParams.get("token"), password: "too-late-now" })).status).toBe(400);
  });

  it("the address counts as confirmed only after the link, which works once", async () => {
    const u = await newUser(app);
    await vi.waitFor(() => expect(linkTo(u.email, /confirm/i).pathname).toBe("/auth/verify"));
    expect((await u.agent.get("/api/auth/me")).body.user.emailVerified).toBe(false);
    const token = linkTo(u.email, /confirm/i).searchParams.get("token");
    // A token for one thing doesn't open another
    expect((await visitor().post("/api/auth/reset").send({ token, password: "not-for-this" })).status).toBe(400);
    await visitor().post("/api/auth/verify").send({ token }).expect(200);
    expect((await u.agent.get("/api/auth/me")).body.user.emailVerified).toBe(true);
    expect((await visitor().post("/api/auth/verify").send({ token })).status).toBe(400);
  });

  it("whoever owns the address gets the account back from somebody who signed up with it", async () => {
    const squatter = await newUser(app, { email: `owner${Date.now()}@example.com` });
    const { secret } = (await squatter.agent.post("/api/auth/two-step/setup").send({ password: "supersecret1" })).body;
    await squatter.agent.post("/api/auth/two-step/enable").send({ code: codeOf(secret) }).expect(200);
    await visitor().post("/api/auth/forgot").send({ email: squatter.email });
    await vi.waitFor(() => expect(linkTo(squatter.email, /reset/i).pathname).toBe("/auth/reset"));
    await visitor().post("/api/auth/reset").send({ token: linkTo(squatter.email, /reset/i).searchParams.get("token"), password: "the-real-owner" }).expect(200);
    expect(await isIn(squatter.agent)).toBe(false);
    const { res } = await signIn(squatter.email, "the-real-owner");
    expect(res.body.user).toMatchObject({ emailVerified: true, twoStep: false });
  });
});

describe("two-step login", () => {
  const withTwoStep = async () => {
    const u = await newUser(app);
    expect((await u.agent.post("/api/auth/two-step/setup").send({ password: "wrong" })).status).toBe(403);
    const setup = await u.agent.post("/api/auth/two-step/setup").send({ password: "supersecret1" }).expect(200);
    expect(setup.body.qr).toMatch(/^<svg/);
    // Not on until a code worked
    expect((await u.agent.post("/api/auth/two-step/enable").send({ code: "000000" })).status).toBe(400);
    expect((await signIn(u.email, "supersecret1")).res.body.user).toBeTruthy();
    const on = await u.agent.post("/api/auth/two-step/enable").send({ code: codeOf(setup.body.secret, -1) }).expect(200);
    return { ...u, secret: setup.body.secret as string, backup: on.body.backupCodes as string[] };
  };

  it("asks for a code after the password, and each code works once", async () => {
    const u = await withTwoStep();
    expect(u.backup).toHaveLength(10);
    const first = await signIn(u.email, "supersecret1");
    expect(first.res.body).toEqual({ twoStep: expect.any(String) });
    expect(first.res.headers["set-cookie"]).toBeUndefined();
    expect(await isIn(first.agent)).toBe(false);
    const code = codeOf(u.secret);
    expect((await first.agent.post("/api/auth/two-step").send({ ticket: first.res.body.twoStep, code: "123" })).status).toBe(400);
    await first.agent.post("/api/auth/two-step").send({ ticket: first.res.body.twoStep, code }).expect(200);
    expect(await isIn(first.agent)).toBe(true);
    // Somebody looked over their shoulder
    const second = await signIn(u.email, "supersecret1");
    expect((await second.agent.post("/api/auth/two-step").send({ ticket: second.res.body.twoStep, code })).status).toBe(400);
    // The ticket of the first sign-in is used up too
    expect((await second.agent.post("/api/auth/two-step").send({ ticket: first.res.body.twoStep, code: codeOf(u.secret, 1) })).status).toBe(400);
  });

  it("a backup code gets you in once when the phone is gone", async () => {
    const u = await withTwoStep();
    expect((await userRow(u.id)).backupCodes).not.toContain(u.backup[0].replace("-", ""));
    const use = async (code: string) => {
      const s = await signIn(u.email, "supersecret1");
      return (await s.agent.post("/api/auth/two-step").send({ ticket: s.res.body.twoStep, code })).status;
    };
    expect(await use(` ${u.backup[3].toUpperCase()} `)).toBe(200);
    expect(await use(u.backup[3])).toBe(400);
    expect(await use(u.backup[4])).toBe(200);
    expect((await userRow(u.id)).backupCodes).toHaveLength(8);
  });

  it("guessing stops after six tries", async () => {
    const u = await withTwoStep();
    const s = await signIn(u.email, "supersecret1");
    const tries: number[] = [];
    for (let i = 0; i < 8; i++) tries.push((await s.agent.post("/api/auth/two-step").send({ ticket: s.res.body.twoStep, code: String(100_000 + i) })).status);
    expect(tries).toEqual([400, 400, 400, 400, 400, 400, 429, 429]);
    expect((await s.agent.post("/api/auth/two-step").send({ ticket: s.res.body.twoStep, code: codeOf(u.secret) })).status).toBe(429);
  });

  it("signing in again and again gives no more tries, until the password changes", async () => {
    const u = await withTwoStep();
    const use = async (password: string, code: string) => {
      const s = await signIn(u.email, password);
      return (await s.agent.post("/api/auth/two-step").send({ ticket: s.res.body.twoStep, code })).status;
    };
    for (let i = 0; i < 30; i++) expect(await use("supersecret1", String(100_000 + i))).toBe(400);
    expect(await use("supersecret1", codeOf(u.secret))).toBe(429);
    await u.agent.post("/api/auth/password").send({ current: "supersecret1", password: "supersecret2" }).expect(200);
    expect(await use("supersecret2", codeOf(u.secret))).toBe(200);
  });

  it("switching it off takes a code", async () => {
    const u = await withTwoStep();
    expect((await u.agent.post("/api/auth/two-step/disable").send({ code: "111111" })).status).toBe(400);
    await u.agent.post("/api/auth/two-step/disable").send({ code: codeOf(u.secret) }).expect(200);
    expect((await signIn(u.email, "supersecret1")).res.body.user.twoStep).toBe(false);
    expect((await userRow(u.id)).totpSecret).toBeNull();
  });
});

describe("signing in with Google", () => {
  let n = 0;
  const token = (nonce: string, claims: Record<string, unknown>) =>
    new UnsecuredJWT({ nonce, email_verified: true, name: "Asha Verma", ...claims }).setIssuer("https://accounts.google.com").setAudience(String(claims.aud ?? "test-google")).setSubject(String(claims.sub ?? `g${++n}`)).setExpirationTime("5m").encode();
  /** The whole trip: our page, Google, back to our page. */
  const trip = async (claims: Record<string, unknown>, o: { otherBrowser?: boolean; nonce?: string } = {}) => {
    const agent = visitor();
    const { url } = (await agent.post("/api/auth/google/start").expect(200)).body;
    const at = new URL(url).searchParams;
    expect(at.get("code_challenge_method")).toBe("S256");
    google.idToken = token(o.nonce ?? at.get("nonce")!, claims);
    const back = await visitor().get("/api/oauth/google/callback").query({ state: at.get("state"), code: "from-google" });
    const ticket = new URL(back.headers.location).searchParams.get("google");
    const finish = (a = o.otherBrowser ? visitor() : agent) => a.post("/api/auth/google/finish").send({ ticket, timezone: "Asia/Kolkata" });
    return { agent, res: await finish(), finish, challenge: at.get("code_challenge") };
  };

  it("makes an account with a confirmed address, and finds it again", async () => {
    const email = `google${Date.now()}@example.com`;
    const first = await trip({ sub: "g-new", email });
    expect(first.res.status).toBe(200);
    expect(first.res.body.user).toMatchObject({ email, emailVerified: true, google: true, hasPassword: false });
    expect(await isIn(first.agent)).toBe(true);
    // What we showed at the start fits what we handed over at the end
    expect(createHash("sha256").update(google.form.code_verifier).digest("base64url")).toBe(first.challenge);
    expect((await first.finish(first.agent)).status).toBe(400); // once
    // The same Google account, also after its address changed
    const again = await trip({ sub: "g-new", email: `moved${Date.now()}@example.com` });
    expect(again.res.body.user.id).toBe(first.res.body.user.id);
    // No password means no password sign-in
    expect((await signIn(email, "")).res.status).toBe(401);
  });

  it("only finishes in the browser that started it", async () => {
    const r = await trip({ email: `cross${Date.now()}@example.com` }, { otherBrowser: true });
    expect(r.res.status).toBe(400);
    expect(await isIn(r.agent)).toBe(false);
  });

  it("refuses an address Google hasn't confirmed, and an answer meant for somebody else", async () => {
    const email = `bad${Date.now()}@example.com`;
    expect((await trip({ email, email_verified: false })).res.status).toBe(400);
    expect((await trip({ email, aud: "another-app" })).res.status).toBe(400);
    expect((await trip({ email }, { nonce: "replayed" })).res.status).toBe(400);
    expect(await db.select().from(schema.users).where(eq(schema.users.email, email))).toHaveLength(0);
  });

  it("links to a confirmed account; takes back one that wasn't confirmed", async () => {
    const mine = await newUser(app);
    await db.update(schema.users).set({ emailVerifiedAt: new Date() }).where(eq(schema.users.id, mine.id));
    const linked = await trip({ sub: "g-mine", email: mine.email });
    expect(linked.res.body.user.id).toBe(mine.id);
    expect(await isIn(mine.agent)).toBe(true);
    expect((await signIn(mine.email, "supersecret1")).res.status).toBe(200);
    // Another Google account with this address doesn't get in
    expect((await trip({ sub: "g-else", email: mine.email })).res.status).toBe(403);

    const squatter = await newUser(app);
    const owner = await trip({ sub: "g-owner", email: squatter.email });
    expect(owner.res.body.user).toMatchObject({ id: squatter.id, emailVerified: true, hasPassword: false });
    expect(await isIn(squatter.agent)).toBe(false);
    expect((await signIn(squatter.email, "supersecret1")).res.status).toBe(401);
  });

  it("two-step login still counts", async () => {
    const u = await newUser(app);
    const { secret } = (await u.agent.post("/api/auth/two-step/setup").send({ password: "supersecret1" })).body;
    await u.agent.post("/api/auth/two-step/enable").send({ code: codeOf(secret) }).expect(200);
    await db.update(schema.users).set({ emailVerifiedAt: new Date() }).where(eq(schema.users.id, u.id));
    const r = await trip({ sub: "g-two", email: u.email });
    expect(r.res.body).toEqual({ twoStep: expect.any(String) });
    expect(await isIn(r.agent)).toBe(false);
  });
});

describe("the Chrome extension", () => {
  const ID = "abcdefghijklmnopabcdefghijklmnop";
  const verifier = "a-long-random-string-only-the-extension-knows-1234";
  const challenge = createHash("sha256").update(verifier).digest("base64url");
  const pair = async (u: TestUser) => {
    const ok = await u.agent.post("/api/auth/extension/authorize").send({ extensionId: ID, challenge }).expect(200);
    const to = new URL(ok.body.redirect);
    expect(to.host).toBe(`${ID}.chromiumapp.org`);
    return to.searchParams.get("code")!;
  };
  const redeem = (code: string, v = verifier) => request(app).post("/api/auth/extension/token").send({ code, verifier: v });

  it("gets its own short sign-in, only with the secret it started with, and only once", async () => {
    const u = await newUser(app);
    const code = await pair(u);
    expect((await redeem(code, `${verifier}x`)).status).toBe(400);
    const token = (await redeem(code)).body.token as string;
    expect(token).toBeTruthy();
    expect((await redeem(code)).status).toBe(400);
    const as = (method: "get" | "post", path: string) => request(app)[method](path).set("authorization", `Bearer ${token}`);
    expect((await as("get", "/api/extension/kit?url=https://jobs.example.com/1")).status).toBe(200);
    // Nothing else opens with it
    for (const [method, path] of [["get", "/api/mailboxes"], ["get", "/api/inbox"], ["get", "/api/account/export"], ["get", "/api/auth/me"], ["post", "/api/auth/logout-everywhere"], ["post", "/api/auth/extension/authorize"], ["post", "/api/sending/pause"]] as const) {
      expect((await as(method, path)).status, path).toBe(403);
    }
    await u.agent.post("/api/auth/logout-everywhere").expect(200);
    expect((await as("get", "/api/extension/kit?url=https://jobs.example.com/1")).status).toBe(401);
  });

  it("needs somebody signed in on the website, and an extension we know", async () => {
    expect((await visitor().post("/api/auth/extension/authorize").send({ extensionId: ID, challenge })).status).toBe(401);
    const u = await newUser(app);
    expect((await u.agent.post("/api/auth/extension/authorize").send({ extensionId: "evil.example/?x=", challenge })).status).toBe(403);
    await live(async () => expect((await u.agent.post("/api/auth/extension/authorize").send({ extensionId: ID, challenge })).status).toBe(403));
  });

  it("other websites can't read our answers", async () => {
    const from = (origin: string) => request(app).get("/api/auth/providers").set("origin", origin);
    expect((await from("https://evil.example")).headers["access-control-allow-origin"]).toBeUndefined();
    expect((await from(config.APP_URL)).headers["access-control-allow-origin"]).toBe(config.APP_URL);
    expect((await from(`chrome-extension://${ID}`)).headers["access-control-allow-origin"]).toBe(`chrome-extension://${ID}`);
    await live(async () => expect((await from(`chrome-extension://${ID}`)).headers["access-control-allow-origin"]).toBeUndefined());
  });
});

describe("connecting a mailbox", () => {
  const start = async (u: TestUser, provider: "google" | "microsoft" = "google") => new URL((await u.agent.post(`/api/mailboxes/oauth/${provider}/start`).expect(200)).body.url).searchParams.get("state")!;
  const comeBack = async (query: Record<string, string>, provider = "google") => new URL((await visitor().get(`/api/oauth/${provider}/callback`).query(query)).headers.location);

  it.each(["google", "microsoft"] as const)("works for whoever started it, once (%s)", async (provider) => {
    const u = await newUser(app, { plan: "pro" });
    const email = `mine${Date.now()}@${provider === "google" ? "gmail.com" : "outlook.com"}`;
    mail.open(provider === "google" ? "gmail" : "outlook", email);
    const state = await start(u, provider);
    const back = await comeBack({ state, code: `code:${email}` }, provider);
    expect(back.pathname).toBe("/settings");
    const ticket = back.searchParams.get("connect");
    // Until here nothing is linked, and the state itself opens nothing
    expect((await u.agent.get("/api/mailboxes")).body.items).toHaveLength(0);
    expect((await u.agent.post("/api/mailboxes/oauth/finish").send({ ticket: state })).status).toBe(400);
    const done = await u.agent.post("/api/mailboxes/oauth/finish").send({ ticket }).expect(200);
    expect(done.body.account).toMatchObject({ email, status: "active", provider: provider === "google" ? "gmail" : "outlook" });
    expect((await u.agent.post("/api/mailboxes/oauth/finish").send({ ticket })).status).toBe(400);
    const list = JSON.stringify((await u.agent.get("/api/mailboxes")).body);
    expect(list).toContain(email);
    expect(list).not.toMatch(/accessToken|refreshToken|syncCursor|subscriptionId|tok:|ref:/);
    // Tokens are encrypted where they're stored
    expect((await account(done.body.account.id)).refreshToken).not.toContain("ref:");
  });

  it("a link sent to a stranger can't put their mailbox in the sender's account", async () => {
    const sender = await newUser(app);
    const email = `victim${Date.now()}@gmail.com`;
    mail.open("gmail", email);
    const ticket = (await comeBack({ state: await start(sender), code: `code:${email}` })).searchParams.get("connect")!;
    // The ticket arrived in the stranger's browser. Signed in or not, it does nothing there
    const stranger = await newUser(app);
    expect((await stranger.agent.post("/api/mailboxes/oauth/finish").send({ ticket })).status).toBe(403);
    expect((await visitor().post("/api/mailboxes/oauth/finish").send({ ticket })).status).toBe(401);
    expect(await db.select().from(schema.emailAccounts).where(eq(schema.emailAccounts.email, email))).toHaveLength(0);
  });

  it("says no in words when something is off", async () => {
    const u = await newUser(app);
    expect((await comeBack({ state: "made-up", code: "x" })).searchParams.get("mailbox_error")).toBe("expired");
    expect((await comeBack({ state: await start(u), error: "access_denied" })).searchParams.get("mailbox_error")).toBe("denied");
    expect((await comeBack({ state: await start(u, "microsoft"), code: "x" })).searchParams.get("mailbox_error")).toBe("expired"); // the other provider
    const state = await start(u);
    await db.update(schema.oauthStates).set({ createdAt: new Date(Date.now() - HOUR) }).where(eq(schema.oauthStates.state, state));
    expect((await comeBack({ state, code: "x" })).searchParams.get("mailbox_error")).toBe("expired");
  });

  it("the plan's number of mailboxes counts, but reconnecting always works", async () => {
    const u = await newUser(app);
    const mine = await connect(u, "gmail");
    await db.update(schema.emailAccounts).set({ status: "error", lastError: "revoked" }).where(eq(schema.emailAccounts.id, mine.account.id));
    const other = `second${Date.now()}@gmail.com`;
    mail.open("gmail", other);
    const extra = (await comeBack({ state: await start(u), code: `code:${other}` })).searchParams.get("connect");
    expect((await u.agent.post("/api/mailboxes/oauth/finish").send({ ticket: extra })).status).toBe(403);
    const again = (await comeBack({ state: await start(u), code: `code:${mine.email}` })).searchParams.get("connect");
    await u.agent.post("/api/mailboxes/oauth/finish").send({ ticket: again }).expect(200);
    expect(await account(mine.account.id)).toMatchObject({ status: "active", lastError: null });
  });

  it("disconnecting takes back access at Google and forgets the mailbox", async () => {
    const u = await newUser(app);
    const box = await connect(u, "gmail");
    await u.agent.delete(`/api/mailboxes/${box.account.id}`).expect(200);
    expect(mail.requests(/POST \/revoke/).at(-1)?.body).toEqual({ token: `ref:${box.email}` });
    expect(await account(box.account.id)).toBeUndefined();
    // Two people sharing one address: the first to leave doesn't cut off the other
    const [a, b] = [await newUser(app), await newUser(app)];
    const shared = await connect(a, "gmail");
    await connect(b, "gmail", { email: shared.email });
    const before = mail.requests(/POST \/revoke/).length;
    await a.agent.delete(`/api/mailboxes/${shared.account.id}`).expect(200);
    expect(mail.requests(/POST \/revoke/)).toHaveLength(before);
  });
});

/** Everything one user can have, and every address in the API that names one of those things. */
describe("nobody gets at somebody else's things", () => {
  const own = async () => {
    const u = await newUser(app, { plan: "pro" });
    const box = await connect(u);
    const to = await person();
    const theJob = await job(to.companyId, to.company.name);
    const c = await campaign(u.id);
    const sent = await approved(u, to, { jobId: theJob.id });
    await db.update(schema.messages).set({ campaignId: c.id }).where(eq(schema.messages.id, sent.id));
    await dispatchDue(new Date(Date.now() + 6 * MINUTE), NO_GAP);
    const second = await colleague(to.companyId, { name: "Dev Malhotra", email: `dev@${to.company.domain}` });
    const draft = (await u.agent.post("/api/outreach/drafts").send({ contactId: second.id, jobId: theJob.id }).expect(201)).body.message;
    const [planned] = await db.select().from(schema.messages).where(eq(schema.messages.parentId, sent.id));
    const [reply] = await db.insert(schema.replies).values({ userId: u.id, messageId: sent.id, applicationId: sent.applicationId, emailAccountId: box.account.id, fromEmail: to.email!, body: "Let's talk", category: "interested" }).returning();
    const reminder = (await u.agent.post("/api/crm/reminders").send({ text: "Call Riya", dueAt: new Date(Date.now() + DAY).toISOString() }).expect(201)).body.reminder;
    await u.agent.post("/api/mailboxes/suppressions").send({ email: `blocked${Date.now()}@example.com` }).expect(201);
    const [blocked] = await db.select().from(schema.suppressions).where(eq(schema.suppressions.userId, u.id));
    await u.agent.post("/api/network/people").send({ name: "Karan Shah", company: to.company.name }).expect(201);
    const [friend] = await db.select().from(schema.connections).where(eq(schema.connections.userId, u.id));
    const intro = (await u.agent.post("/api/network/intros").send({ companyId: to.companyId, connectionId: friend.id }).expect(201)).body.intro;
    const proof = (await u.agent.post("/api/proof").send({ companyId: to.companyId, notes: "The signup page loads slowly on phones." }).expect(201)).body.page;
    const added = (await u.agent.post("/api/jobs/import").send({ title: "Tea Taster", company: to.company.name, companyWebsite: to.company.domain, url: `https://${to.company.domain}/jobs/tea`, description: "A note to myself." }).expect(201)).body.jobs[0];
    const mine = (await u.agent.post(`/api/companies/${to.companyId}/contacts`).send({ name: "Private Person", email: `private${Date.now()}@${to.company.domain}` }).expect(201)).body.contact;
    return { u, ids: { message: sent.id, draft: draft.id as string, planned: planned.id, campaign: c.id, reply: reply.id, application: sent.applicationId!, reminder: reminder.id as string, mailbox: box.account.id, suppression: blocked.id, intro: intro.id as string, proof: proof.id as string, contact: mine.id as string, job: added.id as string } };
  };
  type Kind = keyof Awaited<ReturnType<typeof own>>["ids"];

  const PRIVATE: Record<string, { of: Kind[]; body?: object }> = {
    "GET /outreach/messages/:id": { of: ["message", "draft", "planned"] },
    "PATCH /outreach/messages/:id": { of: ["draft"], body: { body: "Changed by somebody else" } },
    "POST /outreach/messages/:id/approve": { of: ["draft"], body: { sendNow: true } },
    "POST /outreach/messages/:id/cancel": { of: ["draft", "planned"] },
    "POST /outreach/messages/:id/regenerate": { of: ["draft"] },
    "POST /outreach/messages/:id/undo": { of: ["message", "draft"] },
    "POST /outreach/messages/:id/write": { of: ["planned"] },
    "GET /campaigns/:id": { of: ["campaign"] },
    "PATCH /campaigns/:id": { of: ["campaign"], body: { name: "Not yours" } },
    "DELETE /campaigns/:id": { of: ["campaign"] },
    "POST /campaigns/:id/launch": { of: ["campaign"], body: {} },
    "POST /contacts/:id/posts": { of: ["contact"] },
    "PATCH /contacts/:id": { of: ["contact"], body: { name: "Somebody Else" } },
    "POST /contacts/:id/verify": { of: ["contact"] },
    "GET /crm/applications/:id": { of: ["application"] },
    "PATCH /crm/applications/:id": { of: ["application"], body: { stage: "offer" } },
    "DELETE /crm/applications/:id": { of: ["application"] },
    "POST /crm/applications/:id/notes": { of: ["application"], body: { text: "hello" } },
    "POST /crm/applications/:id/prep": { of: ["application"] },
    "PATCH /crm/reminders/:id": { of: ["reminder"], body: { done: true } },
    "GET /jobs/:id": { of: ["job"] },
    "POST /jobs/:id/check": { of: ["job"] },
    "POST /jobs/:id/status": { of: ["job"], body: { status: "saved" } },
    "POST /jobs/:id/ai-match": { of: ["job"] },
    "GET /jobs/:id/kit": { of: ["job"] },
    "GET /jobs/:id/resume": { of: ["job"] },
    "POST /jobs/:id/resume": { of: ["job"] },
    "PATCH /jobs/:id/resume": { of: ["job"], body: { undo: ["1"] } },
    "GET /jobs/:id/resume.pdf": { of: ["job"] },
    "POST /jobs/:id/cover-letter": { of: ["job"] },
    "POST /jobs/:id/applied": { of: ["job"], body: {} },
    "GET /inbox/:id": { of: ["reply"] },
    "GET /inbox/:id/booking-links": { of: ["reply"] },
    "POST /inbox/:id/category": { of: ["reply"], body: { category: "rejected" } },
    "POST /inbox/:id/handled": { of: ["reply"], body: {} },
    "POST /inbox/:id/interview": { of: ["reply"], body: { at: new Date(Date.now() + DAY).toISOString() } },
    "POST /inbox/:id/respond": { of: ["reply"], body: { body: "Hi, this isn't me." } },
    "DELETE /mailboxes/:id": { of: ["mailbox"] },
    "PATCH /mailboxes/:id": { of: ["mailbox"], body: { dailyLimit: 1 } },
    "GET /mailboxes/:id/health": { of: ["mailbox"] },
    "POST /mailboxes/:id/check": { of: ["mailbox"] },
    "POST /mailboxes/:id/placement-check": { of: ["mailbox"] },
    "POST /mailboxes/:id/placement-test": { of: ["mailbox"], body: { seedAccountId: "00000000-0000-4000-8000-000000000000" } },
    "DELETE /mailboxes/suppressions/:id": { of: ["suppression"] },
    "PATCH /network/intros/:id": { of: ["intro"], body: { status: "agreed" } },
    "DELETE /network/intros/:id": { of: ["intro"] },
    "GET /proof/:id/page.pdf": { of: ["proof"] },
    "PATCH /proof/:id": { of: ["proof"], body: { published: true } },
    "DELETE /proof/:id": { of: ["proof"] },
  };
  /** Companies are the same for everybody; what's personal about them hangs on the signed-in user. */
  const SHARED = /^\w+ \/companies\//;
  const ADMINS = /^\w+ \/(org|admin)\//;

  it("this list has every address with an id in it", () => {
    const at: Record<string, string> = { accountRouter: "account", adminRouter: "admin", campaignsRouter: "campaigns", companiesRouter: "companies", contactsRouter: "contacts", crmRouter: "crm", inboxRouter: "inbox", jobsRouter: "jobs", kitRouter: "jobs", mailboxesRouter: "mailboxes", networkRouter: "network", orgRouter: "org", outreachRouter: "outreach", proofRouter: "proof" };
    const dir = new URL("../src/routes/", import.meta.url);
    const found = readdirSync(dir).flatMap((f) => [...readFileSync(new URL(f, dir), "utf8").matchAll(/(\w+Router)\.(get|post|put|patch|delete)\(\s*"([^"]*:id[^"]*)"/g)].map(([, r, method, path]) => `${method.toUpperCase()} /${at[r] ?? r}${path}`));
    expect(found.length).toBeGreaterThan(40);
    expect(found.filter((r) => !PRIVATE[r] && !SHARED.test(r) && !ADMINS.test(r))).toEqual([]);
  });

  it("a stranger gets \"not found\" everywhere, and nothing changes", async () => {
    const { u, ids } = await own();
    const stranger = await newUser(app, { plan: "pro" });
    await connect(stranger);
    const state = async () => {
      const { exportedAt: _, ...all } = (await u.agent.get("/api/account/export").expect(200)).body;
      return all;
    };
    const before = await state();
    const tried: string[] = [];
    for (const [route, { of, body }] of Object.entries(PRIVATE)) {
      const [method, path] = route.split(" ");
      for (const kind of of) {
        const url = `/api${path.replace(":id", ids[kind])}`;
        const res = await stranger.agent[method.toLowerCase() as "get" | "post" | "patch" | "delete"](url).send(body);
        if (res.status !== 404) tried.push(`${route} (${kind}) → ${res.status} ${JSON.stringify(res.body).slice(0, 100)}`);
        expect((await request(app)[method.toLowerCase() as "get"](url).send(body)).status, `${route} signed out`).toBe(401);
      }
    }
    expect(tried).toEqual([]);
    expect(await state()).toEqual(before);
    // The owner can
    expect((await u.agent.get(`/api/outreach/messages/${ids.message}`)).status).toBe(200);
  }, 60_000);

  it("ids inside a request are checked too", async () => {
    const { u, ids } = await own();
    const stranger = await newUser(app, { plan: "pro" });
    const box = await connect(stranger);
    const refused = async (res: Promise<{ status: number; body: unknown }>, what: string) => expect((await res).status, `${what}: ${JSON.stringify((await res).body)}`).toBe(404);
    await refused(stranger.agent.post("/api/outreach/drafts").send({ contactId: ids.contact }), "writing to a private contact");
    await refused(stranger.agent.post("/api/crm/reminders").send({ text: "x", dueAt: new Date().toISOString(), applicationId: ids.application }), "a reminder on their application");
    await refused(stranger.agent.post("/api/inbox/simulate").send({ messageId: ids.message, body: "hi" }).then((r) => ({ status: r.status === 400 ? 404 : r.status, body: r.body })), "a made-up answer");
    await refused(stranger.agent.post(`/api/mailboxes/${box.account.id}/placement-test`).send({ seedAccountId: ids.mailbox }), "a test to their mailbox");
    await refused(stranger.agent.post("/api/campaigns").send({ name: "x", emailAccountId: ids.mailbox }), "a campaign from their mailbox");
    const mine = (await stranger.agent.post("/api/campaigns").send({ name: "Mine" }).expect(201)).body.campaign;
    await refused(stranger.agent.patch(`/api/campaigns/${mine.id}`).send({ emailAccountId: ids.mailbox }), "moving a campaign to their mailbox");
    const [friend] = await db.select().from(schema.connections).where(eq(schema.connections.userId, u.id));
    const [company] = await db.select().from(schema.companies).limit(1);
    await refused(stranger.agent.post("/api/network/intros").send({ companyId: company.id, connectionId: friend.id }), "an introduction through their friend");
    // A job somebody typed in: not for an email, a campaign, a page for the company or a public profile
    const { job, contact } = { job: ids.job, contact: (await db.select().from(schema.messages).where(eq(schema.messages.id, ids.message)))[0].contactId };
    await refused(stranger.agent.post("/api/outreach/drafts").send({ contactId: contact, jobId: job }), "an email about their job");
    expect((await stranger.agent.post("/api/campaigns/preview").send({ filters: { jobIds: [job] } }).expect(200)).body).toMatchObject({ count: 0, items: [] });
    expect((await u.agent.post("/api/campaigns/preview").send({ filters: { jobIds: [job] } }).expect(200)).body.count).toBe(1);
    const [{ companyId }] = await db.select().from(schema.jobs).where(eq(schema.jobs.id, job));
    const page = (await stranger.agent.post("/api/proof").send({ companyId, jobId: job, notes: "The signup page loads slowly on phones." }).expect(201)).body.page;
    expect(page.jobId).toBeNull();
    await stranger.agent.put("/api/profile").send({ publicVisible: true }).expect(200);
    const open = await request(app).get(`/api/public/${(await userRow(stranger.id)).publicSlug}?for=${job}`);
    expect(open.body).toMatchObject({ name: expect.any(String), tailoredFor: null });
    // A list never shows another user's rows, whatever the filter says
    expect((await stranger.agent.get(`/api/outreach/messages?applicationId=${ids.application}`)).body.items).toEqual([]);
  });

  it("a private contact stays private on the company page", async () => {
    const { u, ids } = await own();
    const [c] = await db.select().from(schema.contacts).where(eq(schema.contacts.id, ids.contact));
    const stranger = await newUser(app);
    const names = async (who: TestUser) => (await who.agent.get(`/api/companies/${c.companyId}`)).body.contacts.map((x: { name: string }) => x.name);
    expect(await names(u)).toContain("Private Person");
    expect(await names(stranger)).not.toContain("Private Person");
  });

  it("a shared browser shows the notifications of whoever turned them on last", async () => {
    const [first, second] = [await newUser(app), await newUser(app)];
    const browser = (id: string) => ({ endpoint: `https://fcm.googleapis.com/fcm/send/${id}-${first.id}`, keys: { p256dh: "key", auth: "auth" } });
    const on = async (u: TestUser) => (await userRow(u.id)).pushSubscriptions.map((s) => (s as { endpoint: string }).endpoint);
    const [shared, phone] = [browser("shared"), browser("phone")];
    for (const b of [shared, phone, shared]) expect((await first.agent.post("/api/notifications/push-subscribe").send(b)).status).toBe(201);
    expect(await on(first)).toEqual([phone.endpoint, shared.endpoint]);

    expect((await second.agent.post("/api/notifications/push-subscribe").send(shared)).status).toBe(201);
    expect(await on(second)).toEqual([shared.endpoint]);
    expect(await on(first)).toEqual([phone.endpoint]);
    // Only a browser maker's push service can be written to
    expect((await second.agent.post("/api/notifications/push-subscribe").send({ ...shared, endpoint: "https://example.com/push" })).status).toBe(400);
  });
});

describe("colleges", () => {
  it("only the people who run Miso can switch on the college plan", async () => {
    const boss = await admin();
    const teacher = await newUser(app, { name: "Teacher" });
    const { org, pending } = await live(async () => (await teacher.agent.post("/api/org").send({ name: "Made-up College", seats: 5000 }).expect(201)).body);
    expect(pending).toBe(true);
    expect((await userRow(teacher.id)).plan).toBe("trial");
    const student = await newUser(app);
    expect((await student.agent.post("/api/org/join").send({ inviteCode: org.inviteCode })).body.pending).toBe(true);
    expect((await userRow(student.id)).plan).toBe("trial");
    // Not by asking nicely
    for (const who of [teacher, student]) {
      expect((await who.agent.post(`/api/admin/orgs/${org.id}/approve`)).status).toBe(404);
      expect((await who.agent.get("/api/admin/overview")).status).toBe(404);
    }
    const seen = (await boss.agent.get("/api/admin/overview").expect(200)).body;
    expect(seen.organizations.map((o: { id: string }) => o.id)).toContain(org.id);
    await boss.agent.post(`/api/admin/orgs/${org.id}/approve`).expect(200);
    expect([(await userRow(teacher.id)).plan, (await userRow(student.id)).plan]).toEqual(["college", "college"]);
    expect((await notices(teacher)).some((n) => n.type === "org")).toBe(true);
    expect((await boss.agent.post(`/api/admin/orgs/${org.id}/approve`)).status).toBe(404);
  });

  it("an admin's address has to be confirmed first", async () => {
    const boss = await admin();
    await db.update(schema.users).set({ emailVerifiedAt: null }).where(eq(schema.users.id, boss.id));
    expect((await boss.agent.get("/api/admin/overview")).status).toBe(404);
    expect((await boss.agent.post("/api/admin/sending").send({ off: true, reason: "x" })).status).toBe(404);
    expect((await boss.agent.get("/api/auth/me")).body.user.admin).toBe(false);
  });

  it("the invite code is for admins, seats are counted, and nobody loses a better plan", async () => {
    const teacher = await newUser(app);
    const { org } = (await teacher.agent.post("/api/org").send({ name: "Small College", seats: 3 }).expect(201)).body;
    const students = await Promise.all([newUser(app, { plan: "pro" }), newUser(app), newUser(app), newUser(app)]);
    const joined = await Promise.all(students.map((s) => s.agent.post("/api/org/join").send({ inviteCode: org.inviteCode })));
    expect(joined.filter((r) => r.status === 200)).toHaveLength(2);
    const inside = students.filter((_, i) => joined[i].status === 200);
    expect((await inside[0].agent.get("/api/auth/me")).body.org).toMatchObject({ name: "Small College", inviteCode: null });
    expect((await teacher.agent.get("/api/auth/me")).body.org.inviteCode).toBe(org.inviteCode);
    for (const path of ["students", "rotate-invite"]) expect((await inside[0].agent[path === "students" ? "get" : "post"](`/api/org/${path}`)).status).toBe(403);
    const plans = await Promise.all(students.map(async (s, i) => (joined[i].status === 200 ? (await userRow(s.id)).plan : null)));
    expect(plans[0] === null || plans[0] === "pro").toBe(true);

    const paying = await newUser(app, { plan: "pro" });
    await db.update(schema.organizations).set({ seats: 10 }).where(eq(schema.organizations.id, org.id));
    await paying.agent.post("/api/org/join").send({ inviteCode: org.inviteCode }).expect(200);
    expect((await userRow(paying.id)).plan).toBe("pro");
    await paying.agent.post("/api/org/leave").expect(200);
    expect((await userRow(paying.id)).plan).toBe("pro");
    // The old code stops working once there's a new one
    await teacher.agent.post("/api/org/rotate-invite").expect(200);
    expect((await (await newUser(app)).agent.post("/api/org/join").send({ inviteCode: org.inviteCode })).status).toBe(400);
  });

  it("the last admin can't walk away from the others, but can hand over", async () => {
    const teacher = await newUser(app, { name: "First Admin" });
    const { org } = (await teacher.agent.post("/api/org").send({ name: "Handover College" }).expect(201)).body;
    const student = await newUser(app);
    await student.agent.post("/api/org/join").send({ inviteCode: org.inviteCode }).expect(200);
    expect((await student.agent.post(`/api/org/students/${student.id}/role`).send({ role: "admin" })).status).toBe(403);
    expect((await teacher.agent.post("/api/org/leave")).status).toBe(409);
    expect((await teacher.agent.post("/api/account/delete").send({ email: teacher.email, password: "supersecret1" })).status).toBe(409);
    expect(await userRow(teacher.id)).toBeTruthy();
    expect((await teacher.agent.post(`/api/org/students/${teacher.id}/role`).send({ role: "member" })).status).toBe(400);
    // Somebody from another college isn't theirs to change
    const outsider = await newUser(app);
    expect((await teacher.agent.post(`/api/org/students/${outsider.id}/role`).send({ role: "admin" })).status).toBe(404);
    expect((await teacher.agent.post(`/api/org/students/${outsider.id}/remove`)).status).toBe(404);
    await teacher.agent.post(`/api/org/students/${student.id}/role`).send({ role: "admin" }).expect(200);
    await teacher.agent.post("/api/org/leave").expect(200);
    expect((await student.agent.get("/api/org/students").expect(200)).body.students).toHaveLength(1);
  });
});

describe("what goes into an email's headers", () => {
  it("line breaks and brackets in names can't add headers or another address", async () => {
    const u = await newUser(app, { name: 'Asha\r\nBcc: everyone@example.com <evil@example.com>"' });
    const box = await connect(u);
    const to = await person({ name: "Riya\r\nCc: more@example.com <x@y.zz>" });
    await approved(u, to, { subject: "Hello\r\nBcc: third@example.com", confirm: ["wrong_person"] });
    await dispatchDue(new Date(Date.now() + 6 * MINUTE), NO_GAP);
    const [m] = box.box.sent;
    expect(Object.keys(m.headers).filter((h) => /^b?cc$/i.test(h))).toEqual([]);
    expect(decodeWords(m.headers.From)).toMatch(new RegExp(`<${box.email}>$`));
    expect(m.headers.From.match(/</g)).toHaveLength(1);
    expect(m.headers.To.endsWith(`<${to.email}>`)).toBe(true);
    expect(m.headers.To.match(/</g)).toHaveLength(1);
    expect(decodeWords(m.headers.Subject)).not.toContain("\n");
  });
});

describe("webhooks and the outside world", () => {
  it("Gmail's notice needs our token, and only makes us look", async () => {
    const u = await newUser(app);
    const box = await connect(u);
    const body = { message: { data: Buffer.from(JSON.stringify({ emailAddress: box.email, historyId: "99" })).toString("base64") } };
    await live(async () => expect((await request(app).post("/api/webhooks/gmail").send(body)).status).toBe(403));
    const c = config as { GOOGLE_PUBSUB_VERIFICATION_TOKEN?: string };
    c.GOOGLE_PUBSUB_VERIFICATION_TOKEN = "the-real-token-1234";
    try {
      expect((await request(app).post("/api/webhooks/gmail?token=wrong").send(body)).status).toBe(403);
      expect(mail.requests(/history/)).toHaveLength(0);
      await request(app).post("/api/webhooks/gmail?token=the-real-token-1234").send(body).expect(204);
      await vi.waitFor(() => expect(mail.requests(/history/).length).toBeGreaterThan(0));
      await request(app).post("/api/webhooks/gmail?token=the-real-token-1234").send({ message: { data: "not json" } }).expect(204);
    } finally {
      c.GOOGLE_PUBSUB_VERIFICATION_TOKEN = undefined;
    }
  });

  it("Outlook's notice needs the secret of that very subscription", async () => {
    const u = await newUser(app);
    const box = await connect(u, "outlook");
    await db.update(schema.emailAccounts).set({ subscriptionId: "sub-1" }).where(eq(schema.emailAccounts.id, box.account.id));
    const note = (clientState: string) => request(app).post("/api/webhooks/outlook").send({ value: [{ subscriptionId: "sub-1", clientState }] }).expect(202);
    await note("guess");
    await new Promise((ok) => setTimeout(ok, 100));
    expect(mail.requests(/messages/)).toHaveLength(0);
    await note(outlookClientState(box.account.id));
    await vi.waitFor(() => expect(mail.requests(/messages/).length).toBeGreaterThan(0));
  });

  it("answers can't be framed, sniffed or cached", async () => {
    const u = await newUser(app);
    const res = await u.agent.get("/api/mailboxes").expect(200);
    expect(res.headers).toMatchObject({ "x-content-type-options": "nosniff", "cache-control": "no-store" });
    expect(res.headers["content-security-policy"]).toContain("frame-ancestors 'none'");
    expect(res.headers["x-powered-by"]).toBeUndefined();
  });

  it("a made-up answer can't be planted on the live server", async () => {
    const u = await newUser(app);
    const box = await connect(u);
    const m = await approved(u, await person());
    expect(box.account.id).toBeTruthy();
    await live(async () => {
      expect((await u.agent.post("/api/inbox/simulate").send({ messageId: m.id, body: "hi" })).status).toBe(403);
      expect((await u.agent.post("/api/billing/plan").send({ plan: "pro" })).status).toBe(403);
      expect((await u.agent.post("/api/mailboxes/dev").send({})).status).toBe(403);
    });
  });
});

describe("the daily AI budget", () => {
  it("counts what every call cost, warns the admins, and then stops", async () => {
    const boss = await admin();
    const u = await newUser(app);
    const c = config as { AI_DAILY_BUDGET_USD: number };
    const before = c.AI_DAILY_BUDGET_USD;
    await db.update(schema.aiUsage).set({ costMicros: 0 });
    c.AI_DAILY_BUDGET_USD = 1;
    try {
      const use = (input: number, output: number) => actingFor(u.id, () => recordAiUse({ input, output }, { provider: "claude", model: "claude-opus-5-5" }));
      await use(3, 7); // 152 millionths of a dollar: small calls add up as well
      expect(await aiSpentToday()).toBeCloseTo((3 * 4 + 7 * 20) / 1e6, 9);
      expect(await withinAiBudget()).toBe(true);
      await use(100_000, 25_000);
      const [row] = await db.select().from(schema.aiUsage).where(eq(schema.aiUsage.scope, u.id));
      expect(row).toMatchObject({ calls: 2, inputTokens: 100_003, outputTokens: 25_007 });
      expect((await notices(boss)).some((n) => /80%/.test(n.title))).toBe(true);
      await use(100_000, 0);
      expect(await withinAiBudget()).toBe(false);
      expect((await notices(boss)).some((n) => /paused/i.test(n.title))).toBe(true);
      const seen = (await boss.agent.get("/api/admin/overview").expect(200)).body;
      expect(seen.ai.today).toBeGreaterThan(1);
      expect(seen.ai.byUser[0]).toMatchObject({ email: u.email, calls: 3 });
    } finally {
      c.AI_DAILY_BUDGET_USD = before;
      await db.update(schema.aiUsage).set({ costMicros: 0 });
    }
  });

  it("one click stops every email on Miso, and says why", async () => {
    const boss = await admin();
    const u = await newUser(app);
    const box = await connect(u);
    await approved(u, await person());
    await boss.agent.post("/api/admin/sending").send({ off: true }).expect(400);
    await boss.agent.post("/api/admin/sending").send({ off: true, reason: "Checking a problem" }).expect(200);
    try {
      await dispatchDue(new Date(Date.now() + 6 * MINUTE), NO_GAP);
      expect(box.box.sent).toHaveLength(0);
      expect((await u.agent.get("/api/sending")).body).toMatchObject({ platformOff: true, platformReason: "Checking a problem" });
    } finally {
      await boss.agent.post("/api/admin/sending").send({ off: false }).expect(200);
    }
    await dispatchDue(new Date(Date.now() + 7 * MINUTE), NO_GAP);
    expect(box.box.sent).toHaveLength(1);
  });
});

describe("starting the live server", () => {
  const good = { JWT_SECRET: "k3J9x".repeat(8), ENCRYPTION_KEY: "Zp71q".repeat(8), APP_URL: "https://miso.example.org", API_URL: "https://api.miso.example.org", GOOGLE_PUBSUB_TOPIC: undefined, GOOGLE_PUBSUB_VERIFICATION_TOKEN: undefined };
  it("refuses the secrets everybody can read on GitHub", () => {
    expect(productionProblems(good)).toEqual([]);
    expect(productionProblems({ ...good, JWT_SECRET: "dev-secret-change-me-please-32chars" })).toHaveLength(1);
    expect(productionProblems({ ...good, ENCRYPTION_KEY: "dev-encryption-key-change-me-32bytes!" })).toHaveLength(1);
    expect(productionProblems({ ...good, JWT_SECRET: "short" })).toHaveLength(1);
    expect(productionProblems({ ...good, ENCRYPTION_KEY: good.JWT_SECRET })).toHaveLength(1);
    expect(productionProblems({ ...good, APP_URL: "http://miso.example.org" })).toHaveLength(1);
    expect(productionProblems({ ...good, GOOGLE_PUBSUB_TOPIC: "projects/x/topics/y" })).toHaveLength(1);
  });

  it("stops with the reason when another program has the port", async () => {
    const other = createServer().listen(0);
    await once(other, "listening");
    const { port } = other.address() as AddressInfo;
    const api = spawn(process.execPath, ["--import", "tsx", "src/index.ts"], { env: { ...process.env, NODE_ENV: "development", LOG_LEVEL: "info", PORT: String(port) } });
    onTestFinished(() => {
      api.kill("SIGKILL");
      other.close();
    });
    let said = "";
    for (const out of [api.stdout, api.stderr]) out.on("data", (d) => (said += d));
    expect(await once(api, "exit")).toEqual([1, null]);
    expect(said).toContain("EADDRINUSE");
    expect(said).not.toContain("API listening");
  });
});

describe("taking your data along, or closing the account", () => {
  const full = async () => {
    const u = await newUser(app, { name: "Leaving Soon" });
    const box = await connect(u);
    const to = await person();
    const first = await approved(u, to);
    await dispatchDue(new Date(Date.now() + 6 * MINUTE), NO_GAP);
    await u.agent.post("/api/profile/resume").attach("file", await makePdf(["Leaving Soon", "leaving@example.com", "Skills: TypeScript, React"]), "resume.pdf").expect((r) => expect([200, 201]).toContain(r.status));
    return { u, box, to, first };
  };

  it("the export has everything except the keys", async () => {
    const { u, box, to } = await full();
    await u.agent.post("/api/auth/two-step/setup").send({ password: "supersecret1" }).expect(200);
    const res = await u.agent.get("/api/account/export").expect(200);
    expect(res.headers["content-disposition"]).toContain("miso-export.json");
    const text = JSON.stringify(res.body);
    expect(res.body.messages).toHaveLength(1);
    expect(res.body.mailboxes[0].email).toBe(box.email);
    expect(text).toContain(to.email);
    expect(text).not.toMatch(/passwordHash|totpSecret|backupCodes|accessToken|refreshToken|sessionVersion/);
  });

  it("closing asks twice, then leaves nothing behind except other people's wishes", async () => {
    const { u, box, to, first } = await full();
    const wrong = { email: "someone@else.com", password: "supersecret1" };
    expect((await u.agent.post("/api/account/delete").send(wrong)).status).toBe(400);
    expect((await u.agent.post("/api/account/delete").send({ email: u.email, password: "wrong" })).status).toBe(403);
    await request(app).post(`/api/t/u/${first.trackingId}`).expect(200); // the recipient unsubscribes
    expect(await readResume(u.id)).toBeTruthy();
    const typed = (await u.agent.post("/api/jobs/import").send({ title: "Tea Taster", company: "Leaving Teas", url: "https://leavingteas.dev/1" }).expect(201)).body.jobs[0].id as string;
    expect((await u.agent.get("/api/account/export")).body.jobsYouAdded).toMatchObject([{ id: typed, title: "Tea Taster" }]);
    await u.agent.post("/api/account/delete").send({ email: u.email, password: "supersecret1" }).expect(200);

    expect(await isIn(u.agent)).toBe(false);
    expect((await signIn(u.email, "supersecret1")).res.status).toBe(401);
    expect(mail.requests(/POST \/revoke/).at(-1)?.body).toEqual({ token: `ref:${box.email}` });
    expect(await readResume(u.id)).toBeNull();
    // Every table that knows a user_id
    const tables = await db.execute<{ table_name: string }>(sql`select table_name from information_schema.columns where table_schema = 'public' and column_name = 'user_id'`);
    expect(tables.rows.length).toBeGreaterThan(12);
    for (const { table_name } of tables.rows) {
      const left = await db.execute(sql`select 1 from ${sql.identifier(table_name)} where user_id = ${u.id}`);
      expect(left.rows, table_name).toHaveLength(0);
    }
    expect(await message(first.id)).toBeUndefined();
    expect(await db.select().from(schema.jobs).where(eq(schema.jobs.id, typed))).toEqual([]);
    const stays = await db.select().from(schema.suppressions).where(and(eq(schema.suppressions.email, to.email!), eq(schema.suppressions.scope, "platform")));
    expect(stays).toHaveLength(1);
    // The address is free again
    expect((await newUser(app, { email: u.email })).id).not.toBe(u.id);
  });

  it("an account made with Google closes without a password", async () => {
    const u = await newUser(app);
    await db.update(schema.users).set({ passwordHash: "", googleSub: `g-close-${Date.now()}` }).where(eq(schema.users.id, u.id));
    await u.agent.post("/api/account/delete").send({ email: u.email }).expect(200);
    expect(await userRow(u.id)).toBeUndefined();
  });

  it("nothing leaves after the account is closed", async () => {
    const u = await newUser(app);
    const box = await connect(u);
    await approved(u, await person());
    await u.agent.post("/api/account/delete").send({ email: u.email, password: "supersecret1" }).expect(200);
    await dispatchDue(after(new Date(), HOUR), NO_GAP);
    expect(box.box.sent).toHaveLength(0);
  });
});
