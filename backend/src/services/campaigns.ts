import { contactPriority, OPEN_MESSAGE_STATUSES, planAllows, type Tone } from "shared";
import { and, desc, eq, gte, ilike, inArray, isNull, lt, ne, or, sql } from "drizzle-orm";
import { db, schema } from "db";
import type { LaunchProgress } from "db/schema";
import { config } from "../config";
import { needsCheck, recheckJob } from "../ingest/jobCheck";
import { actingFor } from "../lib/actor";
import { conflict, forbidden, HttpError, notFound } from "../lib/errors";
import { logger } from "../lib/logger";
import type { Company } from "./companies";
import { contactsFor, isVerified, type Contact } from "./contacts";
import { autopilotOf, recipientBusy } from "./gate";
import { openTo } from "./jobs";
import { notify } from "./notify";
import { findPeople } from "./people";
import { applyCampaignMode, autopilotApprove, draftEmail, ownAccount, replanFollowups } from "./sequencer";
import { isSuppressed } from "./suppression";

type User = typeof schema.users.$inferSelect;
export type Campaign = typeof schema.campaigns.$inferSelect;
export type LaunchOptions = NonNullable<LaunchProgress["options"]>;

/** A launch that hasn't given a sign of life for this long has died with its process. */
const DEAD_AFTER = 2 * 60_000;
const MAX_RESTARTS = 3;

export async function ownCampaign(userId: string, id: string): Promise<Campaign> {
  const [c] = await db.select().from(schema.campaigns).where(and(eq(schema.campaigns.id, id), eq(schema.campaigns.userId, userId)));
  if (!c) throw notFound("Campaign not found");
  return c;
}

/** Autopilot needs the right plan, and a track record of emails that didn't need fixing. */
export async function assertMode(user: User, mode?: Campaign["mode"]) {
  if (mode !== "autopilot") return;
  if (!planAllows(user.plan, "autopilot")) throw forbidden("Autopilot is a Pro feature. Switch the campaign to approval mode or upgrade.");
  const a = await autopilotOf(user.id);
  if (!a.unlocked) throw forbidden(a.message);
}

/** Change a campaign, and everything that's already waiting because of it. */
export async function updateCampaign(user: User, id: string, patch: Partial<typeof schema.campaigns.$inferInsert>): Promise<Campaign> {
  const before = await ownCampaign(user.id, id);
  await assertMode(user, patch.mode);
  if (patch.emailAccountId) await ownAccount(user.id, patch.emailAccountId);
  if (!Object.keys(patch).length) return before;
  const [c] = await db.update(schema.campaigns).set(patch).where(eq(schema.campaigns.id, before.id)).returning();
  if (patch.emailAccountId && patch.emailAccountId !== before.emailAccountId) {
    // First emails move to the new mailbox. Follow-ups stay where their conversation is
    await db
      .update(schema.messages)
      .set({ emailAccountId: patch.emailAccountId })
      .where(and(eq(schema.messages.campaignId, c.id), eq(schema.messages.kind, "cold"), inArray(schema.messages.status, [...OPEN_MESSAGE_STATUSES])));
  }
  if (c.mode !== before.mode) await applyCampaignMode(c);
  if (patch.sequence) await replanFollowups(c);
  return c;
}

export async function deleteCampaign(user: User, id: string): Promise<{ cancelled: number }> {
  const c = await ownCampaign(user.id, id);
  return db.transaction(async (tx) => {
    const gone = await tx
      .update(schema.messages)
      .set({ status: "cancelled", error: "campaign deleted", holdReasons: [] })
      .where(and(eq(schema.messages.campaignId, c.id), inArray(schema.messages.status, [...OPEN_MESSAGE_STATUSES])))
      .returning({ id: schema.messages.id });
    await tx.delete(schema.campaigns).where(eq(schema.campaigns.id, c.id));
    return { cancelled: gone.length };
  });
}

/** Which jobs this campaign is about, best match first. */
export async function campaignTargets(user: User, campaign: Pick<Campaign, "filters">) {
  const f = campaign.filters;
  const columns = { job: schema.jobs, match: schema.jobMatches, company: schema.companies };
  if (f.jobIds?.length) {
    // Picked by hand: the user's choice counts more than our score
    return db
      .select(columns)
      .from(schema.jobs)
      .leftJoin(schema.jobMatches, and(eq(schema.jobMatches.jobId, schema.jobs.id), eq(schema.jobMatches.userId, user.id)))
      .innerJoin(schema.companies, eq(schema.jobs.companyId, schema.companies.id))
      .where(and(inArray(schema.jobs.id, f.jobIds), openTo(user.id)))
      .orderBy(sql`${schema.jobMatches.score} desc nulls last`);
  }
  const conds = [
    eq(schema.jobMatches.userId, user.id),
    eq(schema.jobMatches.eligible, true),
    gte(schema.jobMatches.score, f.minScore ?? 60),
    ne(schema.jobMatches.status, "dismissed"),
    sql`${schema.jobs.scamScore} < 50`,
    isNull(schema.jobs.closedAt),
  ];
  if (f.query) {
    const like = `%${f.query.replace(/[\\%_]/g, "\\$&")}%`;
    conds.push(or(ilike(schema.jobs.title, like), ilike(schema.jobs.description, like))!);
  }
  if (f.remoteOnly) conds.push(eq(schema.jobs.remote, true));
  if (f.sources?.length) conds.push(inArray(schema.jobs.source, f.sources));
  if (f.companySizes?.length) conds.push(inArray(schema.companies.size, f.companySizes as ("startup" | "scaleup" | "mnc")[]));
  return db
    .select(columns)
    .from(schema.jobMatches)
    .innerJoin(schema.jobs, eq(schema.jobMatches.jobId, schema.jobs.id))
    .innerJoin(schema.companies, eq(schema.jobs.companyId, schema.companies.id))
    .where(and(...conds))
    .orderBy(desc(schema.jobMatches.score))
    .limit(200);
}

const countCompanies = (targets: { company: Company }[]) => new Set(targets.map((t) => t.company.id)).size;

/**
 * Check that this campaign may launch, and take it: a second click finds it running. The work itself
 * (finding people, writing emails) happens in `runLaunch`, after the request has been answered.
 */
export async function startLaunch(user: User, campaignId: string, opts: LaunchOptions = {}): Promise<Campaign> {
  const campaign = await ownCampaign(user.id, campaignId);
  await assertMode(user, campaign.mode);
  const targets = await campaignTargets(user, campaign);
  const bulk = targets.length > 10 || !campaign.filters.jobIds?.length;
  if (bulk && !planAllows(user.plan, "bulkCampaigns")) throw forbidden("Bulk campaigns are a Pro feature. Pick specific jobs or upgrade.");
  const now = new Date();
  const [c] = await db
    .update(schema.campaigns)
    .set({ status: "active", launchStatus: "running", launchedAt: now, launchHeartbeatAt: now, launchProgress: { done: 0, total: countCompanies(targets), created: 0, skipped: [], options: opts } })
    .where(and(eq(schema.campaigns.id, campaign.id), or(ne(schema.campaigns.launchStatus, "running"), isNull(schema.campaigns.launchHeartbeatAt), lt(schema.campaigns.launchHeartbeatAt, new Date(now.getTime() - DEAD_AFTER)))))
    .returning();
  if (!c) throw conflict("This campaign is being prepared right now.");
  return c;
}

/** Statuses that mean somebody at this company already has, or will get, an email. */
const CONTACTED = ["planned", "pending_approval", "held", "scheduled", "sending", "sent"] as const;

async function alreadyContacted(userId: string, companyId: string): Promise<boolean> {
  const [m] = await db
    .select({ id: schema.messages.id })
    .from(schema.messages)
    .innerJoin(schema.applications, eq(schema.messages.applicationId, schema.applications.id))
    .where(and(eq(schema.applications.userId, userId), eq(schema.applications.companyId, companyId), inArray(schema.messages.status, [...CONTACTED])))
    .limit(1);
  return Boolean(m);
}

/** The best person to write to: an address we're sure of first, then who decides about hiring. */
async function pickContact(user: User, company: Company, opts: LaunchOptions): Promise<{ contact: Contact } | { reason: string }> {
  const usable = (list: Contact[]) => list.filter((p) => p.email && p.emailStatus !== "invalid" && !p.leftAt);
  let people = usable(await contactsFor(user.id, company.id));
  if (!people.length && opts.findMissingContacts !== false && company.domain && !config.OFFLINE) {
    try {
      await findPeople(company, user);
    } catch (e) {
      if (!(e instanceof HttpError)) logger.warn("people finder failed during a launch", { company: company.name, error: String(e) });
    }
    people = usable(await contactsFor(user.id, company.id)); // also what it saved before it stopped
  }
  people.sort((a, b) => Number(isVerified(b)) - Number(isVerified(a)) || contactPriority(a.role, company.size) - contactPriority(b.role, company.size) || b.emailConfidence - a.emailConfidence);
  let reason = "no verified contact";
  for (const contact of people) {
    if (await isSuppressed(user.id, contact.email!)) reason = "on your do-not-contact list";
    else if (await recipientBusy(user.id, contact.email!, new Date())) reason = "heard from other Miso users this week";
    else return { contact };
  }
  return { reason };
}

/**
 * Turn a campaign into drafted emails: one per company, to the best person we can find. Autopilot
 * queues the ones that pass every check; the rest wait for the user. Safe to run again after a crash.
 */
export const runLaunch = (campaign: Campaign): Promise<Campaign> => actingFor(campaign.userId, () => launch(campaign));

async function launch(campaign: Campaign): Promise<Campaign> {
  const [user] = await db.select().from(schema.users).where(eq(schema.users.id, campaign.userId));
  const p: LaunchProgress = { ...campaign.launchProgress };
  const opts = p.options ?? {};
  const max = opts.maxCompanies ?? (user.plan === "free" ? 10 : 50);
  const running = and(eq(schema.campaigns.id, campaign.id), eq(schema.campaigns.launchStatus, "running"));
  const save = async (patch: Partial<Campaign> = {}) => (await db.update(schema.campaigns).set({ launchHeartbeatAt: new Date(), launchProgress: p, ...patch }).where(running).returning())[0] as Campaign | undefined;
  // One company can take minutes (people finder, AI): keep saying we're alive
  const pulse = setInterval(() => void db.update(schema.campaigns).set({ launchHeartbeatAt: new Date() }).where(running).catch(() => undefined), 30_000);
  pulse.unref();
  try {
    const targets = await campaignTargets(user, campaign);
    p.total = countCompanies(targets);
    const before = await db
      .select({ companyId: schema.applications.companyId })
      .from(schema.messages)
      .innerJoin(schema.applications, eq(schema.messages.applicationId, schema.applications.id))
      .where(and(eq(schema.messages.campaignId, campaign.id), eq(schema.messages.kind, "cold"), gte(schema.messages.createdAt, campaign.launchedAt ?? campaign.createdAt)));
    p.created = before.length;
    const done = new Set(before.map((b) => b.companyId)); // finished before a restart
    const skippedBefore = new Set(p.skipped.map((s) => s.company));
    const closed = new Map<string, string>();
    for (const { job, company } of targets) {
      if (p.created >= max) break;
      if (done.has(company.id) || skippedBefore.has(company.name)) continue;
      p.now = company.name;
      const c = await save();
      if (!c) return campaign; // deleted
      if (c.status === "paused") {
        p.error = "Stopped, because you paused the campaign.";
        break;
      }
      const skip = (reason: string) => p.skipped.push({ company: company.name, reason });
      try {
        if (job.closedAt || (needsCheck(job) && (await recheckJob(job)) === "closed")) {
          closed.set(company.id, company.name); // they may have another opening on the list
          continue;
        }
        closed.delete(company.id);
        done.add(company.id);
        if (await alreadyContacted(user.id, company.id)) skip("already contacted");
        else {
          const pick = await pickContact(user, company, opts);
          if ("reason" in pick) skip(pick.reason);
          else {
            const m = await draftEmail(user, {
              contactId: pick.contact.id,
              jobId: job.isHiringPost ? null : job.id,
              tone: c.tone as Tone,
              campaignId: c.id,
              variant: c.abTest && planAllows(user.plan, "abTesting") ? (p.created % 2 === 0 ? "A" : "B") : null,
              emailAccountId: c.emailAccountId,
            });
            if (c.mode === "autopilot") await autopilotApprove(m);
            p.created++;
          }
        }
      } catch (e) {
        if (e instanceof HttpError && e.status === 402) {
          p.error = e.message; // the plan's drafts are used up: the rest would fail too
          break;
        }
        if (!(e instanceof HttpError)) logger.error("a company failed during a launch", { campaign: campaign.id, company: company.name, error: e instanceof Error ? e.stack : String(e) });
        skip(e instanceof HttpError ? e.message : "something went wrong on our side");
      }
      p.done = Math.min(p.total, done.size + skippedBefore.size);
    }
    for (const name of closed.values()) p.skipped.push({ company: name, reason: "job closed" });
    p.done = p.total;
    delete p.now;
    const finished = await save({ launchStatus: "done" });
    if (!finished) return campaign;
    await notify(user.id, { type: "campaign", title: `"${finished.name}" is ready: ${p.created} ${p.created === 1 ? "email" : "emails"} written`, body: p.error ?? (finished.mode === "autopilot" ? "The ones that passed every check are queued. The rest wait for your OK." : "Read them and approve the ones you like."), link: `/campaigns/${finished.id}` });
    return finished;
  } finally {
    clearInterval(pulse);
  }
}

/** Pick up launches whose process died halfway. */
export async function resumeLaunches(now = new Date()): Promise<number> {
  const dead = and(eq(schema.campaigns.launchStatus, "running"), or(isNull(schema.campaigns.launchHeartbeatAt), lt(schema.campaigns.launchHeartbeatAt, new Date(now.getTime() - DEAD_AFTER))));
  const rows = await db.select({ id: schema.campaigns.id }).from(schema.campaigns).where(dead);
  let n = 0;
  for (const { id } of rows) {
    const [c] = await db.update(schema.campaigns).set({ launchHeartbeatAt: new Date() }).where(and(eq(schema.campaigns.id, id), dead)).returning();
    if (!c) continue; // another worker took it
    const restarts = (c.launchProgress.restarts ?? 0) + 1;
    if (restarts > MAX_RESTARTS) {
      await db.update(schema.campaigns).set({ launchStatus: "failed", launchProgress: { ...c.launchProgress, error: "We couldn't finish preparing this campaign. Launch it again to continue." } }).where(eq(schema.campaigns.id, id));
      continue;
    }
    await runLaunch({ ...c, launchProgress: { ...c.launchProgress, restarts } }).catch((e) => logger.error("a restarted launch failed", { campaign: id, error: String(e) }));
    n++;
  }
  return n;
}
