import { checkGhost, replyScore, troublingNews, usableNews, type GhostCheck, type ReplyScore } from "shared";
import { and, eq, inArray, sql } from "drizzle-orm";
import { db, schema } from "db";
import { atsRef } from "../ingest/jobCheck";

type Job = typeof schema.jobs.$inferSelect;
type Company = typeof schema.companies.$inferSelect;

/** Is this a live opening? Works from what we already know, so it's cheap enough for every card in a list. */
export function ghostCheck(job: Job, company: Company | null | undefined, now = new Date()): GhostCheck {
  if (job.isHiringPost && job.source === "yc" && !job.closedAt)
    return { level: "unsure", score: 50, summary: "They say they're hiring, but this isn't one specific opening.", signals: [{ label: "From Y Combinator's list of hiring companies", good: true }] };
  const news = company ? company.recentNews : [];
  const lately = news.filter((n) => n.date && now.getTime() - new Date(n.date).getTime() < 120 * 86_400_000);
  return checkGhost({
    title: job.title,
    description: job.description,
    postedAt: job.postedAt,
    firstSeenAt: job.createdAt,
    checkedAt: job.checkedAt,
    closedAt: job.closedAt,
    onCompanyBoard: atsRef(job) !== null,
    repostCount: job.repostCount,
    salaryKnown: Boolean(job.salaryMin || job.salaryMax),
    layoffNews: company ? troublingNews(news, company, now)?.title : null,
    goodNews: company ? usableNews(lately, company).find((n) => /\b(rais\w+|secur\w+|series|seed|funding|hiring|expand\w*|expansion|grow\w*|growth)\b/i.test(n.title))?.title : null,
    now,
  });
}

/**
 * How often each company answers cold emails, over everybody on Miso. Counts people, not emails, and gives
 * an unanswered one two weeks before it counts as a no. Too few senders and it stays unknown, so nobody
 * can be recognised in the number.
 */
export async function replyScores(companyIds: string[], now = new Date()): Promise<Map<string, ReplyScore>> {
  const ids = [...new Set(companyIds)];
  if (!ids.length) return new Map();
  const { messages: m, contacts: c, replies: r, emailAccounts: a } = schema;
  const answers = db.$with("answers").as(
    db
      .select({ userId: r.userId, fromEmail: sql<string>`lower(${r.fromEmail})`.as("from_email"), applicationId: r.applicationId, at: sql<Date>`min(${r.receivedAt})`.as("at") })
      .from(r)
      .where(sql`${r.category} <> 'out_of_office'`)
      .groupBy(r.userId, sql`lower(${r.fromEmail})`, r.applicationId),
  );
  const contacted = db.$with("contacted").as(
    db
      .select({ companyId: c.companyId, userId: m.userId, toEmail: m.toEmail, first: sql<Date>`min(${m.sentAt})`.as("first"), answered: sql<Date | null>`min(${answers.at})`.as("answered") })
      .from(m)
      .innerJoin(c, eq(m.contactId, c.id))
      .leftJoin(a, eq(m.emailAccountId, a.id))
      .leftJoin(answers, and(eq(answers.userId, m.userId), sql`(${answers.fromEmail} = ${m.toEmail} or ${answers.applicationId} = ${m.applicationId})`, sql`${answers.at} >= ${m.sentAt}`))
      .where(and(inArray(c.companyId, ids), eq(m.kind, "cold"), eq(m.status, "sent")))
      .groupBy(c.companyId, m.userId, m.toEmail),
  );
  const rows = await db
    .with(answers, contacted)
    .select({
      companyId: contacted.companyId,
      sent: sql<number>`count(*)::int`,
      senders: sql<number>`count(distinct ${contacted.userId})::int`,
      replied: sql<number>`count(${contacted.answered})::int`,
      medianDays: sql<number | null>`percentile_cont(0.5) within group (order by extract(epoch from ${contacted.answered} - ${contacted.first}) / 86400) filter (where ${contacted.answered} is not null)`,
    })
    .from(contacted)
    .where(sql`(${contacted.answered} is not null or ${contacted.first} < ${new Date(now.getTime() - 14 * 86_400_000).toISOString()}::timestamptz)`)
    .groupBy(contacted.companyId);
  const known = new Map(rows.map((x) => [x.companyId, replyScore({ ...x, medianDays: x.medianDays == null ? null : Number(x.medianDays) })]));
  return new Map(ids.map((id) => [id, known.get(id) ?? replyScore({ sent: 0, senders: 0, replied: 0, medianDays: null })]));
}

export const replyScoreOf = async (companyId: string) => (await replyScores([companyId])).get(companyId)!;
