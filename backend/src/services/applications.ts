import { and, desc, eq, isNull } from "drizzle-orm";
import { db, schema } from "db";

export type Application = typeof schema.applications.$inferSelect;
export type Stage = Application["stage"];
/** The normal connection or an open transaction. */
export type Conn = typeof db | Parameters<Parameters<typeof db.transaction>[0]>[0];

export interface ApplicationInput {
  userId: string;
  companyId: string;
  jobId?: string | null;
  contactId?: string | null;
  campaignId?: string | null;
  source?: "auto" | "manual";
  roleTitle?: string | null;
  stage?: Stage;
  appliedVia?: string | null;
  appliedAt?: Date | null;
}

async function findApplication(q: Conn, i: ApplicationInput): Promise<Application | undefined> {
  const mine = and(eq(schema.applications.userId, i.userId), eq(schema.applications.companyId, i.companyId));
  if (i.jobId) return (await q.select().from(schema.applications).where(and(mine, eq(schema.applications.jobId, i.jobId))).limit(1))[0];
  // Two roles at one company are two applications. Without a role, use the one we already have there.
  const role = i.roleTitle ? eq(schema.applications.roleTitle, i.roleTitle) : undefined;
  const rows = await q.select().from(schema.applications).where(and(mine, isNull(schema.applications.jobId), role)).orderBy(desc(schema.applications.updatedAt));
  return rows.find((a) => i.contactId && a.contactId === i.contactId) ?? rows[0];
}

/** One application per person and role, however many clicks or background jobs ask for it. */
export async function upsertApplication(input: ApplicationInput, q: Conn = db): Promise<Application> {
  for (let attempt = 0; ; attempt++) {
    const existing = await findApplication(q, input);
    if (existing) {
      const patch: Partial<typeof schema.applications.$inferInsert> = {};
      if (input.contactId && !existing.contactId) patch.contactId = input.contactId;
      if (input.campaignId && !existing.campaignId) patch.campaignId = input.campaignId;
      if (input.appliedVia && !existing.appliedVia) patch.appliedVia = input.appliedVia;
      if (input.appliedAt && !existing.appliedAt) patch.appliedAt = input.appliedAt;
      if (!Object.keys(patch).length) return existing;
      const [row] = await q.update(schema.applications).set({ ...patch, updatedAt: new Date() }).where(eq(schema.applications.id, existing.id)).returning();
      return row;
    }
    const [row] = await q
      .insert(schema.applications)
      .values({
        userId: input.userId,
        companyId: input.companyId,
        jobId: input.jobId ?? null,
        contactId: input.contactId ?? null,
        campaignId: input.campaignId ?? null,
        source: input.source ?? "auto",
        roleTitle: input.roleTitle ?? null,
        stage: input.stage ?? "found",
        appliedVia: input.appliedVia ?? null,
        appliedAt: input.appliedAt ?? null,
      })
      .onConflictDoNothing()
      .returning();
    if (row) {
      await logEvent(row.id, "created", { source: row.source, stage: row.stage }, q);
      return row;
    }
    // Somebody else created it in the same moment: pick theirs up
    if (attempt > 2) throw new Error("could not create the application");
  }
}

export async function logEvent(applicationId: string, type: string, payload: Record<string, unknown> = {}, q: Conn = db) {
  await q.insert(schema.applicationEvents).values({ applicationId, type, payload });
}

const STAGE_ORDER: Stage[] = ["found", "emailed", "replied", "interview", "offer", "rejected"];
/** Move forward only (a late "sent" event must not drag an interview back to "emailed"). */
export async function advanceStage(applicationId: string, stage: Stage, reason: string, q: Conn = db): Promise<boolean> {
  const [app] = await q.select().from(schema.applications).where(eq(schema.applications.id, applicationId));
  if (!app || app.stage === "rejected" || app.stage === "offer") return false;
  if (STAGE_ORDER.indexOf(stage) <= STAGE_ORDER.indexOf(app.stage) && stage !== "rejected") return false;
  const moved = await q
    .update(schema.applications)
    .set({ stage, updatedAt: new Date() })
    .where(and(eq(schema.applications.id, applicationId), eq(schema.applications.stage, app.stage)))
    .returning({ id: schema.applications.id });
  if (moved.length) await logEvent(applicationId, "stage_changed", { from: app.stage, to: stage, reason }, q);
  return moved.length > 0;
}
