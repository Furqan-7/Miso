import { eq } from "drizzle-orm";
import { Router, type Response } from "express";
import { z } from "zod";
import { config, isLocal } from "../config";
import { db, schema } from "db";
import { clearSessionCookie, clearShortCookie, hashPassword, me, requireAuth, setSessionCookie, setShortCookie, signSession, verifyPassword, type SessionUser } from "../lib/auth";
import { laptopOnly, onlineOnly } from "../lib/edition";
import { HttpError } from "../lib/errors";
import { logger } from "../lib/logger";
import { limit, rateLimit } from "../lib/rateLimit";
import {
  afterFirstStep,
  authorizeExtension,
  changePassword,
  confirmPassword,
  createAccount,
  disableTwoStep,
  enableTwoStep,
  extensionSession,
  finishGoogle,
  finishTwoStep,
  publicUser,
  requestReset,
  resetPassword,
  sendVerification,
  signOutEverywhere,
  startGoogle,
  startTwoStep,
  verifyAddress,
  type SignedIn,
} from "../services/accounts";
import { openWith } from "../services/owner";

export const authRouter = Router();

const QUARTER = 15 * 60_000;
const HOUR = 4 * QUARTER;
const cap = (n: number) => (config.NODE_ENV === "test" ? 1000 : n);

/**
 * Against guessing one account's password, and against trying one password on many accounts. An address can
 * be made up or shared by a whole campus, so the account itself has a limit too.
 */
const emailOf = (req: { body?: { email?: unknown } }) => String(req.body?.email ?? "").trim().toLowerCase();
const perAddress = rateLimit({ name: "auth-ip", windowMs: QUARTER, max: cap(300), key: (req) => String(req.ip) });
const perAccount = [
  rateLimit({ name: "login", windowMs: QUARTER, max: cap(20), key: (req) => `${req.ip}|${emailOf(req)}` }),
  rateLimit({ name: "login-any", windowMs: QUARTER, max: cap(60), key: emailOf }),
];

// On a laptop there is one person and nothing to sign in to
authRouter.use(["/providers", "/signup", "/login", "/logout", "/logout-everywhere", "/forgot", "/reset", "/verify", "/password", "/two-step", "/google"], onlineOnly);
authRouter.use(["/signup", "/login"], perAccount);

const Email = z.string().trim().toLowerCase().max(200).pipe(z.email());
const Password = z.string().min(8, "Use at least 8 characters").max(200);
const Token = z.string().min(10).max(200);
const GOOGLE_COOKIE = "jp_google";

async function enter(res: Response, user: SessionUser) {
  setSessionCookie(res, await signSession(user.id, user.sessionVersion));
}
async function answer(res: Response, r: SignedIn) {
  if ("twoStep" in r) return res.json({ twoStep: r.twoStep });
  await enter(res, r.user);
  res.json({ user: publicUser(r.user) });
}

/** Which ways to sign in this server has. */
authRouter.get("/providers", (_req, res) => res.json({ google: Boolean(config.GOOGLE_CLIENT_ID && config.GOOGLE_CLIENT_SECRET) }));

authRouter.post("/signup", perAddress, async (req, res) => {
  const body = z.object({ name: z.string().trim().min(1).max(100), email: Email, password: Password, inviteCode: z.string().trim().max(100).optional(), timezone: z.string().max(64).optional() }).parse(req.body);
  const user = await createAccount({ email: body.email, name: body.name, passwordHash: await hashPassword(body.password), inviteCode: body.inviteCode || undefined, timezone: body.timezone });
  void sendVerification(user).catch((e) => logger.warn("could not send the confirmation email", { error: String(e) }));
  await enter(res, user);
  res.status(201).json({ user: publicUser(user) });
});

authRouter.post("/login", perAddress, async (req, res) => {
  const body = z.object({ email: Email, password: z.string().max(200) }).parse(req.body);
  const [user] = await db.select().from(schema.users).where(eq(schema.users.email, body.email));
  if (!(await verifyPassword(body.password, user?.passwordHash)) || !user) throw new HttpError(401, "Wrong email or password");
  await answer(res, await afterFirstStep(user));
});

authRouter.post("/two-step", perAddress, async (req, res) => {
  const { ticket, code } = z.object({ ticket: Token, code: z.string().max(40) }).parse(req.body);
  await limit("two-step", ticket, 6, QUARTER, "Too many wrong codes. Sign in again.");
  const user = await finishTwoStep(ticket, code);
  await enter(res, user);
  res.json({ user: publicUser(user) });
});

/** The link behind Miso's icon on a laptop. */
authRouter.post("/open", laptopOnly, perAddress, async (req, res) => {
  await enter(res, await openWith(z.object({ code: Token }).parse(req.body).code));
  res.json({ ok: true });
});

authRouter.post("/logout", (_req, res) => {
  clearSessionCookie(res);
  res.json({ ok: true });
});

/** Signs out every browser and the extension, and keeps this one. */
authRouter.post("/logout-everywhere", requireAuth, async (req, res) => {
  await enter(res, await signOutEverywhere(me(req).id));
  res.json({ ok: true });
});

authRouter.get("/me", requireAuth, async (req, res) => {
  const user = me(req);
  const [profile] = await db.select().from(schema.profiles).where(eq(schema.profiles.userId, user.id));
  const [org] = user.orgId ? await db.select().from(schema.organizations).where(eq(schema.organizations.id, user.orgId)) : [];
  // The invite code opens the college plan, so only the organization's admins see it
  const shown = org && { ...org, inviteCode: user.orgRole === "admin" ? org.inviteCode : null, requestedByUserId: undefined };
  res.json({ user: publicUser(user), profile, org: shown ?? null, local: isLocal() });
});

// ---------------------------------------------------------------- Email and password
authRouter.post("/forgot", perAddress, async (req, res) => {
  const { email } = z.object({ email: Email }).parse(req.body);
  await limit("forgot", email, cap(5), HOUR);
  void requestReset(email).catch((e) => logger.error("password reset failed", { error: String(e) }));
  res.json({ ok: true });
});

authRouter.post("/reset", perAddress, async (req, res) => {
  const { token, password } = z.object({ token: Token, password: Password }).parse(req.body);
  await resetPassword(token, password);
  clearSessionCookie(res);
  res.json({ ok: true });
});

authRouter.post("/verify", perAddress, async (req, res) => {
  await verifyAddress(z.object({ token: Token }).parse(req.body).token);
  res.json({ ok: true });
});

authRouter.post("/verify/resend", requireAuth, async (req, res) => {
  const user = me(req);
  if (user.emailVerifiedAt) return res.json({ ok: true });
  await limit("verify", user.id, cap(3), HOUR, "We just sent it. Check your spam folder, or try again in an hour.");
  if (!(await sendVerification(user))) throw new HttpError(503, "We couldn't send the email right now. Try again later.");
  res.json({ ok: true });
});

authRouter.post("/password", requireAuth, async (req, res) => {
  const { current, password } = z.object({ current: z.string().max(200).optional(), password: Password }).parse(req.body);
  const user = me(req);
  await limit("password", user.id, cap(10), QUARTER);
  await enter(res, await changePassword(user, current, password));
  res.json({ ok: true });
});

// ---------------------------------------------------------------- Two-step login
authRouter.post("/two-step/setup", requireAuth, async (req, res) => {
  const user = me(req);
  await limit("password", user.id, cap(10), QUARTER);
  await confirmPassword(user, z.object({ password: z.string().max(200).optional() }).parse(req.body ?? {}).password);
  res.json(await startTwoStep(user));
});

authRouter.post("/two-step/enable", requireAuth, async (req, res) => {
  const user = me(req);
  await limit("two-step-code", user.id, cap(10), QUARTER);
  res.json({ backupCodes: await enableTwoStep(user, z.object({ code: z.string().max(40) }).parse(req.body).code) });
});

authRouter.post("/two-step/disable", requireAuth, async (req, res) => {
  const user = me(req);
  await limit("two-step-code", user.id, cap(10), QUARTER);
  await disableTwoStep(user, z.object({ code: z.string().max(40) }).parse(req.body).code);
  res.json({ ok: true });
});

// ---------------------------------------------------------------- Google
authRouter.post("/google/start", perAddress, async (_req, res) => {
  const { url, browserKey } = await startGoogle();
  setShortCookie(res, GOOGLE_COOKIE, browserKey, 15);
  res.json({ url });
});

authRouter.post("/google/finish", perAddress, async (req, res) => {
  const { ticket, timezone } = z.object({ ticket: Token, timezone: z.string().max(64).optional() }).parse(req.body);
  const user = await finishGoogle(ticket, req.cookies?.[GOOGLE_COOKIE] as string | undefined, timezone);
  clearShortCookie(res, GOOGLE_COOKIE);
  await answer(res, await afterFirstStep(user));
});

// ---------------------------------------------------------------- Chrome extension
/** Called by our own page after the user pressed Connect there. */
authRouter.post("/extension/authorize", requireAuth, async (req, res) => {
  const { extensionId, challenge } = z.object({ extensionId: z.string().max(64), challenge: z.string().regex(/^[\w-]{43}$/) }).parse(req.body);
  res.json(await authorizeExtension(me(req), extensionId, challenge));
});

authRouter.post("/extension/token", perAddress, async (req, res) => {
  const { code, verifier } = z.object({ code: Token, verifier: z.string().regex(/^[\w~.-]{43,128}$/) }).parse(req.body);
  res.json(await extensionSession(code, verifier));
});
