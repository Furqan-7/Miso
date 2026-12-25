import { localParts, pickTimezone } from "shared";
import { and, eq, gte, inArray, isNull, lt, lte, ne, or, sql } from "drizzle-orm";
import { db, schema } from "db";
import { isLocal, takesPayments } from "./config";
import { recheckStaleJobs } from "./ingest/jobCheck";
import { mapLimit } from "./lib/async";
import { logger } from "./lib/logger";
import { sealOldResumes } from "./lib/storage";
import { weeklyReport } from "./services/analytics";
import { searchEverywhere } from "./ingest";
import { checkPayments } from "./services/billing";
import { resumeLaunches } from "./services/campaigns";
import { dispatchDue } from "./services/dispatch";
import { writeDueFollowups } from "./services/followups";
import { gmailWatch, outlookSubscribe, ProviderError } from "./services/mail/providers";
import { markDisconnected } from "./services/mailboxes";
import { notify, notifyOnce } from "./services/notify";
import { heartbeat, heartbeats } from "./services/platform";
import { recomputeHealth } from "./services/replies";
import { ensureFollowups } from "./services/sequencer";
import { syncAll } from "./services/sync";
import { letGo, sealOldTexts } from "./services/texts";

const HOUR = 3_600_000;

/** Every recurring task the worker runs. Each is safe to call repeatedly and on two workers at once. */
export const tasks = {
  async dispatch() {
    const r = await dispatchDue();
    if (r.sent || r.failed || r.held) logger.info("dispatch", { ...r });
    return r;
  },
  /** Look for replies ourselves, so nothing depends on push notices from Google or Microsoft. */
  async sync() {
    // On a laptop nobody can tell us about new mail, so it looks more often
    const r = await syncAll(new Date(), isLocal() ? 4 : 55);
    if (r.failed) logger.warn("some mailboxes could not be read", { ...r });
    return r;
  },
  /** Plan missing follow-ups and write the ones that go out soon. */
  async followups() {
    const planned = await ensureFollowups();
    const r = await writeDueFollowups();
    if (planned || r.written || r.failed) logger.info("followups", { planned, ...r });
    return { planned, ...r };
  },
  /** Pick up campaign launches that a restart cut off. */
  async launches() {
    return { resumed: await resumeLaunches() };
  },
  async discovery() {
    const r = await searchEverywhere();
    logger.info("discovery", { inserted: r.ingest.inserted, merged: r.ingest.merged, closed: r.closed, funding: r.funding });
    if (r.failed.length && r.failed.length === Object.keys(r.report).length) throw new Error("No job source answered");
    return { ...r.ingest, note: r.failed.length ? `No answer from ${r.failed.join(", ")}` : undefined };
  },
  /** Is every job somebody cares about still open? */
  async jobChecks() {
    const r = await recheckStaleJobs();
    if (r.closed) logger.info("closed jobs found", { ...r });
    return r;
  },
  async reminders() {
    // Taken before notifying: two workers can't both remind, and one broken notice can't repeat forever
    const due = await db
      .update(schema.reminders)
      .set({ notifiedAt: new Date() })
      .where(and(eq(schema.reminders.done, false), lte(schema.reminders.dueAt, new Date()), isNull(schema.reminders.notifiedAt)))
      .returning();
    for (const r of due) {
      await notify(r.userId, { type: r.kind === "interview" ? "interview" : "reminder", title: r.kind === "interview" ? r.text : `Reminder: ${r.text}`, link: r.applicationId ? `/tracker/${r.applicationId}` : "/tracker" }).catch((e) =>
        logger.error("could not send a reminder", { reminder: r.id, error: String(e) }),
      );
    }
    return { notified: due.length };
  },
  async renewSubscriptions() {
    const soon = new Date(Date.now() + 24 * HOUR);
    const accounts = await db
      .select()
      .from(schema.emailAccounts)
      .where(and(ne(schema.emailAccounts.status, "error"), inArray(schema.emailAccounts.provider, ["gmail", "outlook"]), or(isNull(schema.emailAccounts.subscriptionExpiresAt), lte(schema.emailAccounts.subscriptionExpiresAt, soon))));
    let renewed = 0;
    await mapLimit(accounts, 5, async (a) => {
      try {
        await (a.provider === "gmail" ? gmailWatch(a) : outlookSubscribe(a));
        renewed++;
      } catch (e) {
        if (e instanceof ProviderError && e.kind === "auth") await markDisconnected(a, e.message);
        logger.warn("subscription renew failed", { account: a.id, error: String(e) });
      }
    });
    return { renewed };
  },
  async health() {
    const accounts = await db.select({ id: schema.emailAccounts.id }).from(schema.emailAccounts);
    await mapLimit(accounts, 5, (a) => recomputeHealth(a.id).catch((e) => logger.warn("health check failed", { account: a.id, error: String(e) })));
    return { accounts: accounts.length };
  },
  /** Morning digest: "N new matches for you today", at eight o'clock where the user lives. A laptop asks once a day, whenever it's open. */
  async dailyDigest(now = new Date()) {
    const rows = await db
      .select({ userId: schema.jobMatches.userId, tz: schema.profiles.timezone, n: sql<number>`count(*)::int`, best: sql<number>`max(${schema.jobMatches.score})::int` })
      .from(schema.jobMatches)
      .innerJoin(schema.jobs, eq(schema.jobMatches.jobId, schema.jobs.id))
      .leftJoin(schema.profiles, eq(schema.profiles.userId, schema.jobMatches.userId))
      .where(
        and(
          gte(schema.jobMatches.createdAt, new Date(now.getTime() - 24 * HOUR)),
          gte(schema.jobMatches.score, 60),
          eq(schema.jobMatches.status, "new"),
          eq(schema.jobMatches.eligible, true),
          isNull(schema.jobs.closedAt),
          lt(schema.jobs.scamScore, 50),
        ),
      )
      .groupBy(schema.jobMatches.userId, schema.profiles.timezone);
    const due = rows.filter((r) => isLocal() || localParts(pickTimezone(r.tz) ?? "Asia/Kolkata", now).hour === 8);
    for (const r of due) {
      await notifyOnce(r.userId, { type: "daily_digest", title: `${r.n} new job match${r.n > 1 ? "es" : ""} today`, body: `Best match scores ${r.best}/100. Open your feed to review and reach out.`, link: "/dashboard" }, isLocal() ? 6 : 20, !isLocal());
    }
    return { users: due.length };
  },
  async weeklyReports() {
    const users = await db.select({ id: schema.users.id }).from(schema.users);
    let sent = 0;
    await mapLimit(users, 5, async (u) => {
      if (await weeklyReport(u.id).catch((e) => void logger.warn("weekly report failed", { user: u.id, error: String(e) }))) sent++;
    });
    return { users: sent };
  },
  /** Online, the text of an email leaves our database a day after it was sent or read. On a laptop it's the user's own. */
  async texts(now = new Date()) {
    if (isLocal()) return { skipped: "texts stay on a laptop" };
    const r = await letGo(now);
    if (r.emails || r.replies) logger.info("texts removed", { ...r });
    return r;
  },
  /** Stripe tells us about payments. This asks for what it may have told us while we weren't listening. */
  async billing(now = new Date()) {
    if (!takesPayments()) return { skipped: "nobody pays here" };
    const r = await checkPayments(now);
    if (r.failed) throw new Error(`Stripe didn't answer for ${r.failed} of ${r.checked}`);
    return r;
  },
  /** Throw away sign-in links, one-time codes and counters nobody can use any more, and encrypt what an older version left readable. */
  async tidy(now = new Date()) {
    const dayAgo = new Date(now.getTime() - 24 * HOUR);
    await db.delete(schema.oauthStates).where(lt(schema.oauthStates.createdAt, dayAgo));
    await db.delete(schema.authTokens).where(lt(schema.authTokens.expiresAt, dayAgo));
    await db.delete(schema.rateLimits).where(lt(schema.rateLimits.resetAt, dayAgo));
    return { encrypted: (await sealOldTexts()) + (await sealOldResumes()) };
  },
};

export type TaskName = keyof typeof tasks;

/** name → repeat schedule (cron, UTC) */
export const SCHEDULE: Record<TaskName, string> = {
  dispatch: "* * * * *",
  sync: "*/5 * * * *", // each mailbox about once an hour
  followups: "*/10 * * * *",
  launches: "*/3 * * * *",
  reminders: "*/5 * * * *",
  discovery: "17 */6 * * *",
  jobChecks: "37 */2 * * *",
  renewSubscriptions: "43 */6 * * *",
  health: "11 3 * * *",
  dailyDigest: "13 * * * *",
  weeklyReports: "7 9 * * 1",
  texts: "23 * * * *",
  billing: "33 * * * *",
  tidy: "52 4 * * *",
};

/** Tasks that need no other service, for running without a separate worker. */
export const LIGHT_TASKS: Partial<Record<TaskName, number>> = { dispatch: 60_000, sync: 5 * 60_000, followups: 10 * 60_000, launches: 3 * 60_000, reminders: 5 * 60_000 };

/** No job search yet, or the last ones were missed: don't wait for the clock, or a new server shows no jobs for hours. */
export async function searchIsDue(now = new Date()): Promise<boolean> {
  const last = (await heartbeats()).discovery?.at;
  return !last || now.getTime() - Date.parse(last) > 6.5 * HOUR;
}

const running = new Set<TaskName>();

/** Run one task and leave a note that it ran, so a worker that stopped gets noticed. */
export async function runTask(name: TaskName): Promise<unknown> {
  if (running.has(name)) return { skipped: "still running" };
  running.add(name);
  try {
    const result: object = await tasks[name]();
    await heartbeat(name, true, "note" in result && typeof result.note === "string" ? result.note : undefined).catch(() => undefined);
    return result;
  } catch (e) {
    await heartbeat(name, false, e instanceof Error ? e.message : String(e)).catch(() => undefined);
    throw e;
  } finally {
    running.delete(name);
  }
}
