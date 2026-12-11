import { eq } from "drizzle-orm";
import Stripe from "stripe";
import request from "supertest";
import { afterAll, describe, expect, it } from "vitest";
import { createApp } from "../src/app";
import { config } from "../src/config";
import { db, pool, schema } from "db";
import { systemOutbox } from "../src/lib/mailer";
import { signInWithGoogle } from "../src/services/account";
import { uniqueSlug } from "../src/routes/auth";

const app = createApp();
afterAll(async () => {
  await pool.end();
});

const lastEmailTo = (to: string) => [...systemOutbox].reverse().find((m) => m.to === to);
const tokenIn = (text: string, path: string) => text.match(new RegExp(`${path}\\?token=([\\w-]+)`))?.[1];

async function signup(email: string, password = "supersecret1") {
  const agent = request.agent(app);
  const res = await agent.post("/api/auth/signup").send({ name: "Test User", email, password });
  expect(res.status).toBe(201);
  return { agent, user: res.body.user };
}

describe("email verification", () => {
  it("emails a link at signup that verifies the address once", async () => {
    const { agent, user } = await signup("verify@example.com");
    expect(user.emailVerifiedAt).toBeNull();
    expect(user.hasPassword).toBe(true);
    const mail = lastEmailTo("verify@example.com");
    expect(mail?.subject).toMatch(/confirm/i);
    const token = tokenIn(mail!.text, "/auth/verify-email")!;
    expect(token).toBeTruthy();
    expect((await request(app).post("/api/auth/verify-email").send({ token })).status).toBe(200);
    expect((await agent.get("/api/auth/me")).body.user.emailVerifiedAt).toBeTruthy();
    // single use
    expect((await request(app).post("/api/auth/verify-email").send({ token })).status).toBe(400);
    expect((await agent.post("/api/auth/resend-verification")).body.alreadyVerified).toBe(true);
  });

  it("a resent link replaces the old one", async () => {
    const { agent } = await signup("resend@example.com");
    const first = tokenIn(lastEmailTo("resend@example.com")!.text, "/auth/verify-email")!;
    await agent.post("/api/auth/resend-verification").expect(200);
    const second = tokenIn(lastEmailTo("resend@example.com")!.text, "/auth/verify-email")!;
    expect(second).not.toBe(first);
    expect((await request(app).post("/api/auth/verify-email").send({ token: first })).status).toBe(400);
    expect((await request(app).post("/api/auth/verify-email").send({ token: second })).status).toBe(200);
  });
});

describe("password reset", () => {
  it("answers the same for unknown addresses and sends nothing", async () => {
    const before = systemOutbox.length;
    const res = await request(app).post("/api/auth/forgot-password").send({ email: "nobody-here@example.com" });
    expect(res.status).toBe(200);
    expect(systemOutbox.length).toBe(before);
  });

  it("resets the password, ends old sessions and signs in", async () => {
    const { agent } = await signup("reset@example.com", "oldpassword1");
    expect((await agent.get("/api/auth/me")).status).toBe(200);
    await request(app).post("/api/auth/forgot-password").send({ email: "RESET@example.com" }).expect(200);
    const token = tokenIn(lastEmailTo("reset@example.com")!.text, "/auth/reset-password")!;
    expect((await request(app).post("/api/auth/reset-password").send({ token, password: "short" })).status).toBe(400);
    const fresh = request.agent(app);
    const res = await fresh.post("/api/auth/reset-password").send({ token, password: "newpassword1" });
    expect(res.status).toBe(200);
    expect(res.body.user.emailVerifiedAt).toBeTruthy(); // they proved they read that inbox
    expect((await fresh.get("/api/auth/me")).status).toBe(200);
    expect((await agent.get("/api/auth/me")).status).toBe(401); // old session ended
    expect((await request(app).post("/api/auth/login").send({ email: "reset@example.com", password: "oldpassword1" })).status).toBe(401);
    expect((await request(app).post("/api/auth/login").send({ email: "reset@example.com", password: "newpassword1" })).status).toBe(200);
    // token is single use
    expect((await request(app).post("/api/auth/reset-password").send({ token, password: "another-pass1" })).status).toBe(400);
  });

  it("rejects expired tokens", async () => {
    await signup("expired@example.com");
    await request(app).post("/api/auth/forgot-password").send({ email: "expired@example.com" });
    const token = tokenIn(lastEmailTo("expired@example.com")!.text, "/auth/reset-password")!;
    const [u] = await db.select().from(schema.users).where(eq(schema.users.email, "expired@example.com"));
    await db.update(schema.authTokens).set({ expiresAt: new Date(Date.now() - 1000) }).where(eq(schema.authTokens.userId, u.id));
    expect((await request(app).post("/api/auth/reset-password").send({ token, password: "newpassword1" })).status).toBe(400);
  });
});

describe("password change and sign out everywhere", () => {
  it("needs the current password and keeps this session", async () => {
    const { agent } = await signup("change@example.com", "firstpass1");
    const other = request.agent(app);
    await other.post("/api/auth/login").send({ email: "change@example.com", password: "firstpass1" }).expect(200);
    expect((await agent.post("/api/auth/change-password").send({ currentPassword: "wrong", newPassword: "secondpass1" })).status).toBe(400);
    expect((await agent.post("/api/auth/change-password").send({ currentPassword: "firstpass1", newPassword: "secondpass1" })).status).toBe(200);
    expect((await agent.get("/api/auth/me")).status).toBe(200);
    expect((await other.get("/api/auth/me")).status).toBe(401);
  });

  it("logout-all ends every session", async () => {
    const { agent } = await signup("everywhere@example.com");
    const other = request.agent(app);
    await other.post("/api/auth/login").send({ email: "everywhere@example.com", password: "supersecret1" }).expect(200);
    await agent.post("/api/auth/logout-all").expect(200);
    expect((await other.get("/api/auth/me")).status).toBe(401);
    expect((await agent.get("/api/auth/me")).status).toBe(401);
  });
});

describe("Sign in with Google", () => {
  it("creates a password-less, verified account", async () => {
    const { user, created } = await signInWithGoogle({ sub: "g-new", email: "New.Google@example.com", emailVerified: true, name: "Nia Google" }, uniqueSlug);
    expect(created).toBe(true);
    expect(user.email).toBe("new.google@example.com");
    expect(user.passwordHash).toBeNull();
    expect(user.emailVerifiedAt).toBeTruthy();
    const [profile] = await db.select().from(schema.profiles).where(eq(schema.profiles.userId, user.id));
    expect(profile).toBeTruthy();
    const again = await signInWithGoogle({ sub: "g-new", email: "new.google@example.com", emailVerified: true }, uniqueSlug);
    expect(again).toMatchObject({ created: false, user: { id: user.id } });
    // password login explains what to do
    const res = await request(app).post("/api/auth/login").send({ email: "new.google@example.com", password: "whatever1" });
    expect(res.status).toBe(401);
    expect(res.body.error).toMatch(/Google/);
  });

  it("links to a verified account and keeps its password", async () => {
    const { agent } = await signup("linkme@example.com");
    const token = tokenIn(lastEmailTo("linkme@example.com")!.text, "/auth/verify-email")!;
    await request(app).post("/api/auth/verify-email").send({ token }).expect(200);
    const { user, created } = await signInWithGoogle({ sub: "g-link", email: "linkme@example.com", emailVerified: true }, uniqueSlug);
    expect(created).toBe(false);
    expect(user.passwordHash).toBeTruthy();
    expect((await agent.get("/api/auth/me")).body.user.googleLinked).toBe(true);
  });

  it("clears the password of an unverified account with the same email (pre-account takeover)", async () => {
    const { agent } = await signup("squatted@example.com", "attackerpass1");
    const { user } = await signInWithGoogle({ sub: "g-owner", email: "squatted@example.com", emailVerified: true }, uniqueSlug);
    expect(user.passwordHash).toBeNull();
    expect((await agent.get("/api/auth/me")).status).toBe(401);
    expect((await request(app).post("/api/auth/login").send({ email: "squatted@example.com", password: "attackerpass1" })).status).toBe(401);
  });

  it("refuses Google accounts whose email isn't verified", async () => {
    await expect(signInWithGoogle({ sub: "g-unv", email: "unv@example.com", emailVerified: false }, uniqueSlug)).rejects.toThrow();
  });

  it("start redirects back with an error when Google isn't configured, and the callback checks state", async () => {
    const start = await request(app).get("/api/auth/google/start");
    expect(start.status).toBe(302);
    expect(start.headers.location).toMatch(/error=google_unavailable/);
    const cb = await request(app).get("/api/auth/google/callback?code=x&state=forged");
    expect(cb.headers.location).toMatch(/error=google_state/);
  });
});

describe("data export and account deletion", () => {
  it("exports the user's data without secrets", async () => {
    const { agent } = await signup("export@example.com");
    await agent.post("/api/mailboxes/dev").send({}).expect(201);
    const res = await agent.get("/api/account/export");
    expect(res.status).toBe(200);
    expect(res.headers["content-disposition"]).toMatch(/attachment; filename="jobpilot-export-/);
    const data = JSON.parse(res.text);
    expect(data.account.email).toBe("export@example.com");
    expect(data.profile).toBeTruthy();
    expect(data.mailboxes).toHaveLength(1);
    expect(res.text).not.toMatch(/passwordHash|accessToken|refreshToken|telegramLinkCode/);
  });

  it("deletes the account after the password is confirmed", async () => {
    const { agent, user } = await signup("delete@example.com");
    expect((await agent.delete("/api/account").send({ password: "wrong" })).status).toBe(400);
    expect((await agent.delete("/api/account").send({ password: "supersecret1" })).status).toBe(200);
    expect(await db.select().from(schema.users).where(eq(schema.users.id, user.id))).toHaveLength(0);
    expect(await db.select().from(schema.profiles).where(eq(schema.profiles.userId, user.id))).toHaveLength(0);
    expect((await agent.get("/api/auth/me")).status).toBe(401);
  });

  it("Google-only accounts confirm by typing DELETE", async () => {
    const { user } = await signInWithGoogle({ sub: "g-del", email: "gdel@example.com", emailVerified: true }, uniqueSlug);
    const { signSession } = await import("../src/lib/auth");
    const bearer = `Bearer ${await signSession(user)}`;
    expect((await request(app).delete("/api/account").set("authorization", bearer).send({})).status).toBe(400);
    expect((await request(app).delete("/api/account").set("authorization", bearer).send({ confirm: "DELETE" })).status).toBe(200);
  });
});

describe("Stripe billing", () => {
  const secret = "whsec_test_secret";
  const signed = (payload: object) => {
    const body = JSON.stringify(payload);
    return { body, header: new Stripe("sk_test_x").webhooks.generateTestHeaderString({ payload: body, secret }) };
  };
  const subEvent = (id: string, type: string, sub: Record<string, unknown>) => ({ id, object: "event", type, data: { object: { object: "subscription", items: { data: [{ current_period_end: 1893456000 }] }, ...sub } } });

  it("reports that Stripe is off and keeps the dev plan switch", async () => {
    const { agent } = await signup("billing-dev@example.com");
    const b = await agent.get("/api/billing");
    expect(b.body.stripe).toBe(false);
    expect((await agent.post("/api/billing/checkout")).status).toBe(400);
    expect((await agent.post("/api/billing/plan").send({ plan: "pro" })).status).toBe(200);
  });

  it("verifies signatures and moves plans from subscription events, once per event", async () => {
    config.STRIPE_WEBHOOK_SECRET = secret;
    try {
      const { agent, user } = await signup("billing@example.com");
      const bad = await request(app).post("/api/webhooks/stripe").set("stripe-signature", "t=1,v1=nope").set("content-type", "application/json").send("{}");
      expect(bad.status).toBe(400);

      const created = signed(subEvent("evt_1", "customer.subscription.created", { id: "sub_1", customer: "cus_1", status: "active", metadata: { userId: user.id } }));
      const r1 = await request(app).post("/api/webhooks/stripe").set("stripe-signature", created.header).set("content-type", "application/json").send(created.body);
      expect(r1.status).toBe(200);
      const me1 = (await agent.get("/api/auth/me")).body.user;
      expect(me1.plan).toBe("pro");
      expect(me1.subscriptionStatus).toBe("active");
      expect(me1.currentPeriodEnd).toBeTruthy();
      expect(me1.stripeCustomerId).toBeUndefined(); // not exposed

      const dup = await request(app).post("/api/webhooks/stripe").set("stripe-signature", created.header).set("content-type", "application/json").send(created.body);
      expect(dup.body.duplicate).toBe(true);

      // an unrelated, older subscription ending doesn't downgrade
      const old = signed(subEvent("evt_2", "customer.subscription.deleted", { id: "sub_old", customer: "cus_1", status: "canceled", metadata: {} }));
      await request(app).post("/api/webhooks/stripe").set("stripe-signature", old.header).set("content-type", "application/json").send(old.body).expect(200);
      expect((await agent.get("/api/auth/me")).body.user.plan).toBe("pro");

      const deleted = signed(subEvent("evt_3", "customer.subscription.deleted", { id: "sub_1", customer: "cus_1", status: "canceled", metadata: { userId: user.id } }));
      await request(app).post("/api/webhooks/stripe").set("stripe-signature", deleted.header).set("content-type", "application/json").send(deleted.body).expect(200);
      expect((await agent.get("/api/auth/me")).body.user.plan).toBe("free");
      const notes = (await agent.get("/api/notifications")).body.items.map((n: { title: string }) => n.title);
      expect(notes).toEqual(expect.arrayContaining(["You're on Pro", "Your Pro plan has ended"]));
    } finally {
      config.STRIPE_WEBHOOK_SECRET = undefined;
    }
  });
});
