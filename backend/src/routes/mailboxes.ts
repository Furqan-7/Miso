import { PLAN_LIMITS } from "shared";
import { and, desc, eq, gt, ne, sql } from "drizzle-orm";
import { Router, type Request, type Response } from "express";
import { z } from "zod";
import { me } from "../lib/auth";
import { config, isLocal } from "../config";
import { db, schema } from "db";
import { decrypt, encrypt, randomToken } from "../lib/crypto";
import { badRequest, conflict, forbidden, notFound } from "../lib/errors";
import { logger } from "../lib/logger";
import type { Conn } from "../services/applications";
import { checkPlacementTests, runDeliverabilityCheck, startPlacementTest } from "../services/deliverability";
import { mailboxLimit, sentLastDay, waitingIn } from "../services/mailboxes";
import { exchangeGoogleCode, exchangeMicrosoftCode, gmailWatch, googleAuthUrl, microsoftAuthUrl, outlookSubscribe, ProviderError, revokeAccess, type EmailAccount } from "../services/mail/providers";
import { recomputeHealth } from "../services/replies";
import { lockUser, stopSequence } from "../services/sequencer";
import { suppress } from "../services/suppression";
import { trySync } from "../services/sync";
import type { PlanUser } from "../services/usage";

export const mailboxesRouter = Router();

const Email = z.string().trim().toLowerCase().pipe(z.email());

/** What the app may see: no tokens, no provider bookkeeping. */
function safeAccount(a: EmailAccount) {
  const { accessToken: _a, refreshToken: _r, syncCursor: _c, subscriptionId: _s, ...rest } = a;
  return rest;
}

const mailboxesOf = (userId: string, q: Conn = db) => q.select().from(schema.emailAccounts).where(eq(schema.emailAccounts.userId, userId)).orderBy(desc(schema.emailAccounts.createdAt));

function assertRoom(user: PlanUser, count: number) {
  const max = PLAN_LIMITS[user.plan].mailboxes;
  if (count >= max) throw forbidden(`${user.plan === "local" ? "Miso works with" : "Your plan allows"} ${max} ${max === 1 ? "mailbox" : "mailboxes"}. Disconnect one first${user.plan === "trial" ? ", or upgrade" : ""}.`);
}

mailboxesRouter.get("/", async (req, res) => {
  const user = me(req);
  const rows = await mailboxesOf(user.id);
  const items = await Promise.all(
    rows.map(async (a) => ({
      ...safeAccount(a),
      sentToday: await sentLastDay(a),
      todayLimit: await mailboxLimit(user, a), // the same number the sender goes by
      warmupDay: a.warmupEnabled && a.warmupStartedAt ? Math.floor((Date.now() - a.warmupStartedAt.getTime()) / 86400000) + 1 : null,
      waiting: await waitingIn(a.id),
    })),
  );
  res.json({ items, oauth: { google: Boolean(config.GOOGLE_CLIENT_ID), microsoft: Boolean(config.MICROSOFT_CLIENT_ID), dev: config.NODE_ENV !== "production" } });
});

/** Start OAuth: the user's own Gmail/Outlook sends the email, never a shared server. */
mailboxesRouter.post("/oauth/:provider/start", async (req, res) => {
  const user = me(req);
  const provider = z.enum(["google", "microsoft"]).parse(req.params.provider);
  if (provider === "google" && !config.GOOGLE_CLIENT_ID) throw badRequest("Google OAuth isn't configured (set GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET)");
  if (provider === "microsoft" && !config.MICROSOFT_CLIENT_ID) throw badRequest("Microsoft OAuth isn't configured (set MICROSOFT_CLIENT_ID / MICROSOFT_CLIENT_SECRET)");
  // A full plan can still reconnect what it has; a new address is turned away once we know it's new
  const boxes = await mailboxesOf(user.id);
  if (!boxes.some((b) => b.provider === (provider === "google" ? "gmail" : "outlook"))) assertRoom(user, boxes.length);
  const state = randomToken(24);
  await db.insert(schema.oauthStates).values({ state, userId: user.id, provider, purpose: "mailbox" });
  res.json({ url: provider === "google" ? googleAuthUrl(state) : microsoftAuthUrl(state) });
});

/**
 * Last step of connecting a mailbox. The browser that said yes at Google or Microsoft got a one-time
 * ticket; it only works for the signed-in user who started the connection.
 */
mailboxesRouter.post("/oauth/finish", async (req, res) => {
  const user = me(req);
  const { ticket } = z.object({ ticket: z.string().min(10).max(200) }).parse(req.body);
  const [st] = await db
    .delete(schema.oauthStates)
    .where(and(eq(schema.oauthStates.state, ticket), eq(schema.oauthStates.purpose, "mailbox"), gt(schema.oauthStates.createdAt, new Date(Date.now() - 15 * 60_000))))
    .returning();
  if (!st?.code) throw badRequest("That took too long, or it was already used. Connect the mailbox again.");
  if (st.userId !== user.id) throw forbidden("This connection was started from another Miso account. Start again from this one.");
  const provider = st.provider === "google" ? ("gmail" as const) : ("outlook" as const);
  let r: Awaited<ReturnType<typeof exchangeGoogleCode>> | Awaited<ReturnType<typeof exchangeMicrosoftCode>>;
  try {
    r = provider === "gmail" ? await exchangeGoogleCode(decrypt(st.code)) : await exchangeMicrosoftCode(decrypt(st.code));
  } catch (e) {
    logger.warn("mailbox connection failed", { provider, error: String(e) });
    throw badRequest(e instanceof ProviderError && e.kind === "auth" ? e.message : `${provider === "gmail" ? "Google" : "Microsoft"} didn't confirm the connection. Try again.`);
  }
  const account = await db.transaction(async (tx) => {
    await lockUser(tx, user.id);
    const boxes = await mailboxesOf(user.id, tx);
    const old = boxes.find((b) => b.email.toLowerCase() === r.email && b.provider === provider);
    const values = {
      accessToken: encrypt(r.tokens.access_token),
      refreshToken: r.tokens.refresh_token ? encrypt(r.tokens.refresh_token) : (old?.refreshToken ?? null),
      tokenExpiresAt: new Date(Date.now() + r.tokens.expires_in * 1000),
      scopes: r.tokens.scope ?? null,
      lastError: null,
      syncError: null,
      cooldownUntil: null,
      cooldownCount: 0,
    };
    if (old) return (await tx.update(schema.emailAccounts).set({ ...values, ...(old.status === "error" ? { status: "active" as const, pauseReason: null, resumedAt: new Date() } : {}) }).where(eq(schema.emailAccounts.id, old.id)).returning())[0];
    assertRoom(user, boxes.length);
    return (await tx.insert(schema.emailAccounts).values({ ...values, userId: user.id, provider, email: r.email, syncCursor: r.historyId }).returning())[0];
  });
  // They just proved it's their address
  if (account.email === user.email.toLowerCase()) await db.update(schema.users).set({ emailVerifiedAt: sql`coalesce(${schema.users.emailVerifiedAt}, now())` }).where(eq(schema.users.id, user.id));
  // Push notices make replies show up at once; without them the regular look still finds everything. They can't reach a laptop
  if (!isLocal()) await (account.provider === "gmail" ? gmailWatch(account) : outlookSubscribe(account)).catch((e) => logger.warn("reply tracking subscription failed", { error: String(e) }));
  await runDeliverabilityCheck(account).catch(() => undefined);
  void trySync(account).catch(() => undefined);
  const [fresh] = await db.select().from(schema.emailAccounts).where(eq(schema.emailAccounts.id, account.id));
  res.json({ account: safeAccount(fresh ?? account) });
});

/** Local development mailbox: captures emails instead of delivering them. */
mailboxesRouter.post("/dev", async (req, res) => {
  const user = me(req);
  if (config.NODE_ENV === "production") throw forbidden("Dev mailboxes are disabled in production");
  const { email } = z.object({ email: Email.optional() }).parse(req.body ?? {});
  const account = await db.transaction(async (tx) => {
    await lockUser(tx, user.id);
    assertRoom(user, (await mailboxesOf(user.id, tx)).length);
    return (await tx.insert(schema.emailAccounts).values({ userId: user.id, provider: "dev", email: email ?? user.email.toLowerCase(), warmupEnabled: false, dailyLimit: 50 }).returning())[0];
  });
  res.status(201).json({ account: safeAccount(account) });
});

/** Suppression list management (bounces are added automatically). */
mailboxesRouter.post("/suppressions", async (req, res) => {
  const user = me(req);
  const { email } = z.object({ email: Email }).parse(req.body);
  await suppress({ userId: user.id, email, reason: "manual" });
  const cancelled = await stopSequence({ userId: user.id, toEmail: email }, "You put this address on your do-not-contact list");
  res.status(201).json({ ok: true, cancelled });
});

/** Undo the user's own entry. Somebody who asked not to be emailed can't be taken off. */
mailboxesRouter.delete("/suppressions/:id", async (req, res) => {
  const user = me(req);
  const [row] = await db.select().from(schema.suppressions).where(and(eq(schema.suppressions.id, req.params.id), eq(schema.suppressions.userId, user.id)));
  if (!row) throw notFound("Address not found");
  if (row.scope === "platform" || row.reason === "unsubscribe" || row.reason === "complaint") throw conflict(`${row.email} asked not to be emailed, so this can't be undone.`);
  await db.delete(schema.suppressions).where(eq(schema.suppressions.id, row.id));
  res.json({ ok: true });
});

async function ownAccount(userId: string, id: string) {
  const [a] = await db.select().from(schema.emailAccounts).where(and(eq(schema.emailAccounts.id, id), eq(schema.emailAccounts.userId, userId)));
  if (!a) throw notFound("Mailbox not found");
  return a;
}

mailboxesRouter.patch("/:id", async (req, res) => {
  const body = z.object({ dailyLimit: z.number().int().min(1).max(500).optional(), warmupEnabled: z.boolean().optional(), status: z.enum(["active", "paused"]).optional() }).parse(req.body);
  const a = await ownAccount(me(req).id, req.params.id);
  if (body.status && a.status === "error") throw conflict(`${a.email} is disconnected. Connect it again to send from it.`);
  const change = body.status && body.status !== a.status ? (body.status === "active" ? { resumedAt: new Date(), pauseReason: null } : { pauseReason: "You paused it" }) : {};
  const [u] = await db
    .update(schema.emailAccounts)
    .set({ ...body, ...change, ...(body.warmupEnabled && !a.warmupEnabled ? { warmupStartedAt: new Date() } : {}) })
    .where(and(eq(schema.emailAccounts.id, a.id), eq(schema.emailAccounts.status, a.status)))
    .returning();
  if (!u) throw conflict("This mailbox just changed. Reload and try again.");
  res.json({ account: safeAccount(u) });
});

/** Disconnect: take back Miso's access at the provider, then forget the mailbox. */
mailboxesRouter.delete("/:id", async (req, res) => {
  const a = await ownAccount(me(req).id, req.params.id);
  const waiting = await waitingIn(a.id);
  // Two Miso accounts can share one mailbox; taking back access would cut off the other one too
  const [other] = await db.select({ id: schema.emailAccounts.id }).from(schema.emailAccounts).where(and(eq(schema.emailAccounts.email, a.email), eq(schema.emailAccounts.provider, a.provider), ne(schema.emailAccounts.id, a.id)));
  if (!other) await revokeAccess(a);
  await db.delete(schema.emailAccounts).where(eq(schema.emailAccounts.id, a.id));
  res.json({ ok: true, waiting });
});

mailboxesRouter.post("/:id/check", async (req, res) => {
  const a = await ownAccount(me(req).id, req.params.id);
  res.json(await runDeliverabilityCheck(a));
});

mailboxesRouter.get("/:id/health", async (req, res) => {
  const a = await ownAccount(me(req).id, req.params.id);
  const [last] = await db.select().from(schema.deliverabilityChecks).where(eq(schema.deliverabilityChecks.emailAccountId, a.id)).orderBy(desc(schema.deliverabilityChecks.createdAt)).limit(1);
  const tests = await db.select().from(schema.placementTests).where(eq(schema.placementTests.emailAccountId, a.id)).orderBy(desc(schema.placementTests.createdAt)).limit(20);
  const suppressions = await db.select().from(schema.suppressions).where(eq(schema.suppressions.userId, a.userId)).orderBy(desc(schema.suppressions.createdAt)).limit(100);
  res.json({ health: await recomputeHealth(a.id), lastCheck: last ?? null, placementTests: tests, suppressions });
});

mailboxesRouter.post("/:id/placement-test", async (req, res) => {
  const user = me(req);
  const a = await ownAccount(user.id, req.params.id);
  const { seedAccountId } = z.object({ seedAccountId: z.uuid({ error: "Pick one of your other connected mailboxes" }) }).parse(req.body ?? {});
  res.status(201).json({ test: await startPlacementTest(a, await ownAccount(user.id, seedAccountId)) });
});

mailboxesRouter.post("/:id/placement-check", async (req, res) => {
  const user = me(req);
  const a = await ownAccount(user.id, req.params.id);
  res.json(await checkPlacementTests(a, await mailboxesOf(user.id)));
});

// ---------------------------------------------------------------- OAuth callback (no session here: a plain browser redirect)
/**
 * Google or Microsoft sends the browser back here. Nothing is linked yet: the code is put away, and only
 * this browser gets the ticket that can use it. Whoever started the connection can't pick it up elsewhere.
 */
export async function oauthCallback(req: Request, res: Response) {
  const q = (k: string) => (typeof req.query[k] === "string" ? (req.query[k] as string) : undefined);
  const provider = req.params.provider;
  const [code, state, error] = [q("code"), q("state"), q("error")];
  const [st] = state ? await db.select().from(schema.oauthStates).where(eq(schema.oauthStates.state, state)) : [];
  const login = st?.purpose === "login";
  const back = (query: string) => res.redirect(`${config.APP_URL}${login ? "/auth/signin" : "/settings"}?${query}`);
  const failed = (why: string) => back(`${login ? "google" : "mailbox"}_error=${why}`);
  if (error || !code) return failed(error === "access_denied" ? "denied" : "failed");
  if (!st || st.code || st.provider !== provider || Date.now() - st.createdAt.getTime() > 15 * 60_000) return failed("expired");
  const ticket = randomToken(24);
  const [kept] = await db.update(schema.oauthStates).set({ state: ticket, code: encrypt(code) }).where(and(eq(schema.oauthStates.state, st.state), sql`${schema.oauthStates.code} is null`)).returning({ state: schema.oauthStates.state });
  if (!kept) return failed("expired");
  back(`${login ? "google" : "connect"}=${ticket}`);
}
