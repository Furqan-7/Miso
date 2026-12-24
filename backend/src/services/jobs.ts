import { and, eq, isNull, or } from "drizzle-orm";
import { db, schema } from "db";
import { notFound } from "../lib/errors";

export type Job = typeof schema.jobs.$inferSelect;

/** Jobs this user may see: what we read ourselves, and what they added. What somebody else typed in stays with them. */
export const openTo = (userId: string) => or(isNull(schema.jobs.addedByUserId), eq(schema.jobs.addedByUserId, userId))!;

/** One of those jobs. Anybody else's doesn't exist, as far as this user can tell. */
export async function jobFor(userId: string, jobId: string): Promise<Job> {
  const [job] = await db.select().from(schema.jobs).where(and(eq(schema.jobs.id, jobId), openTo(userId)));
  if (!job) throw notFound("Job not found");
  return job;
}
