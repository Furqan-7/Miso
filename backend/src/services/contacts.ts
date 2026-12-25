import { OPEN_MESSAGE_STATUSES, classifyTitle, possessive } from "shared";
import { and, eq, gt, inArray, isNull, or } from "drizzle-orm";
import { db, schema } from "db";
import { conflict, notFound } from "../lib/errors";
import type { Conn } from "./applications";

export type Contact = typeof schema.contacts.$inferSelect;

/** Contacts found on public pages are shared; ones a user typed in are theirs alone. */
export const visibleTo = (userId: string) => or(isNull(schema.contacts.ownerUserId), eq(schema.contacts.ownerUserId, userId))!;

/** The user's own version of a person hides the shared one with the same name. */
export function ownFirst(rows: Contact[]): Contact[] {
  const key = (c: Contact) => `${c.companyId}|${c.name.trim().toLowerCase()}`;
  const own = new Set(rows.filter((c) => c.ownerUserId).map(key));
  return rows.filter((c) => c.ownerUserId || !own.has(key(c)));
}

export async function contactsFor(userId: string, companyId: string, q: Conn = db): Promise<Contact[]> {
  return ownFirst(await q.select().from(schema.contacts).where(and(eq(schema.contacts.companyId, companyId), visibleTo(userId))));
}

export async function visibleContact(userId: string, contactId: string, q: Conn = db): Promise<Contact> {
  const [c] = await q.select().from(schema.contacts).where(and(eq(schema.contacts.id, contactId), visibleTo(userId)));
  if (!c) throw notFound("Contact not found");
  return c;
}

/** Confirmed by the mail server, or printed on the company's own site or job post. */
export const isVerified = (c: Pick<Contact, "emailStatus" | "emailSource">) => c.emailStatus === "valid" || (c.emailSource === "published" && c.emailStatus !== "invalid");

export interface ContactEdits {
  email?: string;
  title?: string;
  college?: string;
  linkedinUrl?: string;
  twitterUrl?: string;
  githubUrl?: string;
}

/**
 * Correct somebody's details. A person found on a public page is shared, so the user gets a copy of their
 * own and everybody else keeps what they had. A new address goes on the emails that haven't been sent;
 * those need a fresh yes, because the old one was for another address.
 */
export async function editContact(userId: string, contactId: string, edits: ContactEdits): Promise<{ contact: Contact; toApprove: number }> {
  return db.transaction(async (tx) => {
    const seen = await visibleContact(userId, contactId, tx);
    const email = edits.email?.trim().toLowerCase();
    const moved = email !== undefined && email !== seen.email?.toLowerCase();
    const set = {
      ...edits,
      ...(edits.title !== undefined ? { role: classifyTitle(edits.title) } : {}),
      ...(moved ? { email, emailStatus: "unknown", emailConfidence: 50, emailSource: "user" as const, emailCandidates: [], verifiedAt: null, leftAt: null } : { email: seen.email }),
    };
    let contact: Contact;
    if (seen.ownerUserId) {
      [contact] = await tx.update(schema.contacts).set(set).where(eq(schema.contacts.id, seen.id)).returning();
    } else {
      const { id: _, createdAt: __, ...copy } = seen;
      const [made] = await tx.insert(schema.contacts).values({ ...copy, ...set, ownerUserId: userId, createdByUserId: userId }).onConflictDoNothing().returning();
      if (!made) throw conflict("You already have your own version of this contact. Edit that one instead.");
      contact = made;
      for (const t of [schema.messages, schema.applications, schema.introRequests]) await tx.update(t).set({ contactId: made.id }).where(and(eq(t.userId, userId), eq(t.contactId, seen.id)));
    }
    if (!moved) return { contact, toApprove: 0 };
    const waiting = and(eq(schema.messages.userId, userId), eq(schema.messages.contactId, contact.id), inArray(schema.messages.status, [...OPEN_MESSAGE_STATUSES]));
    // A follow-up continues a conversation the new address never saw
    await tx.update(schema.messages).set({ status: "cancelled", error: `${possessive(contact.name)} address changed`, holdReasons: [] }).where(and(waiting, gt(schema.messages.step, 0), eq(schema.messages.kind, "followup")));
    const changed = await tx.update(schema.messages).set({ toEmail: email, status: "pending_approval", approvedAt: null, approvedBy: null, confirmed: [], holdReasons: [] }).where(and(waiting, eq(schema.messages.kind, "cold"))).returning({ id: schema.messages.id });
    return { contact, toApprove: changed.length };
  });
}
