import { createHash } from "node:crypto";
import { pickTimezone, singleLine } from "shared";
import { and, eq, gt, isNull, lt, ne, or, sql } from "drizzle-orm";
import { decodeJwt } from "jose";
import { renderSVG } from "uqr";
import { config, isExtensionId, isLocal } from "../config";
import { db, schema } from "db";
import { hashPassword, isAdmin, type SessionUser, signSession, verifyPassword } from "../lib/auth";
import { decrypt, derive, encrypt, fingerprint, randomToken, safeEqual } from "../lib/crypto";
import { badRequest, conflict, forbidden, HttpError, pgCode } from "../lib/errors";
import { logger } from "../lib/logger";
import { limit } from "../lib/rateLimit";
import { deleteResume } from "../lib/storage";
import { matchCode, newBackupCodes, newSecret, otpauthUrl } from "../lib/totp";
import type { Conn } from "./applications";
import { stopPaying } from "./billing";
import { postForm, revokeAccess } from "./mail/providers";
import { forgetSignInKeys } from "./mail/signInKeys";
import { forgetSettings } from "./platform";
import { sendSystemMail } from "./systemMail";

const { users, profiles, authTokens, organizations, oauthStates } = schema;
type Org = typeof organizations.$inferSelect;

/** What the browser may know about the signed-in user. A list, so a new secret column can't slip out. */
export function publicUser(u: SessionUser) {
  const { id, email, name, plan, orgId, orgRole, publicSlug, phone, notificationPrefs, sendingPaused, weeklyGoal, onboardedAt, createdAt } = u;
  return {
    id, email, name, plan, orgId, orgRole, publicSlug, phone, notificationPrefs, sendingPaused, weeklyGoal, onboardedAt, createdAt,
    emailVerified: Boolean(u.emailVerifiedAt),
    twoStep: Boolean(u.totpEnabledAt),
    hasPassword: Boolean(u.passwordHash),
    google: Boolean(u.googleSub),
    admin: isAdmin(u),
  };
}

// ---------------------------------------------------------------- One-time links and codes
type TokenKind = (typeof authTokens.$inferSelect)["kind"];
const MINUTES: Record<TokenKind, number> = { password_reset: 60, verify_email: 3 * 24 * 60, extension: 2, two_step: 10, open: 2 };

export async function issueToken(userId: string, kind: TokenKind, bind = "", minutes = MINUTES[kind]): Promise<string> {
  const token = randomToken(32);
  await db.insert(authTokens).values({ userId, kind, tokenHash: fingerprint(token + bind), expiresAt: new Date(Date.now() + minutes * 60_000) });
  return token;
}
const live = (kind: TokenKind, token: string) => and(eq(authTokens.tokenHash, fingerprint(token)), eq(authTokens.kind, kind), isNull(authTokens.usedAt), gt(authTokens.expiresAt, new Date()));

/** Uses it up. Null when it's wrong, old or was used before. */
export async function takeToken(kind: TokenKind, token: string): Promise<SessionUser | null> {
  const [t] = await db.update(authTokens).set({ usedAt: new Date() }).where(live(kind, token)).returning({ userId: authTokens.userId });
  return t ? ((await db.select().from(users).where(eq(users.id, t.userId)))[0] ?? null) : null;
}

// ---------------------------------------------------------------- Signing up
/** The user's name goes into the From line of their emails, so nothing that means something there. */
export const accountName = (raw: string) => singleLine(raw.replace(/[<>"]/g, " "), 100);

async function uniqueSlug(name: string): Promise<string> {
  const base = name.toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 40) || "me";
  for (let i = 1; i <= 20; i++) {
    const slug = i === 1 ? base : `${base}-${i}`;
    if (!(await db.select({ id: users.id }).from(users).where(eq(users.publicSlug, slug))).length) return slug;
  }
  return `${base}-${randomToken(4).toLowerCase().replace(/[^a-z0-9]/g, "")}`;
}

/** A seat in the organization behind this invite code. Two people can't take the last one. */
export async function takeSeat(q: Conn, inviteCode: string): Promise<Org> {
  const [org] = await q.select().from(organizations).where(eq(organizations.inviteCode, inviteCode.trim())).for("update");
  if (!org) throw badRequest("Invalid invite code");
  const [{ n }] = await q.select({ n: sql<number>`count(*)::int` }).from(users).where(eq(users.orgId, org.id));
  if (n >= org.seats) throw badRequest("This organization has no free seats");
  return org;
}

interface NewAccount {
  email: string;
  name: string;
  passwordHash: string;
  timezone?: string;
  inviteCode?: string;
  googleSub?: string;
}

export async function createAccount(input: NewAccount, tries = 3): Promise<SessionUser> {
  const publicSlug = await uniqueSlug(input.name);
  try {
    return await db.transaction(async (tx) => {
      const org = input.inviteCode ? await takeSeat(tx, input.inviteCode) : null;
      const [user] = await tx
        .insert(users)
        .values({
          email: input.email,
          name: accountName(input.name) || input.email.split("@")[0],
          passwordHash: input.passwordHash,
          publicSlug,
          // An organization nobody has checked yet doesn't unlock the college plan
          ...(org ? { orgId: org.id, orgRole: "member" as const, plan: org.approvedAt ? ("college" as const) : ("trial" as const) } : {}),
          ...(input.googleSub ? { googleSub: input.googleSub, emailVerifiedAt: new Date() } : {}),
        })
        .returning();
      await tx.insert(profiles).values({ userId: user.id, college: org?.name ?? null, timezone: pickTimezone(input.timezone) ?? "UTC" });
      return user;
    });
  } catch (e) {
    if (pgCode(e) !== "23505") throw e;
    // Either the address is taken, or somebody with the same name signed up this very second
    const [taken] = await db.select({ id: users.id }).from(users).where(eq(users.email, input.email));
    if (taken || tries <= 1) throw badRequest("An account with this email already exists");
    return createAccount(input, tries - 1);
  }
}

export async function sendVerification(user: Pick<SessionUser, "id" | "email">) {
  const url = `${config.APP_URL}/auth/verify?token=${await issueToken(user.id, "verify_email")}`;
  return sendSystemMail({ to: user.email, subject: "Confirm your email for Miso", text: "Confirm that this is your address, so you can get back in if you forget your password.\n\nThe link works for three days. If you didn't sign up for Miso, ignore this email.", button: { label: "Confirm my email", url } });
}

export async function verifyAddress(token: string): Promise<SessionUser> {
  const user = await takeToken("verify_email", token);
  if (!user) throw badRequest("This link has expired or was used already. Ask for a new one in your settings.");
  const [u] = await db.update(users).set({ emailVerifiedAt: user.emailVerifiedAt ?? new Date() }).where(eq(users.id, user.id)).returning();
  return u;
}

/**
 * Somebody could have signed up with this address without owning it. Whoever proves it's theirs gets the
 * account, and a two-step login set up before that stops working.
 */
const proven = (user: SessionUser) => (user.emailVerifiedAt ? {} : { emailVerifiedAt: new Date(), totpSecret: null, totpEnabledAt: null, totpLastStep: null, backupCodes: [] as string[] });

// ---------------------------------------------------------------- Passwords
/** The answer is the same whether the account exists or not; the mail goes out in the background. */
export async function requestReset(email: string): Promise<void> {
  const [user] = await db.select().from(users).where(eq(users.email, email));
  if (!user) return;
  const url = `${config.APP_URL}/auth/reset?token=${await issueToken(user.id, "password_reset")}`;
  await sendSystemMail({ to: user.email, subject: "Reset your Miso password", text: "Choose a new password with the button below. The link works for one hour and only once.\n\nIf you didn't ask for this, ignore this email. Your password stays the same.", button: { label: "Choose a new password", url } });
}

/** A new password signs out every other browser and makes older reset links useless. */
async function setPassword(userId: string, password: string, extra: Partial<typeof users.$inferInsert> = {}): Promise<SessionUser> {
  const passwordHash = await hashPassword(password);
  return db.transaction(async (tx) => {
    await tx.update(authTokens).set({ usedAt: new Date() }).where(and(eq(authTokens.userId, userId), ne(authTokens.kind, "verify_email"), isNull(authTokens.usedAt)));
    const [u] = await tx.update(users).set({ passwordHash, sessionVersion: sql`${users.sessionVersion} + 1`, ...extra }).where(eq(users.id, userId)).returning();
    return u;
  });
}

export async function resetPassword(token: string, password: string): Promise<SessionUser> {
  const user = await takeToken("password_reset", token);
  if (!user) throw badRequest("This link has expired or was used already. Ask for a new one.");
  // The link came by email, so the address is theirs
  return setPassword(user.id, password, proven(user));
}

/** Asks for the password again before something that matters. Accounts made with Google may not have one. */
export async function confirmPassword(user: SessionUser, password: string | undefined) {
  if (user.passwordHash && !(await verifyPassword(password ?? "", user.passwordHash))) throw new HttpError(403, "That password isn't right");
}

export async function changePassword(user: SessionUser, current: string | undefined, next: string) {
  await confirmPassword(user, current);
  return setPassword(user.id, next);
}

export async function signOutEverywhere(userId: string): Promise<SessionUser> {
  const [u] = await db.update(users).set({ sessionVersion: sql`${users.sessionVersion} + 1` }).where(eq(users.id, userId)).returning();
  return u;
}

// ---------------------------------------------------------------- Two-step login
/** A code from the app, or one of the backup codes. Each works once. */
async function secondStep(user: SessionUser, input: string): Promise<boolean> {
  const code = input.replace(/[\s-]/g, "").toLowerCase();
  if (/^\d{6}$/.test(code)) {
    const step = user.totpSecret ? matchCode(decrypt(user.totpSecret), code) : null;
    if (step === null) return false;
    const used = await db.update(users).set({ totpLastStep: step }).where(and(eq(users.id, user.id), or(isNull(users.totpLastStep), lt(users.totpLastStep, step)))).returning({ id: users.id });
    return used.length > 0;
  }
  const hash = derive("backup-code", code);
  const used = await db.update(users).set({ backupCodes: sql`${users.backupCodes} - ${hash}::text` }).where(and(eq(users.id, user.id), sql`jsonb_exists(${users.backupCodes}, ${hash})`)).returning({ id: users.id });
  return used.length > 0;
}

export async function startTwoStep(user: SessionUser) {
  if (user.totpEnabledAt) throw conflict("Two-step login is already on");
  const secret = newSecret();
  await db.update(users).set({ totpSecret: encrypt(secret), totpLastStep: null }).where(eq(users.id, user.id));
  return { secret, qr: renderSVG(otpauthUrl(user.email, secret)) };
}

/** Switched on only after a code from the app worked, so nobody locks themselves out. */
export async function enableTwoStep(user: SessionUser, code: string): Promise<string[]> {
  if (user.totpEnabledAt) throw conflict("Two-step login is already on");
  if (!user.totpSecret || !(await secondStep(user, code))) throw badRequest("That code isn't right. Check that your phone's clock is correct and try the next one.");
  const codes = newBackupCodes();
  await db.update(users).set({ totpEnabledAt: new Date(), backupCodes: codes.map((c) => derive("backup-code", c.replace("-", ""))) }).where(eq(users.id, user.id));
  return codes;
}

export async function disableTwoStep(user: SessionUser, code: string) {
  if (!user.totpEnabledAt) return;
  if (!(await secondStep(user, code))) throw badRequest("That code isn't right");
  await db.update(users).set({ totpEnabledAt: null, totpSecret: null, totpLastStep: null, backupCodes: [] }).where(eq(users.id, user.id));
}

export type SignedIn = { user: SessionUser } | { twoStep: string };
/** The password or Google was right. With two-step login on, that's only half of it. */
export const afterFirstStep = async (user: SessionUser): Promise<SignedIn> => (user.totpEnabledAt ? { twoStep: await issueToken(user.id, "two_step") } : { user });

export async function finishTwoStep(ticket: string, code: string): Promise<SessionUser> {
  const [t] = await db.select({ userId: authTokens.userId }).from(authTokens).where(live("two_step", ticket));
  const [user] = t ? await db.select().from(users).where(eq(users.id, t.userId)) : [];
  if (!user) throw badRequest("That took too long. Sign in again.");
  // Whoever knows the password gets a new ticket whenever they like, so the account counts too. A new password starts from zero
  await limit("two-step-user", `${user.id}:${user.sessionVersion}`, 30, 24 * 3600_000, "That was too many codes for one day. Choose a new password to go on, or try again tomorrow.");
  if (!(await secondStep(user, code))) throw badRequest("That code isn't right");
  if (!(await takeToken("two_step", ticket))) throw badRequest("That took too long. Sign in again.");
  return user;
}

// ---------------------------------------------------------------- Sign in with Google
const GOOGLE_CALLBACK = `${config.API_URL}/api/oauth/google/callback`;
const verifierOf = (browserKey: string) => derive("google-login", browserKey);
const nonceOf = (browserKey: string) => derive("google-nonce", browserKey);

/** `browserKey` stays in a cookie, so only the browser that started can finish. */
export async function startGoogle(): Promise<{ url: string; browserKey: string }> {
  if (!config.GOOGLE_CLIENT_ID) throw badRequest("Google sign-in isn't set up on this server");
  const [browserKey, state] = [randomToken(32), randomToken(24)];
  await db.insert(oauthStates).values({ state, provider: "google", purpose: "login", codeVerifier: fingerprint(browserKey) });
  const p = new URLSearchParams({
    client_id: config.GOOGLE_CLIENT_ID,
    redirect_uri: GOOGLE_CALLBACK,
    response_type: "code",
    scope: "openid email profile",
    prompt: "select_account",
    state,
    nonce: nonceOf(browserKey),
    code_challenge: createHash("sha256").update(verifierOf(browserKey)).digest("base64url"),
    code_challenge_method: "S256",
  });
  return { url: `https://accounts.google.com/o/oauth2/v2/auth?${p}`, browserKey };
}

export async function finishGoogle(ticket: string, browserKey: string | undefined, timezone?: string): Promise<SessionUser> {
  const [st] = await db
    .delete(oauthStates)
    .where(and(eq(oauthStates.state, ticket), eq(oauthStates.purpose, "login"), gt(oauthStates.createdAt, new Date(Date.now() - 15 * 60_000))))
    .returning();
  if (!st?.code || !st.codeVerifier || !browserKey || !safeEqual(st.codeVerifier, fingerprint(browserKey))) throw badRequest("That sign-in took too long or was started in another browser. Try again.");
  let claims: { sub?: string; email?: unknown; email_verified?: unknown; name?: unknown };
  try {
    const t = await postForm("https://oauth2.googleapis.com/token", {
      code: decrypt(st.code),
      client_id: config.GOOGLE_CLIENT_ID ?? "",
      client_secret: config.GOOGLE_CLIENT_SECRET ?? "",
      redirect_uri: GOOGLE_CALLBACK,
      grant_type: "authorization_code",
      code_verifier: verifierOf(browserKey),
    });
    // Straight from Google over TLS, so the claims are checked and the signature isn't needed
    const c = decodeJwt(t.id_token ?? "");
    const right = ["https://accounts.google.com", "accounts.google.com"].includes(c.iss ?? "") && c.aud === config.GOOGLE_CLIENT_ID && (c.exp ?? 0) * 1000 > Date.now() && c.nonce === nonceOf(browserKey);
    if (!right) throw new Error("unexpected claims in the id token");
    claims = c;
  } catch (e) {
    logger.warn("google sign-in failed", { error: String(e) });
    throw badRequest("Google didn't confirm the sign-in. Try again.");
  }
  const email = typeof claims.email === "string" ? claims.email.toLowerCase() : "";
  if (!claims.sub || !email || claims.email_verified !== true) throw badRequest("Google hasn't confirmed the email address of this account.");

  const [known] = await db.select().from(users).where(eq(users.googleSub, claims.sub));
  if (known) return known;
  const [same] = await db.select().from(users).where(eq(users.email, email));
  if (!same) return createAccount({ email, name: typeof claims.name === "string" && claims.name.trim() ? claims.name : email.split("@")[0], passwordHash: "", googleSub: claims.sub, timezone });
  if (same.googleSub) throw forbidden("This address belongs to a Miso account that uses another Google account.");
  const reclaimed = same.emailVerifiedAt ? {} : { ...proven(same), passwordHash: "", sessionVersion: sql`${users.sessionVersion} + 1` };
  const [u] = await db.update(users).set({ googleSub: claims.sub, ...reclaimed }).where(eq(users.id, same.id)).returning();
  return u;
}

// ---------------------------------------------------------------- The Chrome extension
/** The signed-in user allowed it on our page: a code only the extension that asked can use. */
export async function authorizeExtension(user: SessionUser, extensionId: string, challenge: string) {
  if (!isExtensionId(extensionId)) throw forbidden("This extension isn't allowed to connect to Miso");
  const code = await issueToken(user.id, "extension", `.${challenge}`);
  return { redirect: `https://${extensionId}.chromiumapp.org/?code=${code}` };
}

export async function extensionSession(code: string, verifier: string) {
  const challenge = createHash("sha256").update(verifier).digest("base64url");
  const user = await takeToken("extension", `${code}.${challenge}`);
  if (!user) throw badRequest("That sign-in expired. Try again.");
  return { token: await signSession(user.id, user.sessionVersion, "extension"), name: user.name };
}

// ---------------------------------------------------------------- Export and delete
/** Everything we keep about somebody, except the secrets that open their accounts. */
export async function exportAccount(user: SessionUser) {
  const mine = (t: { userId: typeof schema.messages.userId }) => eq(t.userId, user.id);
  const s = schema;
  const [profile] = await db.select().from(profiles).where(eq(profiles.userId, user.id));
  const accounts = await db.select().from(s.emailAccounts).where(eq(s.emailAccounts.userId, user.id));
  const events = await db
    .select({ applicationId: s.applicationEvents.applicationId, type: s.applicationEvents.type, payload: s.applicationEvents.payload, createdAt: s.applicationEvents.createdAt })
    .from(s.applicationEvents)
    .innerJoin(s.applications, eq(s.applicationEvents.applicationId, s.applications.id))
    .where(eq(s.applications.userId, user.id));
  return {
    exportedAt: new Date().toISOString(),
    ...(isLocal() ? {} : { about: "We remove the text of an email a day after it was sent or read. You find it in your own mailbox." }),
    account: publicUser(user),
    payments: await db.select().from(s.billing).where(eq(s.billing.userId, user.id)),
    profile,
    mailboxes: accounts.map(({ accessToken: _a, refreshToken: _r, syncCursor: _c, subscriptionId: _s, ...a }) => a),
    applications: await db.select().from(s.applications).where(eq(s.applications.userId, user.id)),
    applicationHistory: events,
    campaigns: await db.select().from(s.campaigns).where(eq(s.campaigns.userId, user.id)),
    messages: await db.select().from(s.messages).where(mine(s.messages)),
    replies: await db.select().from(s.replies).where(eq(s.replies.userId, user.id)),
    drafts: await db.select().from(s.outreachDrafts).where(eq(s.outreachDrafts.userId, user.id)),
    prepPacks: await db.select().from(s.prepPacks).where(eq(s.prepPacks.userId, user.id)),
    reminders: await db.select().from(s.reminders).where(eq(s.reminders.userId, user.id)),
    jobsYouAdded: await db.select().from(s.jobs).where(eq(s.jobs.addedByUserId, user.id)),
    contactsYouAdded: await db.select().from(s.contacts).where(or(eq(s.contacts.ownerUserId, user.id), eq(s.contacts.createdByUserId, user.id))),
    connections: await db.select().from(s.connections).where(eq(s.connections.userId, user.id)),
    introductions: await db.select().from(s.introRequests).where(eq(s.introRequests.userId, user.id)),
    tailoredResumes: await db.select().from(s.tailoredResumes).where(eq(s.tailoredResumes.userId, user.id)),
    companyPages: await db.select().from(s.proofPages).where(eq(s.proofPages.userId, user.id)),
    doNotContact: await db.select().from(s.suppressions).where(eq(s.suppressions.userId, user.id)),
    notifications: await db.select().from(s.notifications).where(eq(s.notifications.userId, user.id)),
  };
}

/**
 * Close the account for good: take back mailbox access, remove the resume file and everything stored for
 * this user. People who asked never to be emailed stay on the do-not-contact list.
 */
export async function deleteAccount(user: SessionUser) {
  if (user.orgId && user.orgRole === "admin") {
    const others = await db.select({ role: users.orgRole }).from(users).where(and(eq(users.orgId, user.orgId), ne(users.id, user.id)));
    if (others.length && !others.some((o) => o.role === "admin")) throw conflict("You're the only admin of your organization. Make somebody else an admin first.");
  }
  await stopPaying(user.id); // first: nobody pays for an account that's gone
  // Nothing may leave while we're taking things apart
  await db.update(users).set({ sendingPaused: true, sessionVersion: sql`${users.sessionVersion} + 1` }).where(eq(users.id, user.id));
  const { emailAccounts: ea, messages, suppressions } = schema;
  await db.update(messages).set({ status: "cancelled" }).where(and(eq(messages.userId, user.id), eq(messages.status, "scheduled")));
  for (const a of await db.select().from(ea).where(eq(ea.userId, user.id))) {
    const [shared] = await db.select({ id: ea.id }).from(ea).where(and(eq(ea.email, a.email), eq(ea.provider, a.provider), ne(ea.id, a.id)));
    if (!shared) await revokeAccess(a);
  }
  await deleteResume(user.id);
  if (isLocal()) await Promise.all([forgetSettings("ai"), forgetSignInKeys()]); // the keys here are theirs too
  await db.transaction(async (tx) => {
    await tx.delete(suppressions).where(and(eq(suppressions.userId, user.id), eq(suppressions.scope, "user")));
    await tx.delete(schema.aiUsage).where(eq(schema.aiUsage.scope, user.id));
    await tx.delete(users).where(eq(users.id, user.id));
    // An organization without members is only a leftover
    if (user.orgId) await tx.delete(organizations).where(and(eq(organizations.id, user.orgId), sql`not exists (select 1 from ${users} where ${users.orgId} = ${organizations.id})`));
  });
}
