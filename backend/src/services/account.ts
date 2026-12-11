import { createHash } from "node:crypto";
import { unlink } from "node:fs/promises";
import { and, desc, eq, gt, inArray, isNull } from "drizzle-orm";
import { db, schema } from "db";
import { config } from "../config";
import { randomToken } from "../lib/crypto";
import { logger } from "../lib/logger";
import { sendSystemEmail, signature } from "../lib/mailer";
import { resumePath } from "../lib/storage";
import { cancelSubscriptionNow } from "./billing";
import { revokeMailboxGrant } from "./mail/providers";

export type UserRow = typeof schema.users.$inferSelect;
type TokenKind = "password_reset" | "email_verify";

const TTL_MS: Record<TokenKind, number> = { password_reset: 60 * 60_000, email_verify: 48 * 3600_000 };

const sha256 = (s: string) => createHash("sha256").update(s).digest("hex");

/** What the API returns for the signed-in user: never secrets, link codes or provider ids. */
export function publicUser(u: UserRow) {
  const { passwordHash, pushSubscriptions: _ps, telegramLinkCode: _tl, googleId, stripeCustomerId: _sc, stripeSubscriptionId: _ss, ...rest } = u;
  return { ...rest, hasPassword: Boolean(passwordHash), googleLinked: Boolean(googleId), telegramLinked: Boolean(u.telegramChatId) };
}

// ---------------------------------------------------------------- one-time tokens

/** Issue a fresh token (older unused ones of the same kind stop working). Returns the raw token. */
export async function issueToken(userId: string, kind: TokenKind): Promise<string> {
  await db.delete(schema.authTokens).where(and(eq(schema.authTokens.userId, userId), eq(schema.authTokens.kind, kind), isNull(schema.authTokens.usedAt)));
  const raw = randomToken(32);
  await db.insert(schema.authTokens).values({ userId, kind, tokenHash: sha256(raw), expiresAt: new Date(Date.now() + TTL_MS[kind]) });
  return raw;
}

/** Marks the token used and returns its user, or null if it's unknown, used or expired. */
export async function consumeToken(raw: string, kind: TokenKind): Promise<UserRow | null> {
  const [row] = await db
    .update(schema.authTokens)
    .set({ usedAt: new Date() })
    .where(and(eq(schema.authTokens.tokenHash, sha256(raw)), eq(schema.authTokens.kind, kind), isNull(schema.authTokens.usedAt), gt(schema.authTokens.expiresAt, new Date())))
    .returning();
  if (!row) return null;
  const [user] = await db.select().from(schema.users).where(eq(schema.users.id, row.userId));
  return user ?? null;
}

// ---------------------------------------------------------------- emails

export async function sendVerificationEmail(user: UserRow) {
  if (user.emailVerifiedAt) return;
  const token = await issueToken(user.id, "email_verify");
  await sendSystemEmail({
    to: user.email,
    subject: "Confirm your email for JobPilot",
    text: `Hi ${user.name.split(" ")[0]},\n\nConfirm this is your email address:\n${config.APP_URL}/auth/verify-email?token=${token}\n\nThe link works for 48 hours. If you didn't sign up, you can ignore this email.${signature()}`,
  });
}

export async function sendPasswordResetEmail(user: UserRow) {
  const token = await issueToken(user.id, "password_reset");
  const intro = user.passwordHash ? "Someone (hopefully you) asked to reset your JobPilot password." : "You sign in to JobPilot with Google. You can also set a password:";
  await sendSystemEmail({
    to: user.email,
    subject: "Reset your JobPilot password",
    text: `Hi ${user.name.split(" ")[0]},\n\n${intro}\n${config.APP_URL}/auth/reset-password?token=${token}\n\nThe link works for one hour and only once. If you didn't ask for this, ignore this email: your password stays the same.${signature()}`,
  });
}

// ---------------------------------------------------------------- Google sign-in

export interface GoogleIdentity {
  sub: string;
  email: string;
  emailVerified: boolean;
  name?: string;
}

/**
 * Find or create the user for a Google identity.
 * - Already linked: sign in.
 * - Same email, not linked: link, but only when Google says the email is verified. If the existing
 *   account never verified its email, someone else may have registered it first (pre-account
 *   takeover), so its password is removed and its sessions are ended before linking.
 * - New: create an account without a password.
 */
export async function signInWithGoogle(g: GoogleIdentity, slugFor: (name: string) => Promise<string>): Promise<{ user: UserRow; created: boolean }> {
  if (!g.emailVerified) throw new Error("Google account email is not verified");
  const email = g.email.toLowerCase();
  const [linked] = await db.select().from(schema.users).where(eq(schema.users.googleId, g.sub));
  if (linked) return { user: linked, created: false };

  const [existing] = await db.select().from(schema.users).where(eq(schema.users.email, email));
  if (existing) {
    const takeoverRisk = !existing.emailVerifiedAt;
    const [user] = await db
      .update(schema.users)
      .set({
        googleId: g.sub,
        emailVerifiedAt: existing.emailVerifiedAt ?? new Date(),
        ...(takeoverRisk ? { passwordHash: null, sessionVersion: existing.sessionVersion + 1 } : {}),
      })
      .where(eq(schema.users.id, existing.id))
      .returning();
    if (takeoverRisk) logger.info("google sign-in linked to unverified account; password cleared", { userId: user.id });
    return { user, created: false };
  }

  const name = g.name?.trim() || email.split("@")[0];
  const [user] = await db
    .insert(schema.users)
    .values({ email, name, googleId: g.sub, passwordHash: null, emailVerifiedAt: new Date(), publicSlug: await slugFor(name) })
    .returning();
  await db.insert(schema.profiles).values({ userId: user.id });
  return { user, created: true };
}

// ---------------------------------------------------------------- export & delete (GDPR / DPDP)

/** Everything JobPilot stores about one user, as JSON. OAuth tokens and password hashes are left out. */
export async function exportUserData(userId: string) {
  const [user] = await db.select().from(schema.users).where(eq(schema.users.id, userId));
  const by = <T extends { userId: unknown }>(t: T) => eq(t.userId as never, userId);
  const [profile] = await db.select().from(schema.profiles).where(by(schema.profiles));
  const applications = await db.select().from(schema.applications).where(by(schema.applications));
  const appIds = applications.map((a) => a.id);
  const events = appIds.length ? await db.select().from(schema.applicationEvents).where(inArray(schema.applicationEvents.applicationId, appIds)) : [];
  const mailboxes = (await db.select().from(schema.emailAccounts).where(by(schema.emailAccounts))).map(({ accessToken: _a, refreshToken: _r, ...rest }) => rest);
  const matches = await db
    .select({ match: schema.jobMatches, job: { title: schema.jobs.title, company: schema.jobs.companyName, url: schema.jobs.url } })
    .from(schema.jobMatches)
    .innerJoin(schema.jobs, eq(schema.jobs.id, schema.jobMatches.jobId))
    .where(eq(schema.jobMatches.userId, userId))
    .orderBy(desc(schema.jobMatches.score))
    .limit(5000);
  return {
    exportedAt: new Date().toISOString(),
    format: "jobpilot-export-v1",
    account: user ? publicUser(user) : null,
    profile: profile ?? null,
    applications: applications.map((a) => ({ ...a, events: events.filter((e) => e.applicationId === a.id) })),
    campaigns: await db.select().from(schema.campaigns).where(by(schema.campaigns)),
    messages: await db.select().from(schema.messages).where(by(schema.messages)),
    replies: await db.select().from(schema.replies).where(by(schema.replies)),
    reminders: await db.select().from(schema.reminders).where(by(schema.reminders)),
    outreachDrafts: await db.select().from(schema.outreachDrafts).where(by(schema.outreachDrafts)),
    prepPacks: await db.select().from(schema.prepPacks).where(by(schema.prepPacks)),
    mockInterviews: await db.select().from(schema.mockInterviews).where(by(schema.mockInterviews)),
    notifications: await db.select().from(schema.notifications).where(by(schema.notifications)),
    suppressions: await db.select().from(schema.suppressions).where(by(schema.suppressions)),
    usage: await db.select().from(schema.usageCounters).where(by(schema.usageCounters)),
    mailboxes,
    jobMatches: matches.map((m) => ({ ...m.match, job: m.job })),
    contactsYouAdded: await db.select().from(schema.contacts).where(eq(schema.contacts.createdByUserId, userId)),
  };
}

/**
 * Delete the account and everything that belongs to it (rows cascade from users). Shared company
 * research stays, unlinked from the user. Mailbox grants are revoked and a paid subscription is
 * cancelled first, so nothing keeps running or billing.
 */
export async function deleteAccount(user: UserRow) {
  const mailboxes = await db.select().from(schema.emailAccounts).where(eq(schema.emailAccounts.userId, user.id));
  for (const m of mailboxes) await revokeMailboxGrant(m);
  if (user.stripeSubscriptionId) {
    try {
      await cancelSubscriptionNow(user.stripeSubscriptionId);
    } catch (e) {
      logger.error("could not cancel subscription during account deletion", { userId: user.id, error: String(e) });
      throw new Error("Couldn't cancel your subscription. Try again, or cancel it from Billing first.");
    }
  }
  await unlink(resumePath(user.id)).catch(() => undefined);
  await db.delete(schema.users).where(eq(schema.users.id, user.id));
  logger.info("account deleted", { userId: user.id });
}
