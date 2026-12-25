import {
  bestProject,
  checkFacts,
  checkSentence,
  checkSpam,
  collectSources,
  greetingName,
  noSourceFor,
  NOT_IN_RESUME,
  removeSentences,
  roleInWords,
  singleLine,
  subjectLines,
  templateCoverLetter,
  templateEmail,
  templateIntroAsk,
  templateLinkedInNote,
  troublingNews,
  usableNews,
  type EmailContext,
  type ReplyCategory,
  type SentenceCheck,
  type TargetRole,
  type Tone,
} from "shared";
import { and, desc, eq, isNull, or } from "drizzle-orm";
import { z } from "zod";
import { aiStructured, type StructuredRequest } from "../lib/llm";
import { untrusted, UNTRUSTED_RULE } from "../lib/untrusted";
import { config, isLocal } from "../config";
import { db, schema } from "db";
import { badRequest, notFound } from "../lib/errors";
import { visibleContact } from "./contacts";
import { jobFor } from "./jobs";
import { giveBack, spendQuota, tellUsedUp, trySpend, type PlanUser } from "./usage";

const TONE_GUIDE: Record<Tone, string> = {
  formal: "Polite and professional, complete sentences, no slang. Greeting 'Dear <first name>' or 'Hello <first name>'.",
  casual: "Warm and direct like a message to a friendly acquaintance. 'Hi <first name>'. Contractions are fine.",
  founder: "Founder-to-founder: peer energy, concise, shows ownership and builder mindset, talks about shipping and impact. 'Hey <first name>'.",
};

const EmailSchema = z.object({
  subjects: z.array(z.string()).describe("4 different subject lines under 60 characters, no clickbait, no ALL CAPS. The first leads with the sender's project, the second names the role and the company. Empty for a follow-up."),
  body: z.string().describe("Plain-text email body including greeting and sign-off"),
  projectUsed: z.string().optional().describe("Name of the sender's project the email mentions"),
});

const FACT_RULES = `- Use only facts from <sender>, <recipient>, <company>, <news>, <job> and the notes. Never invent numbers, employers, links, meetings or shared contacts.
- Never say the sender uses, follows or admires the product, has applied, or was referred, unless the notes say so.
- Never name days or times the sender is free unless <sender> has "availability".
- Call the job what "sayItAs" in <job> says ("the ... role"). Where that's null the post names no particular job: say that the company is hiring and which kind of role the sender wants, and never use the post's title as the name of a role.
- ${UNTRUSTED_RULE}`;

const SYSTEM = `You write cold emails from job seekers to people at companies (founders, CTOs, hiring managers, recruiters).
Principles:
- 70-130 words. One clear ask (a short call or consideration for a role).
- Open with something specific to the recipient, the company or the role: a post they wrote, the product, the job. Mention news only when it's listed in <news>. Never generic flattery.
- Connect ONE of the sender's projects to the company's product or the job: "I built X, which is similar to your Y".
- Avoid spam-trigger words (free, guarantee, urgent, act now, click here), exclamation marks overuse, and ALL CAPS.
- Plain text, no markdown, no placeholders like [Name].
- Sign with the sender's name. If a resume/portfolio link is given, include it once near the end.
${FACT_RULES}`;

/**
 * The resume/portfolio link to put in emails: the user's own link if they set one, otherwise their
 * public profile tailored to the job (projects reordered for that role). Never a link that would 404,
 * and nobody else can open a page on somebody's laptop.
 */
export function resumeLink(user: { publicSlug: string | null }, profile: { resumeUrl: string | null; publicVisible: boolean }, jobId?: string | null): string | undefined {
  if (profile.resumeUrl) return profile.resumeUrl;
  if (!profile.publicVisible || !user.publicSlug || isLocal()) return undefined;
  return `${config.APP_URL}/p/${user.publicSlug}${jobId ? `?for=${jobId}` : ""}`;
}

/** Address of a page the user made for one company. None on a laptop: there it goes along as a file. */
export const proofUrl = (slug: string) => (isLocal() ? undefined : `${config.APP_URL}/for/${slug}`);

export type LoadedContext = EmailContext & { writingSample?: string | null };

export interface ContextOptions {
  jobId?: string | null;
  tone: Tone;
  step?: number;
  includeLink?: boolean;
  previous?: { subject: string; body: string };
  received?: string;
}

/** What we write to somebody can only be about a job at their own company. */
export async function jobAtCompany(userId: string, jobId: string, companyId: string) {
  const job = await jobFor(userId, jobId);
  if (job.companyId && job.companyId !== companyId) throw badRequest("That job is at another company.");
  return job;
}

/**
 * Everything we know about both sides, checked so that whatever the writer picks from it is true. With
 * a company instead of a contact it's for nobody in particular, like a cover letter.
 */
export async function loadEmailContext(userId: string, to: string | { companyId: string }, opts: ContextOptions): Promise<LoadedContext> {
  const [user] = await db.select().from(schema.users).where(eq(schema.users.id, userId));
  const [profile] = await db.select().from(schema.profiles).where(eq(schema.profiles.userId, userId));
  const contact = typeof to === "string" ? await visibleContact(userId, to) : null;
  if (!user || !profile) throw notFound("Profile not found");
  const [company] = await db.select().from(schema.companies).where(eq(schema.companies.id, typeof to === "string" ? contact!.companyId : to.companyId));
  if (!company) throw notFound("Company not found");
  const job = opts.jobId ? await jobAtCompany(userId, opts.jobId, company.id) : null;
  const [application] = opts.jobId
    ? await db.select({ appliedAt: schema.applications.appliedAt }).from(schema.applications).where(and(eq(schema.applications.userId, userId), eq(schema.applications.companyId, company.id), eq(schema.applications.jobId, opts.jobId)))
    : [];
  // Only somebody who said yes may be named, and only to the person they agreed to introduce us to
  const [intro] = await db
    .select({ name: schema.introRequests.connectorName })
    .from(schema.introRequests)
    .where(and(eq(schema.introRequests.userId, userId), eq(schema.introRequests.companyId, company.id), eq(schema.introRequests.status, "agreed"), contact ? or(isNull(schema.introRequests.contactId), eq(schema.introRequests.contactId, contact.id)) : isNull(schema.introRequests.contactId)))
    .orderBy(desc(schema.introRequests.updatedAt))
    .limit(1);
  // As a file it goes with the first email only. What a follow-up may say about it is in that email
  const withProof = !isLocal() || !(opts.step ?? 0);
  const [proof] = withProof ? await db.select().from(schema.proofPages).where(and(eq(schema.proofPages.userId, userId), eq(schema.proofPages.companyId, company.id), eq(schema.proofPages.published, true))) : [];
  return {
    sender: {
      name: user.name,
      headline: profile.headline ?? undefined,
      summary: profile.summary ?? undefined,
      skills: profile.skills,
      projects: profile.projects,
      experience: profile.experience,
      education: profile.education,
      yearsExperience: profile.yearsExperience,
      links: profile.links,
      experienceLevel: profile.experienceLevel,
      targetRoles: profile.targetRoles as TargetRole[],
      college: profile.college ?? undefined,
      availability: profile.availability?.trim() || undefined,
      bookingUrl: profile.bookingUrl ?? undefined,
    },
    recipient: contact
      ? { name: contact.name, firstName: greetingName(contact.name) ?? undefined, title: contact.title ?? undefined, role: contact.role, recentPosts: contact.recentPosts.map((p) => ({ title: p.title, url: p.url })) }
      : { name: `${company.name} team`, firstName: "team" },
    company: {
      name: company.name,
      product: company.product ?? undefined,
      description: company.description ?? undefined,
      industry: company.industry ?? undefined,
      website: company.website ?? undefined,
      techStack: company.techStack,
      recentNews: usableNews(company.recentNews, company).slice(0, 5).map((n) => ({ title: n.title, url: n.url })),
    },
    job: job ? { title: job.title, description: job.description.slice(0, 6000), url: job.url } : undefined,
    tone: opts.tone,
    step: opts.step ?? 0,
    resumeUrl: opts.includeLink === false ? undefined : resumeLink(user, profile, job?.id),
    previous: opts.previous,
    received: opts.received?.slice(0, 6000),
    applied: Boolean(application?.appliedAt),
    intro: intro?.name,
    proof: proof ? { title: proof.content.headline, url: proofUrl(proof.slug) } : undefined,
    writingSample: profile.writingSample,
  };
}

/** A recent layoff or shutdown at the company, if there is one. */
export function badMoment(company: Pick<typeof schema.companies.$inferSelect, "name" | "domain" | "product" | "description" | "industry" | "recentNews">, now = new Date()): string | null {
  return troublingNews(company.recentNews, company, now)?.title ?? null;
}

/** Links an email may contain without a second question: the user's own and the company's. */
export function allowedLinks(ctx: EmailContext): string[] {
  const s = ctx.sender;
  return [ctx.resumeUrl, s.links.portfolio, s.links.github, s.links.linkedin, s.bookingUrl, ctx.proof?.url, ctx.job?.url, ctx.company.website, ...s.projects.map((p) => p.url)].filter((x): x is string => Boolean(x));
}

/** The job for a prompt, with what to call it: a title like "Engineer (m/w/d) - Berlin [R1234]" isn't how anybody says it. */
export function jobFacts(ctx: EmailContext): string {
  if (!ctx.job) return "";
  const { name } = roleInWords(ctx.job, ctx.sender, ctx.company.name);
  return `<job>\n${untrusted("the job post", { sayItAs: name, title: ctx.job.title, description: ctx.job.description?.slice(0, 4000) })}\n</job>`;
}

/** The facts, as they go into a prompt: the user's own words as they are, everything from outside marked. */
function facts(ctx: EmailContext): string {
  const s = ctx.sender;
  const sender = { ...s, summary: s.summary?.slice(0, 800), experience: s.experience?.map((e) => ({ ...e, description: e.description?.slice(0, 500) })) };
  const { recentNews, ...company } = ctx.company;
  const notes = [
    ctx.applied ? "The sender sent the application form for this job too." : "",
    ctx.job && !roleInWords(ctx.job, ctx.sender, ctx.company.name).name ? `The sender is looking for ${roleInWords(undefined, ctx.sender).role}.` : "",
    ctx.intro ? `${ctx.intro} agreed to be named: open with "${ctx.intro} suggested I write to you."` : "",
    ctx.proof ? `The sender made a short page for this company, "${ctx.proof.title}"${ctx.proof.url ? `: ${ctx.proof.url} Mention it once.` : ". It's attached to this email as a PDF. Mention it once and say that it's attached."}` : "",
    ctx.resumeUrl ? `Resume/portfolio link to include once: ${ctx.resumeUrl}` : "",
    ...(ctx.facts ?? []),
  ].filter(Boolean);
  return [
    `<sender>${JSON.stringify(sender)}</sender>`,
    `<recipient>\n${untrusted("the recipient's profile and posts", ctx.recipient)}\n</recipient>`,
    `<company>\n${untrusted("the company's website", company)}\n</company>`,
    recentNews?.length ? `<news>\n${untrusted("news headlines", recentNews.map((n) => n.title))}\n</news>` : "",
    jobFacts(ctx),
    notes.length ? `<notes>\n${notes.join("\n")}\n</notes>` : "",
  ].filter(Boolean).join("\n");
}

// ---------------------------------------------------------------- Checking what was written
const VerdictSchema = z.object({
  results: z.array(
    z.object({
      n: z.number().int().describe("Number of the sentence"),
      verdict: z.enum(["supported", "unsupported", "no_claim"]),
      source: z.number().int().nullable().describe("Number of the source that backs it, or null"),
      missing: z.string().nullable().describe("For unsupported: the part that no source backs, in under 12 words"),
    }),
  ),
});

/** A second reader compares every sentence with its sources. It can't wave through a wrong number or name. */
async function secondLook(evidence: SentenceCheck[], ctx: EmailContext): Promise<SentenceCheck[]> {
  if (!evidence.length) return evidence;
  const sources = collectSources(ctx);
  const { data, source } = await aiStructured({
    task: "fact_check",
    schema: VerdictSchema,
    system: `You check an email before it is sent. For each numbered sentence decide if everything it states as fact is in the numbered sources.
- supported: every fact in it is in a source. Give that source's number.
- unsupported: at least one fact isn't in any source, or the sentence claims more than the source says (a bigger role, a better result, a feeling, a meeting, an event).
- no_claim: nothing to check, such as a greeting, a question, a wish or an offer.
Judge only against the sources, not what you know about the world. When in doubt, choose unsupported.
${UNTRUSTED_RULE}`,
    prompt: `<sentences>\n${evidence.map((e, i) => `${i + 1}. ${e.sentence}`).join("\n")}\n</sentences>\n${untrusted("saved facts", sources.map((s, i) => `${i + 1}. [${s.label}] ${s.text.slice(0, 4000)}`).join("\n"))}`,
    effort: "low",
    maxTokens: 4000,
    fallback: () => ({ results: [] }),
  });
  if (source === "fallback") return evidence;
  return evidence.map((e, i): SentenceCheck => {
    const v = data.results.find((r) => r.n === i + 1);
    if (!v || e.problems.some((p) => p !== NOT_IN_RESUME)) return e;
    if (v.verdict === "unsupported") return { sentence: e.sentence, status: "not_found", problems: [noSourceFor(singleLine(v.missing || e.sentence, 120))] };
    if (v.verdict === "no_claim") return e.status === "backed" ? e : { sentence: e.sentence, status: "no_claim", problems: [] };
    const s = v.source ? sources[v.source - 1] : undefined;
    return { sentence: e.sentence, status: "backed", problems: [], source: e.source ?? (s ? { ...s, text: s.text.length > 180 ? `${s.text.slice(0, 177)}...` : s.text } : undefined) };
  });
}

/** Check AI text sentence by sentence and take out what nothing backs up. */
async function keepWhatIsTrue(body: string, ctx: EmailContext): Promise<{ body: string; evidence: SentenceCheck[]; problems: string[] }> {
  const evidence = await secondLook(checkFacts(body, ctx), ctx);
  const bad = evidence.filter((e) => e.status === "not_found");
  return { body: removeSentences(body, bad.map((e) => e.sentence)), evidence: evidence.filter((e) => e.status !== "not_found"), problems: bad.flatMap((e) => e.problems) };
}

const wordCount = (s: string) => s.split(/\s+/).filter(Boolean).length;

// ---------------------------------------------------------------- Emails
export interface GeneratedEmail {
  subject: string;
  subjects: string[];
  body: string;
  projectUsed?: string;
  spam: ReturnType<typeof checkSpam>;
  source: "ai" | "fallback";
  /** Each sentence with the resume line or page behind it. */
  evidence: SentenceCheck[];
  /** The user's page for this company goes along as a file. */
  attachProof: boolean;
}

const fromTemplate = (ctx: LoadedContext) => {
  const { subjects, body, projectUsed } = templateEmail(ctx);
  return { subjects, body, projectUsed };
};

/** What the AI is asked for one email. */
export function emailQuestion(ctx: LoadedContext, avoid: string[] = []): StructuredRequest<typeof EmailSchema> {
  const match = bestProject(ctx.sender.projects, `${ctx.job?.title ?? ""} ${ctx.job?.description ?? ""} ${ctx.company.product ?? ""} ${(ctx.company.techStack ?? []).join(" ")}`);
  const step = ctx.step ?? 0;
  const task =
    step === 0
      ? "Write the first cold email."
      : `Write follow-up #${step}: a short, polite bump of 2-4 sentences that adds one new piece of value from the facts. ${step >= 3 ? "This is the last follow-up, so close the loop gracefully." : "Don't repeat what the last email said."} It goes out in the same conversation, so don't introduce the sender again.`;
  return {
    task: step === 0 ? "email" : "followup",
    schema: EmailSchema,
    system: SYSTEM,
    prompt: [
      task,
      `Tone: ${ctx.tone}. ${TONE_GUIDE[ctx.tone]}`,
      ctx.writingSample ? `Match the sender's own writing style from this sample (rhythm, greeting, sign-off), while following the principles. Don't take facts from it:\n<style_sample>\n${ctx.writingSample.slice(0, 2000)}\n</style_sample>` : "",
      facts(ctx),
      `<best_matching_project>${match ? JSON.stringify({ ...match.project, overlap: match.overlap }) : "none"}</best_matching_project>`,
      ctx.previous ? `<last_email subject=${JSON.stringify(ctx.previous.subject)}>\n${ctx.previous.body}\n</last_email>` : "",
      avoid.length ? `An earlier version was rejected because these claims have no source. Leave them out:\n${avoid.map((p) => `- ${p}`).join("\n")}` : "",
    ].filter(Boolean).join("\n"),
    effort: "low",
    fallback: () => fromTemplate(ctx),
  };
}
const writeEmail = (ctx: LoadedContext, avoid?: string[]) => aiStructured(emailQuestion(ctx, avoid));

/**
 * Write an email and prove it: every sentence is checked against the resume and saved pages, and what
 * nothing backs up is taken out. Comes back as `fallback` when the AI didn't write it, and that text
 * never leaves without the user's OK. With `orTemplate`, a plan whose AI emails are used up gets a
 * template instead of a refusal.
 */
export async function generateEmail(user: PlanUser, ctx: LoadedContext, opts: { orTemplate?: boolean } = {}): Promise<GeneratedEmail> {
  const counted = opts.orTemplate ? await trySpend(user, "ai_drafts") : (await spendQuota(user, "ai_drafts"), true);
  if (!counted) await tellUsedUp(user);
  const enough = (ctx.step ?? 0) === 0 ? 30 : 12;
  let { data, source } = counted ? await writeEmail(ctx) : { data: fromTemplate(ctx), source: "fallback" as const };
  let checked = source === "ai" ? await keepWhatIsTrue(data.body, ctx) : null;
  if (checked?.problems.length && wordCount(checked.body) < enough) {
    // So much had to go that little is left: ask once more, and say why
    ({ data, source } = await writeEmail(ctx, checked.problems));
    checked = source === "ai" ? await keepWhatIsTrue(data.body, ctx) : null;
  }
  if (!checked || wordCount(checked.body) < enough) {
    if (source === "ai") data = fromTemplate(ctx);
    source = "fallback";
    checked = { body: data.body, evidence: checkFacts(data.body, ctx), problems: [] };
  }
  if (counted && source === "fallback") await giveBack(user, "ai_drafts"); // only what the AI wrote counts
  const sources = collectSources(ctx);
  const own = subjectLines(ctx, { project: data.projectUsed });
  const good = data.subjects.map((s) => singleLine(s, 120)).filter((s) => s && checkSentence(s, ctx, sources).status !== "not_found");
  const subjects = [...new Set([...good, ...own])].slice(0, 5);
  const subject = ctx.previous ? `Re: ${ctx.previous.subject.replace(/^(?:re:\s*)+/i, "")}` : subjects[0];
  return { subject, subjects: ctx.previous ? [subject] : subjects, body: checked.body, projectUsed: data.projectUsed ?? undefined, spam: checkSpam(subject, checked.body), source, evidence: checked.evidence, attachProof: Boolean(ctx.proof && !ctx.proof.url) };
}

// ---------------------------------------------------------------- LinkedIn and cover letters
const TextSchema = z.object({ text: z.string() });

/** Text the user copies and sends on their own: same rule, nothing that isn't true. */
async function honestText(user: PlanUser, ctx: EmailContext, req: { task: string; system: string; prompt: string; effort?: "low" | "medium"; limit?: number; minWords: number; fallback: () => string }): Promise<string> {
  await spendQuota(user, "ai_drafts");
  const { data, source } = await aiStructured({ task: req.task, schema: TextSchema, system: `${req.system}\n${FACT_RULES}`, prompt: req.prompt, effort: req.effort ?? "low", fallback: () => ({ text: req.fallback() }) });
  if (source === "fallback") {
    await giveBack(user, "ai_drafts");
    return data.text;
  }
  const { body } = await keepWhatIsTrue(data.text.trim(), ctx);
  return wordCount(body) < req.minWords || (req.limit && body.length > req.limit) ? req.fallback() : body;
}

export async function generateLinkedIn(user: PlanUser, ctx: EmailContext, kind: "linkedin_note" | "linkedin_dm"): Promise<string> {
  const note = kind === "linkedin_note";
  return honestText(user, ctx, {
    task: kind,
    system: note
      ? "Write a LinkedIn connection request note. HARD LIMIT 300 characters including spaces. Specific, friendly, one reason to connect. No emojis, no links."
      : "Write a short LinkedIn DM (under 600 characters) to someone the sender is already connected with. Specific, one ask, plain text.",
    prompt: facts({ ...ctx, resumeUrl: undefined, proof: undefined }),
    limit: note ? 300 : 1000,
    minWords: 8,
    fallback: () => (note ? templateLinkedInNote(ctx) : templateEmail({ ...ctx, tone: "casual" }).body.split("\n\n").slice(0, 3).join("\n\n")),
  });
}

export async function generateCoverLetter(user: PlanUser, ctx: EmailContext): Promise<string> {
  return honestText(user, ctx, {
    task: "cover_letter",
    system: "Write a tailored one-page cover letter (250-350 words) in plain text. Map 2-3 requirements from the job to concrete evidence from the candidate's projects and experience. No clichés.",
    prompt: facts({ ...ctx, resumeUrl: undefined, proof: undefined }),
    effort: "medium",
    minWords: 90,
    fallback: () => templateCoverLetter(ctx),
  });
}

/** The message that asks somebody the user knows for an introduction. `ctx.recipient` is that person. */
export async function generateIntroAsk(user: PlanUser, ctx: EmailContext, about: Parameters<typeof templateIntroAsk>[1]): Promise<string> {
  return honestText(user, ctx, {
    task: "intro_ask",
    system: `Write a short message in which the sender asks somebody they know for an introduction at a company. The sender will send it themselves on LinkedIn, WhatsApp or by email.
- Under 90 words, warm and direct, plain text. Say which role it's about, and make it easy to say no.
- Ask for one thing: an introduction to the person named in the notes, or to whoever is hiring.
- Then a line "Here's a note you can forward:" and 2-3 sentences written by the sender about themselves, with one real project that fits the role, and the links from the notes.
- Sign with the sender's name.`,
    prompt: facts({ ...ctx, proof: undefined }),
    minWords: 30,
    fallback: () => templateIntroAsk(ctx, about),
  });
}

// ---------------------------------------------------------------- Answers
/** Draft a response to an incoming reply. Null when there's nothing sensible to say, or nothing to say it with. */
export async function suggestReply(ctx: EmailContext, input: { category: ReplyCategory; asksForAvailability: boolean; hasResumeFile: boolean }): Promise<string | null> {
  const { category } = input;
  if (category === "out_of_office" || category === "opted_out") return null; // they don't want one
  if (category === "asked_for_resume" && !ctx.resumeUrl && !input.hasResumeFile) return null;
  const fn = ctx.recipient.firstName ?? greetingName(ctx.recipient.name) ?? "there";
  const { availability, bookingUrl, name } = ctx.sender;
  const slot = bookingUrl ? `You can pick any slot here: ${bookingUrl}` : "";
  const when = [availability ? `Here's when I'm free: ${availability.replace(/[.\s]+$/, "")}.` : "", slot].filter(Boolean).join(" ") || "Which times suit you best? I'll make room.";
  const resume = ctx.resumeUrl ? `Here's my resume: ${ctx.resumeUrl}` : "My resume is attached.";
  const fallback = () => {
    switch (category) {
      case "interested":
        return `Hi ${fn},\n\nThanks so much for getting back to me! I'd love to talk. ${when}\n\nLooking forward to it,\n${name}`;
      case "asked_for_resume":
        return `Hi ${fn},\n\nThank you! ${resume}\n\nHappy to walk you through any of the projects.${input.asksForAvailability ? ` ${when}` : ""}\n\nBest,\n${name}`;
      case "referral":
        return `Hi ${fn},\n\nThank you for pointing me in the right direction. I really appreciate it. I'll reach out to them and mention you suggested it, if that's okay.\n\nThanks again,\n${name}`;
      case "rejected":
        return `Hi ${fn},\n\nThanks for letting me know, and for taking the time to reply. If anything opens up in the future, I'd love to be considered. Wishing the team the best.\n\n${name}`;
      default:
        return `Hi ${fn},\n\nThanks for your reply!${input.asksForAvailability ? ` ${when}` : ""}\n\nBest,\n${name}`;
    }
  };
  const { data, source } = await aiStructured({
    task: "suggest_reply",
    schema: TextSchema,
    system: `Draft a short, warm reply on behalf of a job seeker answering an email from a recruiter or founder. Answer exactly what they asked. Plain text, under 120 words, signed with the sender's name.
If they ask when the sender is free, use "availability" word for word and the booking link. When neither is given, ask which times suit them.
${FACT_RULES}`,
    prompt: [
      `Kind of reply: ${category}`,
      `<sender>${JSON.stringify({ name, availability, bookingUrl, skills: ctx.sender.skills, projects: ctx.sender.projects.map((p) => ({ name: p.name, description: p.description })) })}</sender>`,
      `Resume: ${ctx.resumeUrl ? `link ${ctx.resumeUrl}` : input.hasResumeFile ? "will be attached to this email" : "none"}`,
      ctx.previous ? `<our_email>\n${ctx.previous.body}\n</our_email>` : "",
      untrusted("their email", ctx.received ?? ""),
    ].filter(Boolean).join("\n"),
    fallback: () => ({ text: fallback() }),
  });
  if (source === "fallback") return data.text;
  const checks = checkFacts(data.text, ctx).filter((e) => e.status === "not_found");
  const body = removeSentences(data.text, checks.map((e) => e.sentence));
  return wordCount(body) < 10 ? fallback() : body;
}
