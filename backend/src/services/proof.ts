import { bestProject, checkFacts, humanList, removeSentences, roleInWords, singleLine, skillsNamed } from "shared";
import { and, eq, sql } from "drizzle-orm";
import { z } from "zod";
import { db, schema } from "db";
import type { ProofContent } from "db/schema";
import { isLocal } from "../config";
import { randomToken } from "../lib/crypto";
import { badRequest, conflict, notFound } from "../lib/errors";
import { webAddress } from "../lib/http";
import { fileName } from "../lib/fileName";
import { aiStructured } from "../lib/llm";
import { UNTRUSTED_RULE, untrusted } from "../lib/untrusted";
import type { Conn } from "./applications";
import { openTo } from "./jobs";
import { proofPdf } from "./proofPdf";
import { giveBack, spendQuota, type PlanUser } from "./usage";
import { jobFacts, loadEmailContext, proofUrl, type LoadedContext } from "./writer";

export type ProofPage = typeof schema.proofPages.$inferSelect;
export type ProofKind = ProofPage["kind"];

/** Without an address (on a laptop) the page is a file that goes along with the email. */
const withUrl = (p: ProofPage) => ({ ...p, url: proofUrl(p.slug) ?? null });

export async function proofFor(userId: string, companyId: string) {
  const [p] = await db.select().from(schema.proofPages).where(and(eq(schema.proofPages.userId, userId), eq(schema.proofPages.companyId, companyId)));
  return p ? withUrl(p) : null;
}

const IdeaSchema = z.object({
  headline: z.string().describe("Under 70 characters, about the idea, names the company"),
  noticed: z.string().describe("1-2 sentences: what the page or the job post says that led to this idea. Nothing that isn't in the text."),
  idea: z.string().describe("3-5 sentences: one small, concrete thing the sender could build for them, and why it helps their users"),
  steps: z.array(z.string()).describe("3-5 short steps to build a first version"),
});

const KIND_GUIDE: Record<ProofKind, string> = {
  idea: "Suggest one small improvement or feature. It has to follow from what their page or the job post says.",
  fix: "The sender found a problem and describes it in <notes>. Explain it politely and suggest a fix. Don't add problems the notes don't mention.",
  demo: "The sender built a small demo for them, described in <notes>. Explain what it shows and what the next step would be. Don't claim more than the notes say.",
};

/** A technology the sender hasn't used may be part of an idea. A number, a name or a deed without a source may not. */
const aboutTools = (problem: string) => /^[^"]+ isn't in your resume$|^Nothing we saved says /.test(problem);

function honest(text: string, ctx: LoadedContext, tools: boolean): string {
  const bad = checkFacts(text, ctx).filter((e) => e.status === "not_found" && !(tools && e.problems.every(aboutTools)));
  return removeSentences(text, bad.map((e) => e.sentence)).trim();
}

/** What we can say without AI: what the post asks for and which project fits. The idea itself is the user's to write. */
function outline(ctx: LoadedContext): Omit<ProofContent, "project"> {
  const asks = skillsNamed(`${ctx.job?.title ?? ""} ${ctx.job?.description ?? ""}`, ctx.company.name).slice(0, 4);
  const { name } = roleInWords(ctx.job, ctx.sender, ctx.company.name);
  const post = name ? `Your ${name} post ${asks.length ? `asks for ${humanList(asks)}` : "is open"}.` : `You're hiring${asks.length ? `, and your post mentions ${humanList(asks)}` : ""}.`;
  return {
    headline: `An idea for ${ctx.company.name}`,
    noticed: ctx.job ? post : ctx.company.product ? `Your site says: ${ctx.company.product}` : "",
    idea: "",
    steps: [],
  };
}

/** Draft a page made for one company. Nobody else sees it until the user publishes it. */
export async function draftProof(user: PlanUser, companyId: string, input: { kind: ProofKind; jobId?: string; notes?: string; demoUrl?: string }) {
  const notes = input.notes?.trim();
  if (input.kind === "fix" && !notes) throw badRequest("Say what you found first: the page, what happened, and what you expected.");
  const demoUrl = webAddress(input.demoUrl);
  if (input.kind === "demo" && !demoUrl) throw badRequest("Add the link to your demo.");
  const [job] = input.jobId ? await db.select().from(schema.jobs).where(and(eq(schema.jobs.id, input.jobId), eq(schema.jobs.companyId, companyId), openTo(user.id))) : [];
  const ctx: LoadedContext = { ...(await loadEmailContext(user.id, { companyId }, { jobId: job?.id, tone: "founder" })), facts: notes ? [notes] : [] };
  const old = await proofFor(user.id, companyId);
  if (old?.published) throw conflict("This page is live. Take it down before you write a new one.");
  await spendQuota(user, "ai_drafts");
  const { data, source } = await aiStructured({
    task: "proof_page",
    schema: IdeaSchema,
    system: `You help a job seeker write a one-page note for one company that shows how they think: ${KIND_GUIDE[input.kind]}
- Plain words, first person, no flattery, no marketing.
- Base it only on <company>, <job> and <notes>. Never say the sender uses the product, talked to customers or measured something, unless <notes> says so.
- No invented numbers or results. Say "could" where it isn't certain.
- Prefer something the sender can build with the skills in <sender>.
- Call the job what "sayItAs" in <job> says. Where that's null, only say that they're hiring.
${UNTRUSTED_RULE}`,
    prompt: [
      `<sender>${JSON.stringify({ headline: ctx.sender.headline, skills: ctx.sender.skills, projects: ctx.sender.projects })}</sender>`,
      `<company>\n${untrusted("the company's website", { ...ctx.company, recentNews: undefined })}\n</company>`,
      jobFacts(ctx),
      notes ? `<notes>\n${notes}\n</notes>` : "",
    ].filter(Boolean).join("\n"),
    effort: "medium",
    fallback: () => outline(ctx),
  });
  if (source === "fallback") await giveBack(user, "ai_drafts");
  const match = bestProject(ctx.sender.projects, `${ctx.job?.title ?? ""} ${ctx.job?.description ?? ""} ${ctx.company.product ?? ""} ${data.idea}`);
  const content: ProofContent = {
    headline: singleLine(data.headline, 120) || outline(ctx).headline,
    noticed: source === "ai" ? honest(data.noticed, ctx, false) || outline(ctx).noticed : data.noticed,
    idea: source === "ai" ? honest(data.idea, ctx, true) : data.idea,
    steps: data.steps.map((s) => (source === "ai" ? honest(singleLine(s, 300), ctx, true) : s)).filter(Boolean).slice(0, 6),
    ...(match ? { project: { name: match.project.name, description: match.project.description, technologies: match.project.technologies, url: webAddress(match.project.url) } } : {}),
    ...(demoUrl ? { demoUrl } : {}),
  };
  const values = { jobId: job?.id ?? null, kind: input.kind, content, published: false };
  const [company] = await db.select({ name: schema.companies.name }).from(schema.companies).where(eq(schema.companies.id, companyId));
  const slug = `${company.name.toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 40) || "page"}-${randomToken(8)}`;
  const [row] = await db
    .insert(schema.proofPages)
    .values({ userId: user.id, companyId, slug, ...values })
    .onConflictDoUpdate({ target: [schema.proofPages.userId, schema.proofPages.companyId], set: { ...values, updatedAt: new Date() } })
    .returning();
  return { page: withUrl(row), source };
}

async function ownPage(userId: string, id: string): Promise<ProofPage> {
  const [p] = await db.select().from(schema.proofPages).where(and(eq(schema.proofPages.id, id), eq(schema.proofPages.userId, userId)));
  if (!p) throw notFound("Page not found");
  return p;
}

/** Which page this text links to, by the end of its address. */
export function linkedPage(text: string): string | null {
  const before = proofUrl("");
  return (before && text.split(before)[1]?.match(/^[\w-]+/)?.[0]) || null;
}

/** Emails that already left with a link to this page. A file they have is theirs to keep. */
async function sentWith(p: ProofPage): Promise<number> {
  const [r] = await db.select({ n: sql<number>`count(*)::int` }).from(schema.messages).where(and(eq(schema.messages.userId, p.userId), eq(schema.messages.status, "sent"), eq(schema.messages.proofSlug, p.slug)));
  return r.n;
}

/** The page as a PDF, with a name that every mail system can take. */
async function asFile(p: ProofPage): Promise<{ name: string; file: Buffer }> {
  const { users, profiles, companies } = schema;
  const [who] = await db.select({ name: users.name, email: users.email, headline: profiles.headline, links: profiles.links }).from(users).innerJoin(profiles, eq(profiles.userId, users.id)).where(eq(users.id, p.userId));
  const [company] = await db.select({ name: companies.name }).from(companies).where(eq(companies.id, p.companyId));
  const file = await proofPdf({ kind: p.kind, content: p.content, company: company.name, person: who });
  return { name: fileName(`For ${company.name}`, "Idea"), file };
}

export const proofFile = async (userId: string, id: string) => asFile(await ownPage(userId, id));

/** The page that goes along with this email, unless the user took it down in the meantime. */
export async function attachedPage(m: Pick<typeof schema.messages.$inferSelect, "userId" | "contactId" | "attachProof">, q: Conn = db): Promise<ProofPage | null> {
  if (!m.attachProof || !m.contactId) return null;
  const [r] = await q
    .select({ page: schema.proofPages })
    .from(schema.contacts)
    .innerJoin(schema.proofPages, and(eq(schema.proofPages.companyId, schema.contacts.companyId), eq(schema.proofPages.userId, m.userId), eq(schema.proofPages.published, true)))
    .where(eq(schema.contacts.id, m.contactId));
  return r?.page ?? null;
}
export async function attachedProof(m: Parameters<typeof attachedPage>[0]): Promise<{ name: string; file: Buffer } | null> {
  const page = await attachedPage(m);
  return page && asFile(page);
}

export type ProofEdits = Partial<Omit<ProofContent, "project">> & { showProject?: boolean; published?: boolean };

export async function updateProof(userId: string, id: string, edits: ProofEdits) {
  const p = await ownPage(userId, id);
  const { published, showProject, ...text } = edits;
  const content: ProofContent = { ...p.content, ...text };
  if (text.demoUrl !== undefined) {
    content.demoUrl = webAddress(text.demoUrl);
    if (text.demoUrl.trim() && !content.demoUrl) throw badRequest("Enter a full web address for the demo, like https://demo.example.com");
  }
  if (showProject === false) delete content.project;
  if (published ?? p.published) {
    if (content.idea.trim().length < 40) throw badRequest("Write the idea in a few sentences before you publish. An empty page is worse than none.");
    if (p.kind === "demo" && !content.demoUrl) throw badRequest("Add the link to your demo before you publish.");
    if (isLocal()) await asFile({ ...p, content }); // says now what a PDF can't show, not when the email leaves
  }
  const [row] = await db.update(schema.proofPages).set({ content, published: published ?? p.published, updatedAt: new Date() }).where(eq(schema.proofPages.id, id)).returning();
  return { page: withUrl(row), sentWith: await sentWith(row) };
}

export async function deleteProof(userId: string, id: string) {
  const p = await ownPage(userId, id);
  await db.delete(schema.proofPages).where(eq(schema.proofPages.id, p.id));
  return { sentWith: await sentWith(p) };
}

/** The page as the company sees it. */
export async function publicProof(slug: string) {
  const { proofPages, users, profiles, companies } = schema;
  const [row] = await db
    .select({ page: proofPages, name: users.name, publicSlug: users.publicSlug, profile: profiles, company: companies.name })
    .from(proofPages)
    .innerJoin(users, eq(proofPages.userId, users.id))
    .innerJoin(profiles, eq(profiles.userId, users.id))
    .innerJoin(companies, eq(proofPages.companyId, companies.id))
    .where(and(eq(proofPages.slug, slug), eq(proofPages.published, true)));
  if (!row) throw notFound("This page isn't available");
  await db.update(proofPages).set({ views: sql`${proofPages.views} + 1` }).where(eq(proofPages.id, row.page.id));
  const { profile } = row;
  return {
    kind: row.page.kind,
    content: row.page.content,
    company: row.company,
    updatedAt: row.page.updatedAt,
    person: {
      name: row.name,
      headline: profile.headline,
      links: Object.fromEntries(Object.entries(profile.links).flatMap(([k, v]) => (webAddress(v) ? [[k, webAddress(v)]] : []))),
      profile: profile.publicVisible ? row.publicSlug : null,
    },
  };
}
