import { cleanPersonName, companyKey, greetingName, introRank, isValidEmailAddress, parseConnections, singleLine } from "shared";
import { and, desc, eq, inArray, ne, sql } from "drizzle-orm";
import { db, schema } from "db";
import { badRequest, notFound } from "../lib/errors";
import { httpUrl } from "../lib/http";
import type { Company } from "./companies";
import { visibleContact } from "./contacts";
import { openTo } from "./jobs";
import type { PlanUser } from "./usage";
import { generateIntroAsk, loadEmailContext } from "./writer";

export type Connection = typeof schema.connections.$inferSelect;
export type IntroRequest = typeof schema.introRequests.$inferSelect;
type NewConnection = typeof schema.connections.$inferInsert;

const MAX_ROWS = 30_000; // LinkedIn's own limit on connections
const idOf = (c: Pick<Connection, "name" | "companyKey">) => `${c.name.toLowerCase()}|${c.companyKey}`;

export interface ConnectionInput {
  name: string;
  company: string;
  position?: string;
  linkedinUrl?: string;
  email?: string;
  connectedOn?: string;
}

function toRow(userId: string, source: Connection["source"], c: ConnectionInput): NewConnection | null {
  const name = cleanPersonName(c.name);
  const company = singleLine(c.company, 200);
  if (!name || !company) return null; // nobody to ask, or nowhere to be introduced to
  const email = c.email?.trim().toLowerCase();
  return {
    userId,
    source,
    name,
    company,
    companyKey: companyKey(company),
    position: singleLine(c.position ?? "", 200),
    linkedinUrl: httpUrl(c.linkedinUrl) ?? null,
    email: email && isValidEmailAddress(email) ? email : null,
    connectedOn: c.connectedOn ? singleLine(c.connectedOn, 40) : null,
  };
}

/** Save people the user knows. Somebody who changed jobs since the last file moves to the new company. */
export async function saveConnections(userId: string, source: Connection["source"], list: ConnectionInput[]): Promise<number> {
  const rows = new Map<string, NewConnection>();
  for (const c of list.slice(0, MAX_ROWS)) {
    const row = toRow(userId, source, c);
    if (row) rows.set(idOf(row as Connection), row);
  }
  if (!rows.size) return 0;
  await db.transaction(async (tx) => {
    const { connections } = schema;
    await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${`connections:${userId}`}, 0))`);
    const known = await tx.select().from(connections).where(eq(connections.userId, userId));
    const taken = new Set(known.map(idOf));
    const byUrl = new Map([...rows.values()].filter((r) => r.linkedinUrl).map((r) => [r.linkedinUrl!, r]));
    for (const old of known) {
      const now = old.linkedinUrl ? byUrl.get(old.linkedinUrl) : undefined;
      if (!now || idOf(now as Connection) === idOf(old) || taken.has(idOf(now as Connection))) continue;
      taken.add(idOf(now as Connection));
      await tx.update(connections).set({ name: now.name, company: now.company, companyKey: now.companyKey, position: now.position }).where(eq(connections.id, old.id));
    }
    const all = [...rows.values()];
    for (let i = 0; i < all.length; i += 500) {
      await tx
        .insert(connections)
        .values(all.slice(i, i + 500))
        .onConflictDoUpdate({
          target: [connections.userId, connections.name, connections.companyKey],
          set: {
            company: sql`excluded.company`,
            position: sql`case when excluded.position <> '' then excluded.position else ${connections.position} end`,
            linkedinUrl: sql`coalesce(excluded.linkedin_url, ${connections.linkedinUrl})`,
            email: sql`coalesce(excluded.email, ${connections.email})`,
            connectedOn: sql`coalesce(excluded.connected_on, ${connections.connectedOn})`,
          },
        });
    }
  });
  return rows.size;
}

/** Read LinkedIn's Connections.csv or an alumni sheet. */
export async function importConnections(userId: string, source: "linkedin" | "alumni", csv: string) {
  const list = parseConnections(csv);
  if (!list.length) throw badRequest("We couldn't find a name and a company column in that file. Use the Connections.csv from LinkedIn's data export, or a CSV with the columns Name, Company and Title.");
  return { imported: await saveConnections(userId, source, list), ...(await networkSummary(userId)) };
}

/** How many people the user knows, and which companies hiring right now they could ask at. */
export async function networkSummary(userId: string) {
  const { connections, jobs, jobMatches, companies } = schema;
  const [{ total }] = await db.select({ total: sql<number>`count(*)::int` }).from(connections).where(eq(connections.userId, userId));
  if (!total) return { total: 0, warm: [] };
  const hiring = await db
    .select({ id: companies.id, name: companies.name, jobs: sql<number>`count(*)::int` })
    .from(jobMatches)
    .innerJoin(jobs, eq(jobMatches.jobId, jobs.id))
    .innerJoin(companies, eq(jobs.companyId, companies.id))
    .where(and(eq(jobMatches.userId, userId), eq(jobMatches.eligible, true), ne(jobMatches.status, "dismissed"), sql`${jobs.closedAt} is null and ${jobs.scamScore} < 50 and ${jobMatches.score} >= 40`))
    .groupBy(companies.id)
    .limit(2000);
  const people = await knownAt(userId, hiring.map((h) => h.name));
  const warm = hiring.flatMap((h) => {
    const known = people.get(companyKey(h.name)) ?? 0;
    return known ? [{ companyId: h.id, company: h.name, jobs: h.jobs, people: known }] : [];
  });
  return { total, warm: warm.sort((a, b) => b.people - a.people || b.jobs - a.jobs).slice(0, 50) };
}

/** Company key → how many of the user's people work there. */
export async function knownAt(userId: string, names: string[]): Promise<Map<string, number>> {
  const keys = [...new Set(names.map(companyKey).filter(Boolean))];
  if (!keys.length) return new Map();
  const { connections } = schema;
  const rows = await db
    .select({ key: connections.companyKey, n: sql<number>`count(*)::int` })
    .from(connections)
    .where(and(eq(connections.userId, userId), inArray(connections.companyKey, keys)))
    .groupBy(connections.companyKey);
  return new Map(rows.map((r) => [r.key, r.n]));
}

/** People the user knows at a company, best to ask first, and the introductions they already asked for. */
export async function introsFor(user: { id: string }, company: Pick<Company, "id" | "name">) {
  const { connections, introRequests } = schema;
  const key = companyKey(company.name);
  const people = key ? await db.select().from(connections).where(and(eq(connections.userId, user.id), eq(connections.companyKey, key))).limit(200) : [];
  const intros = await db.select().from(introRequests).where(and(eq(introRequests.userId, user.id), eq(introRequests.companyId, company.id))).orderBy(desc(introRequests.createdAt));
  return { connections: people.sort((a, b) => introRank(a.position) - introRank(b.position) || a.name.localeCompare(b.name)), intros };
}

export interface IntroInput {
  companyId: string;
  /** Somebody from the imported list, or a name the user gives (a classmate, a friend). */
  connectionId?: string;
  name?: string;
  jobId?: string;
  contactId?: string;
}

/** Write the message that asks for an introduction. The user sends it: Miso never writes to their friends. */
export async function draftIntro(user: PlanUser, input: IntroInput): Promise<IntroRequest> {
  const { connections, introRequests, jobs } = schema;
  const [person] = input.connectionId ? await db.select().from(connections).where(and(eq(connections.id, input.connectionId), eq(connections.userId, user.id))) : [];
  if (input.connectionId && !person) throw notFound("We couldn't find that person in your connections");
  const name = person?.name ?? cleanPersonName(input.name ?? "");
  if (!name) throw badRequest("Who do you want to ask?");
  const [job] = input.jobId ? await db.select().from(jobs).where(and(eq(jobs.id, input.jobId), eq(jobs.companyId, input.companyId), openTo(user.id))) : [];
  const contact = input.contactId ? await visibleContact(user.id, input.contactId) : null;
  if (contact && contact.companyId !== input.companyId) throw badRequest("That contact works at another company");
  const ctx = await loadEmailContext(user.id, { companyId: input.companyId }, { jobId: job?.id, tone: "casual" });
  const worksThere = person ? companyKey(person.company) === companyKey(ctx.company.name) : false;
  const text = await generateIntroAsk(
    user,
    {
      ...ctx,
      intro: undefined,
      applied: false,
      recipient: { name, firstName: greetingName(name) ?? undefined, title: person?.position || undefined },
      facts: [
        `${name} is somebody the sender knows${person?.source === "linkedin" ? " (connected on LinkedIn)" : person?.source === "alumni" ? " (from the same college)" : ""}. ${name} ${worksThere ? "works" : "knows people"} at ${ctx.company.name}.`,
        contact ? `The sender wants to meet ${contact.name}${contact.title ? `, ${contact.title}` : ""}.` : "",
      ].filter(Boolean),
    },
    { worksThere, contact: contact ? { name: contact.name, title: contact.title } : undefined },
  );
  const [row] = await db
    .insert(introRequests)
    .values({ userId: user.id, connectionId: person?.id ?? null, connectorName: name, companyId: input.companyId, contactId: contact?.id ?? null, jobId: job?.id ?? null, text })
    .returning();
  return row;
}

/**
 * What happened with it. Only after the user says the person agreed may an email name them, so taking
 * that back also takes the name out of what gets written next.
 */
export async function updateIntro(userId: string, id: string, input: { status?: IntroRequest["status"]; text?: string }): Promise<IntroRequest> {
  const { introRequests, reminders } = schema;
  const [old] = await db.select().from(introRequests).where(and(eq(introRequests.id, id), eq(introRequests.userId, userId)));
  if (!old) throw notFound("Introduction not found");
  const [row] = await db.update(introRequests).set({ ...input, updatedAt: new Date() }).where(eq(introRequests.id, id)).returning();
  if (input.status === "asked" && old.status === "draft") await db.insert(reminders).values({ userId, text: didTheyAnswer(old.connectorName), dueAt: new Date(Date.now() + 4 * 86_400_000) });
  if (input.status === "agreed" || input.status === "declined") await closeReminder(userId, old.connectorName);
  return row;
}

const didTheyAnswer = (name: string) => `Did ${name} answer about the introduction?`;

/** They answered, or the user gave up on it: no need to ask about it in four days. */
async function closeReminder(userId: string, name: string) {
  const { reminders } = schema;
  await db.update(reminders).set({ done: true }).where(and(eq(reminders.userId, userId), eq(reminders.text, didTheyAnswer(name)), eq(reminders.done, false)));
}

/** Forget a request. An email that leaned on it no longer may. */
export async function forgetIntro(userId: string, id: string) {
  const { introRequests } = schema;
  const [gone] = await db.delete(introRequests).where(and(eq(introRequests.id, id), eq(introRequests.userId, userId))).returning();
  if (!gone) throw notFound("Introduction not found");
  await closeReminder(userId, gone.connectorName);
}

export async function removeConnections(userId: string, source?: Connection["source"]): Promise<number> {
  const { connections } = schema;
  const gone = await db.delete(connections).where(and(eq(connections.userId, userId), source ? eq(connections.source, source) : undefined)).returning({ id: connections.id });
  return gone.length;
}
