import { and, eq, isNull, or, sql } from "drizzle-orm";
import { db, schema } from "db";
import { notFound } from "../lib/errors";

export type Job = typeof schema.jobs.$inferSelect;

/** Jobs this user may see: what we read ourselves, and what they added. What somebody else typed in stays with them. */
export const openTo = (userId: string) => or(isNull(schema.jobs.addedByUserId), eq(schema.jobs.addedByUserId, userId))!;

/** Jobs that one of these sources has, also when we show them with a link from elsewhere. */
export const foundOn = (sources: string[]) => sql`exists (select 1 from jsonb_array_elements(${schema.jobs.sources}) s where s->>'source' in ${sources})`;

/** One of those jobs. Anybody else's doesn't exist, as far as this user can tell. */
export async function jobFor(userId: string, jobId: string): Promise<Job> {
  const [job] = await db.select().from(schema.jobs).where(and(eq(schema.jobs.id, jobId), openTo(userId)));
  if (!job) throw notFound("Job not found");
  return job;
}
