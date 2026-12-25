import { unsubscribeMail } from "shared";
import { and, eq, inArray, isNotNull, isNull, lt, ne, or, sql } from "drizzle-orm";
import { db, schema } from "db";
import { actingFor } from "../lib/actor";
import { mapLimit } from "../lib/async";
import { logger } from "../lib/logger";
import { fetchMessage, mailChanges, ProviderError, threadInbound, type EmailAccount, type InboundMeta } from "./mail/providers";
import { coolDown, markDisconnected } from "./mailboxes";
import { ingestInbound } from "./replies";

const HOUR = 3_600_000;
/** How far we look back again each time, for mail that shows up late. */
const OVERLAP = 2 * HOUR;
/** A very busy mailbox is read in this many goes, and the rest next time. */
const ROUNDS = 5;

/** Only mail that has to do with our emails is ever opened: same thread, an answer to one, from someone we wrote to, or "unsubscribe". */
async function relevant(account: EmailAccount, items: InboundMeta[]): Promise<InboundMeta[]> {
  const out: InboundMeta[] = [];
  for (let i = 0; i < items.length; i += 200) {
    const batch = items.slice(i, i + 200);
    const threads = [...new Set(batch.map((m) => m.threadId).filter((x): x is string => Boolean(x)))];
    const refs = [...new Set(batch.flatMap((m) => [m.inReplyTo, ...(m.references ?? [])]).filter((x): x is string => Boolean(x)))];
    const from = [...new Set(batch.map((m) => m.from))];
    const unwanted = [...new Set(batch.map((m) => unsubscribeMail(m.subject)?.id).filter((x): x is string => Boolean(x)))];
    const known = await db
      .select({ thread: schema.messages.providerThreadId, ref: schema.messages.rfcMessageId, to: schema.messages.toEmail, id: schema.messages.trackingId })
      .from(schema.messages)
      .where(
        and(
          eq(schema.messages.userId, account.userId),
          or(inArray(schema.messages.status, ["sent", "bounced"]), isNotNull(schema.messages.claimedAt)),
          or(threads.length ? inArray(schema.messages.providerThreadId, threads) : undefined, refs.length ? inArray(schema.messages.rfcMessageId, refs) : undefined, unwanted.length ? inArray(schema.messages.trackingId, unwanted) : undefined, inArray(schema.messages.toEmail, from)),
        ),
      );
    const t = new Set(known.map((k) => k.thread));
    const r = new Set(known.map((k) => k.ref));
    const a = new Set(known.map((k) => k.to));
    const u = new Set<string | undefined>(known.map((k) => k.id));
    out.push(...batch.filter((m) => !m.isReceipt && (m.isBounce || (m.threadId && t.has(m.threadId)) || [m.inReplyTo, ...(m.references ?? [])].some((x) => x && r.has(x)) || a.has(m.from) || u.has(unsubscribeMail(m.subject)?.id))));
  }
  return out;
}

/**
 * Open the messages and hand them on. One broken message is skipped, unless we have to be sure (`strict`);
 * an outage stops us, so nothing is missed.
 */
async function readAll(account: EmailAccount, items: InboundMeta[], now: Date, strict = false): Promise<number> {
  if (!items.length) return 0;
  const known = await db
    .select({ id: schema.replies.providerMessageId })
    .from(schema.replies)
    .where(and(eq(schema.replies.userId, account.userId), inArray(schema.replies.providerMessageId, items.map((m) => m.providerMessageId))));
  const seen = new Set(known.map((k) => k.id));
  let handled = 0;
  for (const meta of items.toSorted((x, y) => x.receivedAt.getTime() - y.receivedAt.getTime())) {
    if (seen.has(meta.providerMessageId)) continue;
    const full = await fetchMessage(account, meta.providerMessageId); // null = deleted in the meantime
    if (!full) continue;
    try {
      await ingestInbound(account, { ...full, labels: full.labels ?? meta.labels }, now);
      handled++;
    } catch (e) {
      if (strict || e instanceof ProviderError) throw e;
      logger.error("could not process an inbound message", { account: account.id, message: meta.providerMessageId, error: e instanceof Error ? e.stack : String(e) });
    }
  }
  return handled;
}

interface SyncResult {
  handled: number;
  /** There's more than we could read in one go. */
  more: boolean;
}

/** Read everything that arrived since the last look. Remembers its place only after all of it was handled. */
export const syncMailbox = (account: EmailAccount, now = new Date()): Promise<SyncResult> => actingFor(account.userId, () => readNew(account, now));

async function readNew(account: EmailAccount, now: Date): Promise<SyncResult> {
  const result: SyncResult = { handled: 0, more: false };
  if (account.provider === "dev") return result;
  let since = new Date(Math.max(account.lastSyncedAt ? account.lastSyncedAt.getTime() - OVERLAP : 0, now.getTime() - 30 * 24 * HOUR));
  for (let round = 0; round < ROUNDS; round++) {
    const { items, cursor, until } = await mailChanges(account, since);
    result.handled += await readAll(account, await relevant(account, items), now);
    result.more = Boolean(until);
    await db
      .update(schema.emailAccounts)
      .set({
        // More to read? Carry on exactly there, instead of jumping ahead
        lastSyncedAt: until ? new Date(Math.min(now.getTime(), until.getTime() + OVERLAP)) : now,
        syncError: null,
        // Two syncs can overlap: only ever move forward. A place in many folders can't be compared, and reading twice does no harm
        ...(!cursor ? {} : account.provider === "imap" ? { syncCursor: cursor } : { syncCursor: sql`case when ${schema.emailAccounts.syncCursor} is null or ${schema.emailAccounts.syncCursor}::numeric < ${cursor}::numeric then ${cursor} else ${schema.emailAccounts.syncCursor} end` }),
      })
      .where(eq(schema.emailAccounts.id, account.id));
    if (!until || until <= since) break;
    since = until;
  }
  return result;
}

/** Do something with the mailbox, and turn a failure into something the user can act on. Null = it didn't work. */
async function attempt<T>(account: EmailAccount, now: Date, work: () => Promise<T>): Promise<T | null> {
  try {
    return await work();
  } catch (e) {
    const message = e instanceof Error ? e.message : String(e);
    if (e instanceof ProviderError && e.kind === "auth") await markDisconnected(account, message);
    else if (e instanceof ProviderError && e.kind === "rate_limited") await coolDown(account, now, e.retryAfterSeconds);
    await db.update(schema.emailAccounts).set({ syncError: message.slice(0, 500) }).where(eq(schema.emailAccounts.id, account.id));
    logger.warn("could not read a mailbox", { account: account.id, error: message });
    return null;
  }
}

/** Sync without ever throwing. False = it didn't work, and the mailbox says why. */
export const trySync = async (account: EmailAccount, now = new Date()): Promise<boolean> => (await attempt(account, now, () => syncMailbox(account, now))) !== null;

/** Every mailbox that wasn't read in the last hour. Works without push notifications, and backs them up. */
export async function syncAll(now = new Date(), maxAgeMinutes = 55): Promise<{ mailboxes: number; failed: number }> {
  const accounts = await db
    .select()
    .from(schema.emailAccounts)
    .where(
      and(
        ne(schema.emailAccounts.provider, "dev"),
        ne(schema.emailAccounts.status, "error"),
        or(isNull(schema.emailAccounts.lastSyncedAt), lt(schema.emailAccounts.lastSyncedAt, new Date(now.getTime() - maxAgeMinutes * 60_000))),
        or(isNull(schema.emailAccounts.cooldownUntil), lt(schema.emailAccounts.cooldownUntil, now)),
      ),
    );
  const ok = await mapLimit(accounts, 5, (a) => trySync(a, now));
  return { mailboxes: accounts.length, failed: ok.filter((x) => !x).length };
}

/**
 * Before an automatic email goes to somebody we've written to before: read what's new, so it never crosses
 * an answer we haven't seen. In every mailbox they heard from, because they may have answered another email
 * of ours or started a new conversation. False = we couldn't look, so this isn't the moment to write.
 */
export async function caughtUp(m: Pick<typeof schema.messages.$inferSelect, "userId" | "toEmail" | "emailAccountId" | "providerThreadId">, now = new Date()): Promise<boolean> {
  const wrote = db
    .select({ id: schema.messages.emailAccountId })
    .from(schema.messages)
    .where(and(eq(schema.messages.userId, m.userId), eq(schema.messages.toEmail, m.toEmail.toLowerCase()), isNotNull(schema.messages.emailAccountId), inArray(schema.messages.status, ["sending", "sent", "bounced"])));
  const boxes = await db
    .select()
    .from(schema.emailAccounts)
    .where(and(ne(schema.emailAccounts.provider, "dev"), inArray(schema.emailAccounts.id, wrote)));
  for (const box of boxes) {
    const own = box.id === m.emailAccountId;
    if (box.status === "error") {
      if (own) return false;
      continue; // no way in until the user connects it again, and they know
    }
    if (box.cooldownUntil && box.cooldownUntil > now) return false;
    const read = await attempt(box, now, () => syncMailbox(box, now));
    if (!read || read.more) return false;
    // Once more in the conversation itself, in case something there couldn't be read before
    const thread = own ? m.providerThreadId : null;
    if (thread && (await attempt(box, now, () => actingFor(m.userId, async () => readAll(box, (await threadInbound(box, thread)).filter((x) => !x.isReceipt), now, true)))) === null) return false;
  }
  return true;
}
