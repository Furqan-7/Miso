import { eq, sql } from "drizzle-orm";
import { Router, type Request, type Response } from "express";
import { createRemoteJWKSet, jwtVerify } from "jose";
import { z } from "zod";
import { hashPassword, me, requireAuth, SESSION_COOKIE, setSessionCookie, signSession, verifyPassword } from "../lib/auth";
import { config } from "../config";
import { db, schema } from "db";
import { randomToken } from "../lib/crypto";
import { badRequest, HttpError } from "../lib/errors";
import { logger } from "../lib/logger";
import { rateLimit } from "../lib/rateLimit";
import { consumeToken, publicUser, sendPasswordResetEmail, sendVerificationEmail, signInWithGoogle } from "../services/account";
import { postForm } from "../services/mail/providers";

export const authRouter = Router();
export { publicUser };

const testing = process.env.NODE_ENV === "test";
const authLimit = rateLimit({
  name: "auth",
  windowMs: 15 * 60_000,
  max: testing ? 1000 : 20,
  key: (req) => `${req.ip}|${String(req.body?.email ?? "").toLowerCase()}`,
});
/** Emails cost money and can be used to annoy someone: 5 per 15 minutes per IP + address. */
const emailLimit = rateLimit({
  name: "auth-email",
  windowMs: 15 * 60_000,
  max: testing ? 1000 : 5,
  key: (req) => `${req.ip}|${String(req.body?.email ?? req.user?.email ?? "").toLowerCase()}`,
});

const Password = z.string().min(8, "Use at least 8 characters").max(200);

const Signup = z.object({
  name: z.string().min(1).max(100),
  email: z.string().email().max(200),
  password: Password,
  inviteCode: z.string().optional(),
});

function slugify(name: string) {
  return name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 40) || "me";
}

export async function uniqueSlug(name: string) {
  const base = slugify(name);
  for (let i = 0; i < 50; i++) {
    const s = i ? `${base}-${i + 1}` : base;
    const [row] = await db.select({ id: schema.users.id }).from(schema.users).where(eq(schema.users.publicSlug, s));
    if (!row) return s;
  }
  return `${base}-${Date.now().toString(36)}`;
}

async function startSession(res: Response, user: typeof schema.users.$inferSelect) {
  const token = await signSession(user);
  setSessionCookie(res, token);
  return token;
}

authRouter.post("/signup", authLimit, async (req, res) => {
  const body = Signup.parse(req.body);
  const email = body.email.toLowerCase();
  const [exists] = await db.select({ id: schema.users.id }).from(schema.users).where(eq(schema.users.email, email));
  if (exists) throw badRequest("An account with this email already exists");
  let org: typeof schema.organizations.$inferSelect | undefined;
  if (body.inviteCode) {
    [org] = await db.select().from(schema.organizations).where(eq(schema.organizations.inviteCode, body.inviteCode));
    if (!org) throw badRequest("Invalid invite code");
    const [{ n }] = await db.select({ n: sql<number>`count(*)::int` }).from(schema.users).where(eq(schema.users.orgId, org.id));
    if (n >= org.seats) throw badRequest("This organization has no free seats");
  }
  const [user] = await db
    .insert(schema.users)
    .values({
      email,
      name: body.name,
      passwordHash: await hashPassword(body.password),
      publicSlug: await uniqueSlug(body.name),
      plan: org ? "college" : "free",
      orgId: org?.id ?? null,
      orgRole: org ? "member" : null,
    })
    .returning();
  await db.insert(schema.profiles).values({ userId: user.id, college: org?.name ?? null });
  await sendVerificationEmail(user).catch((e) => logger.warn("verification email failed", { error: String(e) }));
  const token = await startSession(res, user);
  res.status(201).json({ user: publicUser(user), token });
});

authRouter.post("/login", authLimit, async (req, res) => {
  const body = z.object({ email: z.string().email(), password: z.string() }).parse(req.body);
  const [user] = await db.select().from(schema.users).where(eq(schema.users.email, body.email.toLowerCase()));
  if (user && !user.passwordHash) throw new HttpError(401, "This account signs in with Google. Use “Continue with Google”, or reset your password to set one.");
  if (!user || !(await verifyPassword(body.password, user.passwordHash!))) throw new HttpError(401, "Wrong email or password");
  const token = await startSession(res, user);
  res.json({ user: publicUser(user), token });
});

authRouter.post("/logout", (_req, res) => {
  res.clearCookie(SESSION_COOKIE, { path: "/" });
  res.json({ ok: true });
});

/** Ends every session on every device (bumps the session version), including this one. */
authRouter.post("/logout-all", requireAuth, async (req, res) => {
  const user = me(req);
  await db.update(schema.users).set({ sessionVersion: user.sessionVersion + 1 }).where(eq(schema.users.id, user.id));
  res.clearCookie(SESSION_COOKIE, { path: "/" });
  res.json({ ok: true });
});

authRouter.get("/me", requireAuth, async (req, res) => {
  const user = me(req);
  const [profile] = await db.select().from(schema.profiles).where(eq(schema.profiles.userId, user.id));
  const [org] = user.orgId ? await db.select().from(schema.organizations).where(eq(schema.organizations.id, user.orgId)) : [];
  res.json({ user: publicUser(user), profile, org: org ?? null });
});

// ---------------------------------------------------------------- password reset

/** Always answers the same way, so it can't be used to find out who has an account. */
authRouter.post("/forgot-password", emailLimit, async (req, res) => {
  const { email } = z.object({ email: z.string().email() }).parse(req.body);
  const [user] = await db.select().from(schema.users).where(eq(schema.users.email, email.toLowerCase()));
  if (user) await sendPasswordResetEmail(user).catch((e) => logger.warn("reset email failed", { error: String(e) }));
  res.json({ ok: true });
});

/** Sets the new password, signs out every other session and signs this browser in. */
authRouter.post("/reset-password", authLimit, async (req, res) => {
  const body = z.object({ token: z.string().min(10), password: Password }).parse(req.body);
  const user = await consumeToken(body.token, "password_reset");
  if (!user) throw badRequest("This reset link is invalid or has expired. Ask for a new one.");
  const [updated] = await db
    .update(schema.users)
    .set({ passwordHash: await hashPassword(body.password), sessionVersion: user.sessionVersion + 1, emailVerifiedAt: user.emailVerifiedAt ?? new Date() })
    .where(eq(schema.users.id, user.id))
    .returning();
  const token = await startSession(res, updated);
  res.json({ user: publicUser(updated), token });
});

/** Signed-in password change (or first password for Google-only accounts). Other sessions end. */
authRouter.post("/change-password", requireAuth, authLimit, async (req, res) => {
  const user = me(req);
  const body = z.object({ currentPassword: z.string().optional(), newPassword: Password }).parse(req.body);
  if (user.passwordHash && !(body.currentPassword && (await verifyPassword(body.currentPassword, user.passwordHash)))) throw badRequest("Your current password is wrong");
  const [updated] = await db
    .update(schema.users)
    .set({ passwordHash: await hashPassword(body.newPassword), sessionVersion: user.sessionVersion + 1 })
    .where(eq(schema.users.id, user.id))
    .returning();
  const token = await startSession(res, updated);
  res.json({ user: publicUser(updated), token });
});

// ---------------------------------------------------------------- email verification

/** Works without a session, so the link can be opened on any device. */
authRouter.post("/verify-email", authLimit, async (req, res) => {
  const { token } = z.object({ token: z.string().min(10) }).parse(req.body);
  const user = await consumeToken(token, "email_verify");
  if (!user) throw badRequest("This link is invalid or has expired. Send a new one from Settings.");
  const [updated] = await db.update(schema.users).set({ emailVerifiedAt: user.emailVerifiedAt ?? new Date() }).where(eq(schema.users.id, user.id)).returning();
  res.json({ ok: true, email: updated.email });
});

authRouter.post("/resend-verification", requireAuth, emailLimit, async (req, res) => {
  const user = me(req);
  if (user.emailVerifiedAt) return res.json({ ok: true, alreadyVerified: true });
  await sendVerificationEmail(user);
  res.json({ ok: true });
});

// ---------------------------------------------------------------- Sign in with Google

const GOOGLE_STATE_COOKIE = "jp_google_state";
const googleJwks = createRemoteJWKSet(new URL("https://www.googleapis.com/oauth2/v3/certs"));

/**
 * The redirect goes through the web app's /backend proxy so the session cookie we set lands on the
 * app's own domain. Register this exact URL in the Google Cloud OAuth client.
 */
export const googleSignInRedirectUri = () => `${config.APP_URL}/backend/auth/google/callback`;

/** Only same-site relative paths, so `next` can't send people to another site. */
function safeNext(raw: unknown): string | null {
  return typeof raw === "string" && /^\/(?![/\\])[\w\-./?=&%]*$/.test(raw) ? raw : null;
}

authRouter.get("/google/start", (req: Request, res: Response) => {
  if (!config.GOOGLE_CLIENT_ID || !config.GOOGLE_CLIENT_SECRET) return res.redirect(`${config.APP_URL}/auth/signin?error=google_unavailable`);
  const state = randomToken(24);
  const next = safeNext(req.query.next) ?? "";
  res.cookie(GOOGLE_STATE_COOKIE, `${state}|${next}`, { httpOnly: true, sameSite: "lax", secure: config.NODE_ENV === "production", maxAge: 10 * 60_000, path: "/" });
  const p = new URLSearchParams({
    client_id: config.GOOGLE_CLIENT_ID,
    redirect_uri: googleSignInRedirectUri(),
    response_type: "code",
    scope: "openid email profile",
    state,
    prompt: "select_account",
  });
  res.redirect(`https://accounts.google.com/o/oauth2/v2/auth?${p}`);
});

authRouter.get("/google/callback", async (req: Request, res: Response) => {
  const fail = (why: string) => res.redirect(`${config.APP_URL}/auth/signin?error=${encodeURIComponent(why)}`);
  const { code, state, error } = req.query as Record<string, string | undefined>;
  const [savedState, next] = String(req.cookies?.[GOOGLE_STATE_COOKIE] ?? "").split("|");
  res.clearCookie(GOOGLE_STATE_COOKIE, { path: "/" });
  if (error) return fail(error === "access_denied" ? "google_cancelled" : "google");
  if (!code || !state || !savedState || state !== savedState) return fail("google_state");
  try {
    const tokens = await postForm("https://oauth2.googleapis.com/token", {
      code,
      client_id: config.GOOGLE_CLIENT_ID ?? "",
      client_secret: config.GOOGLE_CLIENT_SECRET ?? "",
      redirect_uri: googleSignInRedirectUri(),
      grant_type: "authorization_code",
    });
    if (!tokens.id_token) throw new Error("no id_token");
    const { payload } = await jwtVerify(tokens.id_token, googleJwks, { issuer: ["https://accounts.google.com", "accounts.google.com"], audience: config.GOOGLE_CLIENT_ID });
    if (typeof payload.sub !== "string" || typeof payload.email !== "string") throw new Error("id_token without sub/email");
    if (payload.email_verified !== true) return fail("google_unverified");
    const { user } = await signInWithGoogle({ sub: payload.sub, email: payload.email, emailVerified: true, name: typeof payload.name === "string" ? payload.name : undefined }, uniqueSlug);
    await startSession(res, user);
    res.redirect(`${config.APP_URL}${safeNext(next) ?? (user.onboardedAt ? "/dashboard" : "/onboarding")}`);
  } catch (e) {
    logger.error("google sign-in failed", { error: String(e) });
    fail("google");
  }
});
