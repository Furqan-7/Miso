import { searchWords } from "shared";
import { and, eq, isNull, ne, or, sql, type SQL } from "drizzle-orm";
import { db, schema } from "db";
import { notFound } from "../lib/errors";

export type Job = typeof schema.jobs.$inferSelect;

/** Jobs this user may see: what we read ourselves, and what they added. What somebody else typed in stays with them. */
export const openTo = (userId: string) => or(isNull(schema.jobs.addedByUserId), eq(schema.jobs.addedByUserId, userId))!;

/** Jobs that one of these sources has, also when we show them with a link from elsewhere. */
export const foundOn = (sources: string[]) => sql`exists (select 1 from jsonb_array_elements(${schema.jobs.sources}) s where s->>'source' in ${sources})`;

/**
 * Jobs that have every word of this. The more of the words are in the title, company or place, and not just
 * somewhere in the text, the higher the rank.
 */
export function jobSearch(typed: string, as: "whole" | "start" = "whole"): { where: SQL; rank?: SQL } {
  const { title, companyName, location, description } = schema.jobs;
  const words = searchWords(typed).map((w) => ({ onTop: sql`concat_ws(' ', ${title}, ${companyName}, ${location}) ~* ${w[as]}`, inText: w.written ? sql`${description} ~ ${w.written}` : sql`${description} ~* ${w.whole}` }));
  if (!words.length) return { where: sql`false` };
  return { where: and(...words.map((w) => or(w.onTop, w.inText)))!, rank: sql.join(words.map((w) => sql`(${w.onTop})::int`), sql` + `) };
}

/**
 * The same for a list that changes while somebody types: no job says "fron", but many have a word that begins like
 * that. Going through all the texts is the slow part, so it happens once here and the list only gets what was found.
 */
export async function typedSearch(userId: string, typed: string): Promise<ReturnType<typeof jobSearch>> {
  const { jobs, jobMatches } = schema;
  const find = async (as: "whole" | "start") => {
    const { where, rank } = jobSearch(typed, as);
    const found = await db.select({ id: jobs.id }).from(jobMatches).innerJoin(jobs, eq(jobMatches.jobId, jobs.id)).where(and(eq(jobMatches.userId, userId), ne(jobMatches.status, "dismissed"), where));
    return found.length ? { where: sql`${jobs.id} = any(${sql.param(found.map((j) => j.id))}::uuid[])`, rank } : null;
  };
  return (await find("whole")) ?? (await find("start")) ?? { where: sql`false` };
}

/** One of those jobs. Anybody else's doesn't exist, as far as this user can tell. */
export async function jobFor(userId: string, jobId: string): Promise<Job> {
  const [job] = await db.select().from(schema.jobs).where(and(eq(schema.jobs.id, jobId), openTo(userId)));
  if (!job) throw notFound("Job not found");
  return job;
}
