import type { Express } from "express";
import { eq } from "drizzle-orm";
import { DEFAULT_SEND_WINDOW, DEFAULT_SEQUENCE, localParts, zonedTimeToUtc } from "shared";
import request from "supertest";
import { db, schema } from "db";
import { encrypt } from "../src/lib/crypto";
import { mail, type Box } from "./mailServer";

export const MINUTE = 60_000;
export const HOUR = 60 * MINUTE;
export const DAY = 24 * HOUR;
/** No waiting between two emails from one mailbox. */
export const NO_GAP = { minGapSeconds: 0, maxGapSeconds: 0 };

type Contact = typeof schema.contacts.$inferSelect;
type Message = typeof schema.messages.$inferSelect;

/** A weekday at eleven in India, where the people in these tests work, `days` or a little more from now. */
export function workday(days = 20, hour = 11, tz = "Asia/Kolkata"): Date {
  for (let at = new Date(Date.now() + days * DAY); ; at = new Date(at.getTime() + DAY)) {
    const p = localParts(tz, at);
    if (p.weekday > 0 && p.weekday < 6) return zonedTimeToUtc(tz, p.year, p.month, p.day, hour);
  }
}
export const after = (d: Date, ms: number) => new Date(d.getTime() + ms);
/** The same, counted from another moment. Nothing leaves on a weekend, so "two days later" isn't always a day to send on. */
export const workdayAfter = (d: Date, days = 1) => workday((d.getTime() - Date.now()) / DAY + days);

/** The test files share one database, so each starts counting somewhere else. */
let n = (Math.floor(Date.now() / 1000) % 1_000_000) * 1000;
/** A new user, signed in. */
export async function newUser(app: Express, o: { name?: string; plan?: "trial" | "pro"; email?: string } = {}) {
  n++;
  const agent = request.agent(app);
  const email = o.email ?? `user${n}.${Date.now().toString(36)}@example.com`;
  const res = await agent.post("/api/auth/signup").send({ name: o.name ?? "Asha Verma", email, password: "supersecret1", timezone: "Asia/Kolkata" });
  if (res.status !== 201) throw new Error(`signup failed: ${res.status} ${JSON.stringify(res.body)}`);
  if (o.plan === "pro") await agent.post("/api/billing/plan").send({ plan: "pro" });
  const id = res.body.user.id as string;
  await db
    .update(schema.profiles)
    .set({ timezone: "Asia/Kolkata", skills: ["TypeScript", "React", "Next.js", "PostgreSQL"], projects: [{ name: "ShopSmart", description: "E-commerce storefront with payments", technologies: ["Next.js", "PostgreSQL"] }] })
    .where(eq(schema.profiles.userId, id));
  return { agent, id, email };
}
export type TestUser = Awaited<ReturnType<typeof newUser>>;

/** Connect a pretend Gmail or Outlook mailbox to a user. */
export async function connect(user: TestUser, provider: "gmail" | "outlook" | "dev" = "gmail", o: { email?: string; dailyLimit?: number } = {}) {
  n++;
  const email = (o.email ?? `asha${n}@${provider === "outlook" ? "outlook.com" : "gmail.com"}`).toLowerCase();
  const box = provider === "dev" ? null : mail.open(provider, email);
  const [account] = await db
    .insert(schema.emailAccounts)
    .values({
      userId: user.id,
      provider,
      email,
      status: "active",
      dailyLimit: o.dailyLimit ?? 50,
      warmupEnabled: false,
      ...(box ? { accessToken: encrypt(`tok:${email}`), refreshToken: encrypt(`ref:${email}`), tokenExpiresAt: new Date(Date.now() + 365 * DAY), syncCursor: provider === "gmail" ? String(box.history) : null } : {}),
    })
    .returning();
  return { account, box: box as Box, email };
}
export type TestMailbox = Awaited<ReturnType<typeof connect>>;

/** A company in Bangalore with one person whose address was checked. */
export async function person(o: Partial<typeof schema.contacts.$inferInsert> & { company?: Partial<typeof schema.companies.$inferInsert> } = {}): Promise<Contact & { company: typeof schema.companies.$inferSelect }> {
  n++;
  const { company: extra, ...rest } = o;
  const domain = extra?.domain ?? `startup${n}.dev`;
  const [company] = await db.insert(schema.companies).values({ name: `Startup ${n}`, domain, location: "Bangalore", timezone: "Asia/Kolkata", ...extra }).returning();
  const [contact] = await db
    .insert(schema.contacts)
    .values({ companyId: company.id, name: "Riya Kapoor", title: "CTO", role: "cto", email: `riya@${domain}`, emailStatus: "valid", emailConfidence: 95, timezone: "Asia/Kolkata", ...rest })
    .returning();
  return { ...contact, company };
}

export async function colleague(companyId: string, o: Partial<typeof schema.contacts.$inferInsert> & { name: string; email: string }) {
  const [c] = await db.insert(schema.contacts).values({ companyId, title: "Engineer", role: "employee", emailStatus: "valid", emailConfidence: 95, timezone: "Asia/Kolkata", ...o }).returning();
  return c;
}

export async function job(companyId: string, companyName: string, o: Partial<typeof schema.jobs.$inferInsert> = {}) {
  n++;
  const url = o.url ?? `https://jobs.example.com/${n}`;
  const [j] = await db
    .insert(schema.jobs)
    .values({ companyId, companyName, title: "Frontend Engineer", url, source: "manual", externalId: `test:${n}`, dedupeKey: `test:${n}`, description: "React, Next.js and TypeScript. Remote.", remote: true, postedAt: new Date(), checkedAt: new Date(), openAt: new Date(), lastSeenAt: new Date(), sources: [{ source: o.source ?? "manual", url }], ...o })
    .returning();
  return j;
}

/** Write a first email through the app and approve it, like a user would. */
export async function approved(user: TestUser, contact: Pick<Contact, "id">, o: { jobId?: string; sendNow?: boolean; confirm?: string[]; subject?: string } = {}): Promise<Message> {
  const { jobId, ...say } = o;
  const draft = await user.agent.post("/api/outreach/drafts").send({ contactId: contact.id, jobId });
  if (draft.status !== 201) throw new Error(`draft failed: ${draft.status} ${JSON.stringify(draft.body)}`);
  const ok = await user.agent.post(`/api/outreach/messages/${draft.body.message.id}/approve`).send({ sendNow: true, ...say });
  if (ok.status !== 200) throw new Error(`approve failed: ${ok.status} ${JSON.stringify(ok.body)}`);
  return message(draft.body.message.id);
}

export async function message(id: string): Promise<Message> {
  const [m] = await db.select().from(schema.messages).where(eq(schema.messages.id, id));
  return m;
}
export async function account(id: string) {
  const [a] = await db.select().from(schema.emailAccounts).where(eq(schema.emailAccounts.id, id));
  return a;
}
export async function application(id: string | null) {
  const [a] = await db.select().from(schema.applications).where(eq(schema.applications.id, id!));
  return a;
}
export async function notices(user: TestUser) {
  return db.select().from(schema.notifications).where(eq(schema.notifications.userId, user.id));
}

/** Everything still waiting from earlier tests steps aside. */
export async function quiet() {
  await db.update(schema.messages).set({ status: "cancelled", error: "earlier test" }).where(eq(schema.messages.status, "scheduled"));
  await db.update(schema.messages).set({ status: "cancelled", error: "earlier test" }).where(eq(schema.messages.status, "planned"));
  await db.update(schema.messages).set({ status: "cancelled", error: "earlier test" }).where(eq(schema.messages.status, "sending"));
  mail.reset();
}

/** Ten first emails the user approved without changing a word: enough to unlock autopilot. */
export async function earnAutopilot(userId: string, o: { edited?: number; count?: number } = {}) {
  const count = o.count ?? 10;
  await db.insert(schema.messages).values(
    Array.from({ length: count }, (_, i) => ({
      userId,
      toEmail: `past${i}.${Math.random().toString(36).slice(2)}@example.org`,
      kind: "cold" as const,
      subject: "Hello",
      body: "Hello there",
      status: "sent" as const,
      approvedBy: "user" as const,
      approvedAt: new Date(Date.now() - 40 * DAY),
      sentAt: new Date(Date.now() - 40 * DAY + i * HOUR),
      edited: i < (o.edited ?? 0),
      trackingId: `past${i}-${Math.random()}`,
    })),
  );
}

export async function campaign(userId: string, o: Partial<typeof schema.campaigns.$inferInsert> = {}) {
  const [c] = await db.insert(schema.campaigns).values({ userId, name: "Test campaign", status: "active", sequence: DEFAULT_SEQUENCE, sendWindow: DEFAULT_SEND_WINDOW, ...o }).returning();
  return c;
}

/** Ask until the answer is there. For work that carries on after a request was answered. */
export async function until<T>(ask: () => Promise<T | null | undefined | false>, seconds = 10): Promise<T> {
  for (const end = Date.now() + seconds * 1000; ; ) {
    const r = await ask();
    if (r) return r;
    if (Date.now() > end) throw new Error("waited too long");
    await new Promise((ok) => setTimeout(ok, 25));
  }
}
