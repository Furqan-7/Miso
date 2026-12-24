import { cleanPersonName, singleLine } from "shared";
import { and, eq } from "drizzle-orm";
import { Router } from "express";
import { z } from "zod";
import { config } from "../config";
import { db, schema } from "db";
import { me } from "../lib/auth";
import { badRequest, HttpError, notFound } from "../lib/errors";
import { stripHtml } from "../lib/http";
import { addUserJobs, companyForBoard, scoreJobsForUser } from "../ingest";
import { readPosting } from "../ingest/jobCheck";
import { detectAts, type RawJob } from "../ingest/sources";
import { applyKit, bestContact, formFields, jobAt, markApplied, resumeFileFor } from "../services/applyKit";
import { companyDomain, domainFitsName, findOrCreateCompany, isJobBoard, nameFromDomain, type Company } from "../services/companies";
import { contactsFor, type Contact } from "../services/contacts";
import { jobFor, type Job } from "../services/jobs";
import { addContact, findPeople } from "../services/people";
import { draftEmail, type Message } from "../services/sequencer";
import { spendQuota } from "../services/usage";

/** All the Chrome extension can do. Its sign-in opens nothing else. */
export const extensionRouter = Router();

const PageUrl = z.url({ protocol: /^https?$/ }).max(2000);
const Capture = z.object({
  url: PageUrl,
  /** The application form's own address, when the company's site shows it in a frame. */
  formUrl: PageUrl.optional(),
  title: z.string().max(1000).default(""),
  text: z.string().max(200_000).default(""),
  kind: z.enum(["auto", "job", "profile", "company"]).default("auto"),
  person: z.object({ name: z.string().max(300), title: z.string().max(500).optional(), company: z.string().max(300).optional() }).optional(),
  job: z.object({ title: z.string().max(500).optional(), company: z.string().max(300).optional(), location: z.string().max(500).optional(), description: z.string().max(100_000).optional() }).optional(),
  companyWebsite: z.string().max(500).optional(),
  /** false = just save the job */
  draft: z.boolean().default(true),
});

const isOn = (host: string, ...sites: string[]) => sites.some((s) => host === s || host.endsWith(`.${s}`));

/** The page's own site, when it's this company's. A job site shows other people's openings, and nobody works at its address. */
function ownSite(pageUrl: string, name: string): string | null {
  const domain = companyDomain(pageUrl, name);
  return domain && (!name || domainFitsName(domain, name)) ? domain : null;
}

/** Whose page is this? The hiring system's own link to a company comes first, then the name on the page, then the site. */
async function companyOf(page: z.output<typeof Capture>): Promise<Company> {
  const { companies: c } = schema;
  const ats = detectAts(page.formUrl ?? page.url);
  const [linked] = ats ? await db.select().from(c).where(and(eq(c.atsType, ats.type), eq(c.atsToken, ats.token))).limit(1) : [];
  if (linked && !page.person) return linked;
  const told = singleLine(page.job?.company || page.person?.company || "", 120);
  // A job board puts its own name on every page: "Indeed" isn't the one hiring
  const named = (told && !page.person && isJobBoard(page.url, told) ? "" : told) || (ats ? nameFromDomain(ats.token) : "");
  const domain = companyDomain(page.companyWebsite, named) ?? ownSite(page.url, named);
  const name = named || (domain ? nameFromDomain(domain) : "");
  if (!name) throw badRequest("We can't tell which company this page is about. Add it in Miso by hand.");
  return findOrCreateCompany({ name, domain, byUser: true });
}

/**
 * One click on any careers page or profile: identify the company, save the job if it's a posting, find the
 * right person and draft an email. The extension sends the page text it can already see.
 */
extensionRouter.post("/capture", async (req, res) => {
  const user = me(req);
  const page = Capture.parse(req.body);
  const { hostname, pathname } = new URL(page.url);
  const linkedin = isOn(hostname, "linkedin.com");
  const at = page.formUrl ?? page.url;
  let job: Job | null = page.person ? null : ((await jobAt(user.id, at)) ?? (page.formUrl ? await jobAt(user.id, page.url) : null));
  // The hiring system's own words are better than what an application form's page happens to show
  const read = job || page.person ? null : await readPosting(at);
  const posting = read?.posting;
  if (posting) posting.companyDomain ??= ownSite(page.url, posting.company);
  const [known] = job?.companyId ? await db.select().from(schema.companies).where(eq(schema.companies.id, job.companyId)) : [];
  const company = known ?? (read ? await companyForBoard(detectAts(at)!, read.board, page.job?.company) : await companyOf(page));

  // A form in a frame says nothing about itself: the page around it may be called just "Careers"
  const add = async (posting: RawJob) => {
    const [added] = (await addUserJobs(user.id, [posting])).jobs;
    return added ? jobFor(user.id, added.id) : null;
  };
  const jobTitle = page.job?.title || (page.kind === "job" && !page.formUrl ? page.title.split(/[|–-]/)[0].trim() : "");
  const boardFrontPage = detectAts(at) !== null && new URL(at).pathname.split("/").filter(Boolean).length < 2;
  if (posting) {
    job = await add({ ...posting, company: company.name, companyDomain: company.domain ?? posting.companyDomain });
  } else if (!job && !page.person && !boardFrontPage && jobTitle) {
    const source = linkedin ? "linkedin" : isOn(hostname, "wellfound.com", "angel.co") ? "wellfound" : "extension";
    job = await add({
      source,
      externalId: `${source}:${page.url}`,
      url: page.url,
      title: jobTitle,
      company: company.name,
      companyDomain: company.domain,
      location: page.job?.location,
      description: page.job?.description ?? stripHtml(page.text).slice(0, 20_000),
    });
  } else if (job) await scoreJobsForUser(user.id, [job.id]); // known already, but maybe not on this user's list

  let contacts = await contactsFor(user.id, company.id);
  let target: Contact | null = null;
  let note: string | null = null;
  if (page.person) {
    const name = cleanPersonName(page.person.name);
    if (!name) throw badRequest("We couldn't read this person's name");
    const saved = await addContact(company, { name, title: singleLine(page.person.title ?? "", 200) || undefined, linkedinUrl: linkedin ? `https://www.linkedin.com${pathname}` : undefined }, user);
    contacts = [saved, ...contacts.filter((c) => c.id !== saved.id && c.name !== saved.name)];
    target = saved;
  } else {
    if (page.draft && !contacts.length && company.domain && !config.OFFLINE) {
      await spendQuota(user, "ai_actions");
      ({ contacts, note } = await findPeople(company, user));
    }
    target = bestContact(contacts, company.size);
  }

  // Saved like any other draft, so it can be checked and sent in Miso and isn't written twice
  let draft: Message | null = null;
  if (page.draft && target?.email && target.emailStatus !== "invalid") {
    try {
      draft = await draftEmail(user, { contactId: target.id, jobId: job?.id });
    } catch (e) {
      if (!(e instanceof HttpError)) throw e;
      note = e.message;
    }
  }
  res.json({
    company: { id: company.id, name: company.name, domain: company.domain, product: company.product },
    jobId: job?.id ?? null,
    contacts: contacts.slice(0, 20),
    target,
    draft: draft && { id: draft.id, subject: draft.subject, body: draft.body, status: draft.status },
    note,
    appUrl: draft ? `${config.APP_URL}/outreach?message=${draft.id}` : `${config.APP_URL}/${job ? `jobs/${job.id}` : `companies/${company.id}`}`,
  });
});

/** What goes into the application form on this page. The user looks it over and presses submit. */
extensionRouter.get("/kit", async (req, res) => {
  const user = me(req);
  const { url } = z.object({ url: PageUrl }).parse(req.query);
  const job = await jobAt(user.id, url);
  const [profile] = await db.select().from(schema.profiles).where(eq(schema.profiles.userId, user.id));
  if (!profile) throw notFound("Profile not found");
  const kit = job ? await applyKit(user, job.id) : null;
  const resume = await resumeFileFor(user, job?.id);
  res.json({
    fields: kit?.fields ?? formFields(user, profile),
    job: kit?.job ?? null,
    appliedAt: kit?.application?.appliedAt ?? null,
    coverLetter: kit?.coverLetter?.text ?? null,
    resume: resume && { name: resume.name, tailored: resume.tailored },
    message: kit?.message ?? null,
    appUrl: job ? `${config.APP_URL}/jobs/${job.id}` : null,
  });
});

extensionRouter.get("/resume.pdf", async (req, res) => {
  const { jobId } = z.object({ jobId: z.uuid().optional() }).parse(req.query);
  const resume = await resumeFileFor(me(req), jobId);
  if (!resume) throw notFound("No resume uploaded");
  res.set({ "content-type": "application/pdf", "content-disposition": `attachment; filename="${resume.name}"` }).send(resume.file);
});

/** The user pressed submit on the company's form and said so. */
extensionRouter.post("/applied", async (req, res) => {
  const { jobId, applied } = z.object({ jobId: z.uuid(), applied: z.boolean().default(true) }).parse(req.body);
  res.json({ application: await markApplied(me(req), jobId, applied) });
});
