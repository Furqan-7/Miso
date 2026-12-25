import { and, desc, eq, getTableColumns, inArray, is, isNotNull, isNull, lt, notInArray, or, sql, type SQL } from "drizzle-orm";
import { PgCustomColumn, PgTable, type PgColumn } from "drizzle-orm/pg-core";
import { db, schema } from "db";
import { seal, SEALED, unseal } from "db/secret";
import { mapLimit } from "../lib/async";
import { logger } from "../lib/logger";
import { fetchMessage, ProviderError, type EmailAccount } from "./mail/providers";
import { merge, read } from "./platform";

/**
 * Online, the text of an email belongs in the person's own mailbox and not with us. We keep it while there's
 * work to do with it, until a day after it was sent or read. After that it's fetched from the mailbox whenever
 * somebody needs it. On a laptop the database is their own, so texts stay.
 */
const DAY = 86_400_000;
/** For an answer nobody opened, and for the answer we suggest. */
const WAITING_DAYS = 30;

/** Removes the texts whose time is up. Subject, addresses, dates and our one-line summary stay. */
export async function letGo(now = new Date()): Promise<{ emails: number; replies: number; suggestions: number }> {
  const { messages, replies, emailAccounts } = schema;
  const dayAgo = new Date(now.getTime() - DAY);
  const monthAgo = new Date(now.getTime() - WAITING_DAYS * DAY);
  // There's no mailbox behind a practice one, so nothing could be fetched again
  const practice = db.select({ id: emailAccounts.id }).from(emailAccounts).where(eq(emailAccounts.provider, "dev"));
  const real = (box: PgColumn) => or(isNull(box), notInArray(box, practice));
  const emails = await db
    .update(messages)
    .set({ body: "", evidence: [], spamHits: [], holdReasons: [], textGoneAt: now })
    .where(
      and(
        isNull(messages.textGoneAt),
        real(messages.emailAccountId),
        or(and(inArray(messages.status, ["sent", "bounced"]), lt(sql`coalesce(${messages.sentAt}, ${messages.createdAt})`, dayAgo)), and(eq(messages.status, "cancelled"), lt(messages.createdAt, dayAgo))),
      ),
    );
  const answers = await db
    .update(replies)
    .set({ body: "", textGoneAt: now })
    .where(and(isNull(replies.textGoneAt), real(replies.emailAccountId), or(lt(replies.readAt, dayAgo), lt(replies.createdAt, monthAgo))));
  const suggestions = await db
    .update(replies)
    .set({ suggestedReply: null })
    .where(and(isNotNull(replies.suggestedReply), real(replies.emailAccountId), or(eq(replies.handled, true), lt(replies.createdAt, monthAgo))));
  return { emails: emails.rowCount ?? 0, replies: answers.rowCount ?? 0, suggestions: suggestions.rowCount ?? 0 };
}

/** A stored email or answer, as far as its text goes. */
interface Kept {
  body: string;
  textGoneAt: Date | null;
  emailAccountId: string | null;
  providerMessageId: string | null;
}
/** Why there's no text, in words for the person. `later`: it's worth asking again. */
export interface NoText {
  note: string;
  later: boolean;
}

/** What was fetched a moment ago. Only in memory, and only for ten minutes. */
const fetched = new Map<string, string>();
const REMEMBER_MS = 10 * 60_000;
function remember(key: string, text: string) {
  if (fetched.size >= 500) fetched.delete(fetched.keys().next().value!);
  fetched.set(key, text);
  setTimeout(() => fetched.delete(key), REMEMBER_MS).unref();
}

async function fetchText(r: Kept, account: EmailAccount | undefined): Promise<string | NoText> {
  if (!r.providerMessageId) return { note: "This one never left, and we've deleted its text.", later: false };
  if (!account) return { note: "The text is in a mailbox that isn't connected any more.", later: false };
  const disconnected = { note: `The text is in your mailbox. Connect ${account.email} again to see it here.`, later: false };
  if (account.status === "error") return disconnected;
  const key = `${account.id}:${r.providerMessageId}`;
  const known = fetched.get(key);
  if (known !== undefined) return known;
  try {
    const found = await fetchMessage(account, r.providerMessageId);
    if (!found) return { note: "It's no longer in your mailbox, so we can't show the text any more.", later: false };
    const text = found.body.replace(/\r\n?/g, "\n").trimEnd();
    remember(key, text);
    return text;
  } catch (e) {
    if (e instanceof ProviderError && e.kind === "auth") return disconnected;
    logger.warn("could not fetch a text", { account: account.id, error: e instanceof Error ? e.message : String(e) });
    return { note: "The text is in your mailbox, which didn't answer just now. Try again in a minute.", later: true };
  }
}

/** The texts of these emails or answers: ours while we have them, otherwise from the mailbox. */
export async function textsOf(rows: Kept[]): Promise<(string | NoText)[]> {
  const gone = (r: Kept) => r.textGoneAt !== null && !r.body;
  const boxes = [...new Set(rows.filter(gone).flatMap((r) => r.emailAccountId ?? []))];
  const accounts = boxes.length ? await db.select().from(schema.emailAccounts).where(inArray(schema.emailAccounts.id, boxes)) : [];
  return mapLimit(rows, 5, async (r) => (gone(r) ? fetchText(r, accounts.find((a) => a.id === r.emailAccountId)) : r.body));
}

export type WithText<T> = T & { /** Why there's no text to show. */ textNote: string | null };
/** The same rows with their text, or with a sentence that says why it isn't there. */
export async function withText<T extends Kept>(rows: T[]): Promise<WithText<T>[]> {
  const texts = await textsOf(rows);
  return rows.map((r, i) => {
    const text = texts[i];
    return typeof text === "string" ? { ...r, body: text, textNote: null } : { ...r, textNote: text.note };
  });
}

/** Answers on their way to the user's screen, newest first. From now on they count as read. */
export async function openReplies(which: SQL | undefined): Promise<WithText<typeof schema.replies.$inferSelect>[]> {
  const { replies } = schema;
  await db.update(replies).set({ readAt: new Date() }).where(and(which, isNull(replies.readAt)));
  return withText(await db.select().from(replies).where(which).orderBy(desc(replies.receivedAt)));
}

// ---------------------------------------------------------------- Encryption
/** Texts from before they were encrypted, in every column that's encrypted now. */
export async function sealOldTexts(): Promise<number> {
  let done = 0;
  for (const table of Object.values(schema)) {
    if (!is(table, PgTable)) continue;
    const columns = Object.entries(getTableColumns(table) as Record<string, PgColumn>);
    const id = columns.find(([, c]) => c.primary)?.[1];
    for (const [name, column] of columns) {
      if (!id || !is(column, PgCustomColumn)) continue;
      const plain: SQL = column.getSQLType() === "jsonb" ? sql`jsonb_typeof(${column}) <> 'string' and ${column} not in ('[]'::jsonb, '{}'::jsonb)` : sql`${column} <> '' and ${column} not like ${`${SEALED}%`}`;
      for (;;) {
        const rows = await db.select({ id, value: column }).from(table).where(plain).limit(200);
        // Still plain? A row that was written in the meantime is encrypted already, and newer
        for (const r of rows) await db.update(table).set({ [name]: r.value }).where(and(eq(id, r.id), plain));
        done += rows.length;
        if (rows.length < 200) break;
      }
    }
  }
  return done;
}

/** A database can only be read with the key it was written with. Better to say so at the start than on every page. */
export async function checkKey(): Promise<void> {
  const { check } = await read<{ check: string }>("secret");
  if (!check) return merge("secret", { check: seal("miso") });
  try {
    unseal(check);
  } catch {
    throw new Error("ENCRYPTION_KEY isn't the one this database was written with. Put the old one back: without it nobody can read the emails, resumes and mailbox keys in it.");
  }
}
