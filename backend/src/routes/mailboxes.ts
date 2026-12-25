import { MAIL_PROVIDER, mailAccess, PLAN_LIMITS, type MailAccess } from "shared";
import { and, desc, eq, gt, ne, sql } from "drizzle-orm";
import { Router, type Request, type Response } from "express";
import { z } from "zod";
import { me } from "../lib/auth";
import { config, isLocal } from "../config";
import { db, schema } from "db";
import { decrypt, encrypt, randomToken } from "../lib/crypto";
import { laptopOnly } from "../lib/edition";
import { badRequest, conflict, forbidden, notFound } from "../lib/errors";
import { logger } from "../lib/logger";
import type { Conn } from "../services/applications";
import { checkPlacementTests, runDeliverabilityCheck, startPlacementTest } from "../services/deliverability";
import { mailHosts } from "../services/emailVerify";
import { closeMailbox, tryMailbox } from "../services/mail/imap";
import { mailboxLimit, sentLastDay, waitingIn } from "../services/mailboxes";
import { exchangeGoogleCode, exchangeMicrosoftCode, gmailWatch, googleAuthUrl, microsoftAuthUrl, outlookSubscribe, ProviderError, revokeAccess, type EmailAccount } from "../services/mail/providers";
import { forgetSignInKey, MAKER, returnAddress, saveSignInKey, signInKey, signInOptions, SIGN_INS } from "../services/mail/signInKeys";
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
  const { google, microsoft } = await signInOptions();
  res.json({
    items,
    oauth: { google: google.works, microsoft: microsoft.works, dev: config.NODE_ENV !== "production" },
    // On their own computer people can also use an app password, or a sign-in key they made themselves
    ...(isLocal() ? { ownKeys: { google: { id: google.own, returnTo: returnAddress("google") }, microsoft: { id: microsoft.own, returnTo: returnAddress("microsoft") } } } : {}),
  });
});

const SignInName = z.enum(SIGN_INS);

/** Start OAuth: the user's own Gmail/Outlook sends the email, never a shared server. */
mailboxesRouter.post("/oauth/:provider/start", async (req, res) => {
  const user = me(req);
  const provider = SignInName.parse(req.params.provider);
  const key = await signInKey(provider);
  if (!key) throw badRequest(`Miso has no sign-in key for ${MAKER[provider]} yet${isLocal() ? ". Add yours first." : ` (set ${provider.toUpperCase()}_CLIENT_ID and ${provider.toUpperCase()}_CLIENT_SECRET)`}`);
  // A full plan can still reconnect what it has; a new address is turned away once we know it's new
  const boxes = await mailboxesOf(user.id);
  if (!boxes.some((b) => b.provider === (provider === "google" ? "gmail" : "outlook"))) assertRoom(user, boxes.length);
  const state = randomToken(24);
  const verifier = key.secret ? null : randomToken(48);
  await db.insert(schema.oauthStates).values({ state, userId: user.id, provider, purpose: "mailbox", codeVerifier: verifier && encrypt(verifier) });
  res.json({ url: provider === "google" ? googleAuthUrl(key, state) : microsoftAuthUrl(key, state, verifier) });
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
    r = provider === "gmail" ? await exchangeGoogleCode(decrypt(st.code)) : await exchangeMicrosoftCode(decrypt(st.code), st.codeVerifier && decrypt(st.codeVerifier));
  } catch (e) {
    logger.warn("mailbox connection failed", { provider, error: String(e) });
    throw badRequest(e instanceof ProviderError && e.kind === "auth" ? e.message : `${provider === "gmail" ? "Google" : "Microsoft"} didn't confirm the connection. Try again.`);
  }
  const account = await keepMailbox(user, provider, r.email, r.historyId, (old) => ({
    accessToken: encrypt(r.tokens.access_token),
    refreshToken: r.tokens.refresh_token ? encrypt(r.tokens.refresh_token) : (old?.refreshToken ?? null),
    tokenExpiresAt: new Date(Date.now() + r.tokens.expires_in * 1000),
    scopes: r.tokens.scope ?? null,
  }));
  // Push notices make replies show up at once; without them the regular look still finds everything. They can't reach a laptop
  if (!isLocal()) await (account.provider === "gmail" ? gmailWatch(account) : outlookSubscribe(account)).catch((e) => logger.warn("reply tracking subscription failed", { error: String(e) }));
  res.json({ account: await firstLook(account) });
});

type Entry = Partial<Pick<EmailAccount, "accessToken" | "refreshToken" | "tokenExpiresAt" | "scopes" | "server">>;

/** A mailbox we can get into: a new one if the plan has room, or one that was here before. */
async function keepMailbox(user: PlanUser & { id: string; email: string }, provider: EmailAccount["provider"], email: string, cursor: string | null, entry: (old?: EmailAccount) => Entry): Promise<EmailAccount> {
  const account = await db.transaction(async (tx) => {
    await lockUser(tx, user.id);
    const boxes = (await mailboxesOf(user.id, tx)).filter((b) => b.provider !== "dev" || provider === "dev");
    const same = boxes.filter((b) => b.email.toLowerCase() === email);
    const old = same.find((b) => b.provider === provider);
    // Two ways into one mailbox would count its emails twice, and send them from both
    if (!old && same.length) throw conflict(`${email} is already connected ${same[0].provider === "imap" ? "with a password" : "through a sign-in"}. Disconnect it first, then connect it this way.`);
    const values = { ...entry(old), lastError: null, syncError: null, cooldownUntil: null, cooldownCount: 0 };
    if (old) return (await tx.update(schema.emailAccounts).set({ ...values, ...(old.status === "error" ? { status: "active" as const, pauseReason: null, resumedAt: new Date() } : {}) }).where(eq(schema.emailAccounts.id, old.id)).returning())[0];
    assertRoom(user, (await mailboxesOf(user.id, tx)).length);
    return (await tx.insert(schema.emailAccounts).values({ ...values, userId: user.id, provider, email, syncCursor: cursor }).returning())[0];
  });
  // They just proved it's their address
  if (account.email === user.email.toLowerCase()) await db.update(schema.users).set({ emailVerifiedAt: sql`coalesce(${schema.users.emailVerifiedAt}, now())` }).where(eq(schema.users.id, user.id));
  return account;
}

async function firstLook(account: EmailAccount) {
  await runDeliverabilityCheck(account).catch(() => undefined);
  void trySync(account).catch(() => undefined);
  const [fresh] = await db.select().from(schema.emailAccounts).where(eq(schema.emailAccounts.id, account.id));
  return safeAccount(fresh ?? account);
}

// ---------------------------------------------------------------- With a password (only on somebody's own computer)
/** Who runs this mailbox? An address at a company says nothing about that, but where its mail goes does. */
async function whoRuns(email: string): Promise<MailAccess> {
  const access = mailAccess(email);
  return access.kind === "unknown" ? mailAccess(email, (await mailHosts(email.split("@")[1])).hosts) : access;
}

mailboxesRouter.post("/find", laptopOnly, async (req, res) => {
  const { email } = z.object({ email: Email }).parse(req.body);
  res.json(await whoRuns(email));
});

const Place = z.object({ host: z.string().trim().toLowerCase().max(253).regex(/^[a-z0-9.-]+$/, "Only the name of the server, like imap.example.com"), port: z.coerce.number().int().min(1).max(65_535) });

/** Connect with an app password. Miso logs in to both servers before it keeps anything. */
mailboxesRouter.post("/password", laptopOnly, async (req, res) => {
  const user = me(req);
  const body = z.object({ email: Email, password: z.string().min(1, "Paste the app password").max(500), server: z.object({ user: z.string().trim().max(300).optional(), imap: Place, smtp: Place }).optional() }).parse(req.body);
  const { email } = body;
  const access = body.server ? null : await whoRuns(email);
  if (access?.kind === "microsoft") throw badRequest("Microsoft doesn't let other programs in with a password, not even an app password. Connect this mailbox with “Connect Outlook”.");
  if (access?.kind === "closed") throw badRequest(`${access.label} doesn't let other programs in, so Miso can't use this mailbox.`);
  if (access?.kind === "unknown") throw badRequest("Miso doesn't know this mail provider. Type in its two mail servers.");
  const places = body.server ?? access!;
  // Shown in groups of four, which aren't part of it
  const password = access && MAIL_PROVIDER[access.provider].spaces ? body.password.replace(/\s+/g, "") : body.password.trim();
  let server: NonNullable<EmailAccount["server"]>;
  try {
    server = await tryMailbox(email, password, { user: body.server?.user || email, imap: places.imap, smtp: places.smtp });
  } catch (e) {
    logger.warn("mailbox connection failed", { host: places.imap.host, error: String(e) });
    throw badRequest(e instanceof ProviderError ? e.message : "The mailbox couldn't be connected. Try again.");
  }
  const account = await keepMailbox(user, "imap", email, null, () => ({ accessToken: encrypt(password), server }));
  closeMailbox(account.id); // whatever is still open was opened with the old password
  res.json({ account: await firstLook(account) });
});

/** A sign-in key that the user made at Google or Microsoft. The only way to an Outlook mailbox without one of ours. */
mailboxesRouter.put("/sign-in/:who", laptopOnly, async (req, res) => {
  const who = SignInName.parse(req.params.who);
  const Id = who === "google" ? z.string().trim().regex(/^[\w-]+\.apps\.googleusercontent\.com$/, "The client ID ends with .apps.googleusercontent.com") : z.string().trim().toLowerCase().pipe(z.uuid({ error: "The application (client) ID looks like 1a2b3c4d-… with 32 letters and numbers" }));
  const { id, secret } = z.object({ id: Id, secret: z.string().trim().max(500).optional() }).parse(req.body);
  if (who === "google" && !secret) throw badRequest("Google gives you a client secret too. Paste it here.");
  await saveSignInKey(who, { id, secret: secret || null });
  res.json({ ok: true });
});
mailboxesRouter.delete("/sign-in/:who", laptopOnly, async (req, res) => {
  await forgetSignInKey(SignInName.parse(req.params.who));
  res.json({ ok: true });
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
