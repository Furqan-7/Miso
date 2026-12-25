import { COMPANY_SIZES, COUNTRY_LIST, EMPLOYMENT_TYPES, EXPERIENCE_LEVELS, isValidEmailAddress, knownTimezone, pickTimezone, singleLine, skillNames, TARGET_ROLES, WORK_MODES, type Project } from "shared";
import { eq } from "drizzle-orm";
import { Router } from "express";
import { z } from "zod";
import { isLocal } from "../config";
import { me } from "../lib/auth";
import { db, schema } from "db";
import { badRequest, notFound } from "../lib/errors";
import { webAddress } from "../lib/http";
import { deleteResume, readResume, saveResume } from "../lib/storage";
import { assertPdf, pdfUpload } from "../lib/upload";
import { scoreJobsForUser } from "../ingest";
import { accountName } from "../services/accounts";
import { analyzeWritingStyle, enrichGithub, enrichPortfolio, githubReposToProjects, githubUsername, linkedinNote } from "../services/enrich";
import { parseResume } from "../services/resume";
import { spendQuota } from "../services/usage";

export const profileRouter = Router();

const line = (max: number) => z.string().max(max * 3).transform((s) => singleLine(s, max));
const text = (max: number) => z.string().max(max).transform((s) => s.replace(/\u0000/g, "").trim());
const words = (n: number, max = 80) => z.array(line(max)).max(n).transform((l) => [...new Set(l.filter(Boolean))]);

/** "" clears it; anything that isn't an address on the right site is refused rather than turned into a dead link. */
const link = (read: (s: string) => string | null | undefined, hint: string) =>
  z
    .string()
    .max(500)
    .transform((s, ctx) => {
      if (!s.trim()) return "";
      const url = read(s.trim());
      if (!url) ctx.addIssue({ code: "custom", message: hint });
      return url ?? "";
    });
const LinksZ = z.object({
  github: link((s) => (githubUsername(s) ? `https://github.com/${githubUsername(s)}` : null), "Enter your GitHub username or profile address").optional(),
  linkedin: link((s) => {
    if (/^@?[\p{L}\p{N}-]{3,100}$/u.test(s)) return `https://www.linkedin.com/in/${encodeURIComponent(s.replace(/^@/, ""))}`;
    const url = webAddress(s);
    return url && /(?:^|\.)linkedin\.com$/.test(new URL(url).hostname) ? url : null;
  }, "Enter the address of your LinkedIn profile").optional(),
  portfolio: link(webAddress, "Enter a web address, like asha.dev").optional(),
});
const setLinks = (old: Record<string, string | undefined>, l: z.output<typeof LinksZ>) => Object.fromEntries(Object.entries({ ...old, ...l }).filter(([, v]) => v));

const Period = line(40).optional();
const ProfilePatch = z.object({
  name: z.string().max(300).transform(accountName).pipe(z.string().min(1, "Enter your name")).optional(),
  /** On a laptop there's no account to change it with. It stands on resumes, not on emails: those leave from the mailbox. */
  email: z.string().trim().toLowerCase().refine(isValidEmailAddress, "That isn't a valid email address").optional(),
  phone: line(40).optional(),
  weeklyGoal: z.number().int().min(1).max(500).optional(),
  headline: line(200).optional(),
  summary: text(3000).optional(),
  experienceLevel: z.enum(EXPERIENCE_LEVELS).optional(),
  yearsExperience: z.number().min(0).max(50).optional(),
  targetRoles: z.array(z.enum(TARGET_ROLES)).max(TARGET_ROLES.length).optional(),
  skills: words(150).optional(),
  projects: z
    .array(z.object({ name: line(120).pipe(z.string().min(1)), description: text(3000).default(""), technologies: words(40).default([]), url: z.string().max(500).optional().transform((u) => webAddress(u)), highlights: z.array(line(500)).max(15).optional() }))
    .max(60)
    .optional(),
  experience: z.array(z.object({ company: line(120), title: line(160), start: Period, end: Period, description: text(5000).optional(), technologies: words(40).optional() })).max(40).optional(),
  education: z.array(z.object({ institution: line(160), degree: line(120).optional(), field: line(120).optional(), start: Period, end: Period, grade: line(60).optional() })).max(20).optional(),
  links: LinksZ.optional(),
  preferences: z
    .object({
      workModes: z.array(z.enum(WORK_MODES)).default([]),
      cities: words(20).default([]),
      expectedComp: z.object({ min: z.number().min(0).max(1e9).optional(), max: z.number().min(0).max(1e9).optional(), currency: z.string().trim().toUpperCase().max(5), period: z.enum(["month", "year"]) }).optional(),
      companySizes: z.array(z.enum(COMPANY_SIZES)).default([]),
      industries: words(30).default([]),
      employmentTypes: z.array(z.enum(EMPLOYMENT_TYPES)).default([]),
      workCountries: z.array(z.string().refine((c) => COUNTRY_LIST.some((x) => x.code === c), "Unknown country")).max(COUNTRY_LIST.length).optional(),
      relocate: z.boolean().optional(),
    })
    .optional(),
  writingSample: text(10_000).optional(),
  college: line(160).optional(),
  timezone: z.string().max(64).refine((z) => z === "UTC" || pickTimezone(z) !== null, "That isn't a time zone we know").optional(),
  /** When they can talk, like "weekdays after 5 PM India time". Emails offer nothing else. */
  availability: line(300).optional(),
  bookingUrl: link(webAddress, "Enter the full address of your booking page").optional(),
  publicVisible: z.boolean().optional(),
  resumeUrl: link(webAddress, "Enter the full address of your resume").optional(),
});

const profileOf = async (userId: string) => {
  const [p] = await db.select().from(schema.profiles).where(eq(schema.profiles.userId, userId));
  if (!p) throw notFound("Profile not found");
  return p;
};

profileRouter.get("/", async (req, res) => {
  res.json({ profile: await profileOf(me(req).id) });
});

profileRouter.put("/", async (req, res) => {
  const user = me(req);
  const { name, email, phone, weeklyGoal, links, writingSample, ...p } = ProfilePatch.parse(req.body);
  if (email !== undefined && !isLocal()) throw badRequest("Your sign-in address can't be changed here.");
  const old = await profileOf(user.id);
  const patch: Partial<typeof schema.profiles.$inferInsert> = { ...p, updatedAt: new Date() };
  if (p.skills) patch.skills = skillNames(p.skills);
  if (links) patch.links = setLinks(old.links, links);
  for (const key of ["resumeUrl", "bookingUrl", "availability", "headline", "summary", "college"] as const) if (p[key] === "") patch[key] = null;
  if (writingSample !== undefined && writingSample !== (old.writingSample ?? "")) {
    if (writingSample) await spendQuota(user, "ai_actions");
    Object.assign(patch, { writingSample: writingSample || null, writingStyle: writingSample ? await analyzeWritingStyle(writingSample) : null });
  }
  // Where they'd like to work is only a hint about where they are, so it never replaces a zone we know
  if (!p.timezone && old.timezone === "UTC") {
    const zone = p.preferences?.cities.map((c) => knownTimezone(c)).find(Boolean);
    if (zone) patch.timezone = zone;
  }
  if (name || email || phone !== undefined || weeklyGoal) {
    await db.update(schema.users).set({ ...(name ? { name } : {}), ...(email ? { email } : {}), ...(phone !== undefined ? { phone: phone || null } : {}), ...(weeklyGoal ? { weeklyGoal } : {}) }).where(eq(schema.users.id, user.id));
  }
  const [profile] = await db.update(schema.profiles).set(patch).where(eq(schema.profiles.userId, user.id)).returning();
  if (p.skills || p.targetRoles || p.preferences || p.experienceLevel || p.projects || p.yearsExperience !== undefined) await scoreJobsForUser(user.id);
  res.json({ profile });
});

/** Upload a PDF resume (or LinkedIn "Save to PDF" export): AI extracts skills, projects, experience, education. */
profileRouter.post("/resume", pdfUpload, async (req, res) => {
  const user = me(req);
  const pasted = typeof req.body?.text === "string" ? req.body.text.replace(/\u0000/g, "").slice(0, 100_000) : undefined;
  if (!req.file && !pasted?.trim()) throw badRequest("Attach a PDF as 'file' or send 'text'");
  if (req.file) assertPdf(req.file.buffer);
  await spendQuota(user, "ai_actions");
  const { resume, text: extracted, source } = await parseResume({ pdf: req.file?.buffer, text: pasted });
  if (source === "fallback" && !extracted.trim()) {
    // Without AI we can only read text-based PDFs; don't wipe the profile with an empty parse.
    throw badRequest("We couldn't read any text from this PDF. It may be a scanned image. Paste the text instead.");
  }
  // Kept for the public profile download and for attaching when someone asks for the resume
  if (req.file) await saveResume(user.id, req.file.buffer);
  const current = await profileOf(user.id);
  // Default: merge, so re-uploading never wipes projects imported from GitHub or added by hand.
  // ?mode=replace swaps everything for what's in the new resume.
  const replace = req.query.mode === "replace";
  const parsedNames = new Set(resume.projects.map((pr) => pr.name.toLowerCase()));
  const [profile] = await db
    .update(schema.profiles)
    .set({
      headline: resume.headline ?? current.headline,
      summary: resume.summary ?? current.summary,
      skills: skillNames(replace ? resume.skills : [...current.skills, ...resume.skills]),
      projects: replace ? resume.projects : [...resume.projects, ...current.projects.filter((pr) => !parsedNames.has(pr.name.toLowerCase()))],
      experience: replace || resume.experience.length ? resume.experience : current.experience,
      education: replace || resume.education.length ? resume.education : current.education,
      links: setLinks(current.links, resume.links),
      yearsExperience: replace || resume.yearsExperience > 0 ? resume.yearsExperience : current.yearsExperience,
      experienceLevel: resume.yearsExperience >= 1 ? "experienced" : current.experienceLevel,
      college: current.college ?? resume.education[0]?.institution ?? null,
      resumeText: extracted.replace(/\u0000/g, "").slice(0, 50_000),
      ...(req.file ? { resumeFileName: singleLine(req.file.originalname, 150) || "resume.pdf" } : {}),
      updatedAt: new Date(),
    })
    .where(eq(schema.profiles.userId, user.id))
    .returning();
  if (resume.name && user.name.length < 3 && accountName(resume.name)) await db.update(schema.users).set({ name: accountName(resume.name) }).where(eq(schema.users.id, user.id));
  if (user.onboardedAt) await scoreJobsForUser(user.id);
  res.json({ profile, parsed: resume, source });
});

/** The file as it was uploaded. */
profileRouter.get("/resume.pdf", async (req, res) => {
  const file = await readResume(me(req).id);
  if (!file) throw notFound("No resume uploaded");
  res.removeHeader("content-security-policy"); // it stops some browsers from showing a PDF
  res.set({ "content-type": "application/pdf", "content-disposition": 'inline; filename="resume.pdf"' }).send(file);
});

/** Removes the file and its text. What was read from it stays in the profile, where it can be edited. */
profileRouter.delete("/resume", async (req, res) => {
  const user = me(req);
  await deleteResume(user.id);
  const [profile] = await db.update(schema.profiles).set({ resumeFileName: null, resumeText: null, updatedAt: new Date() }).where(eq(schema.profiles.userId, user.id)).returning();
  res.json({ profile });
});

/** Connect GitHub / portfolio / LinkedIn to enrich the profile. */
profileRouter.post("/enrich", async (req, res) => {
  const user = me(req);
  const body = LinksZ.parse(req.body);
  if (body.portfolio) await spendQuota(user, "ai_actions");
  const [gh, site] = await Promise.all([body.github ? enrichGithub(body.github) : null, body.portfolio ? enrichPortfolio(body.portfolio) : null]);
  const current = await profileOf(user.id);
  const enrichment: Record<string, unknown> = { ...current.enrichment };
  let projects: Project[] = [...current.projects];
  const errors: string[] = [];
  const add = (found: Project[]) => {
    const known = new Set(projects.map((p) => p.name.toLowerCase()));
    projects = [...projects, ...found.filter((p) => !known.has(p.name.toLowerCase()))];
  };
  if (gh) {
    enrichment.github = gh;
    add(githubReposToProjects(gh));
  } else if (body.github) errors.push("Couldn't read that GitHub profile");
  if (site) {
    enrichment.portfolio = site;
    add(site.projects);
  } else if (body.portfolio) errors.push("Couldn't read that portfolio site");
  if (body.linkedin) enrichment.linkedin = linkedinNote(body.linkedin);
  for (const key of ["github", "portfolio", "linkedin"] as const) if (body[key] === "") delete enrichment[key];
  const [profile] = await db
    .update(schema.profiles)
    .set({ enrichment, skills: skillNames([...current.skills, ...(gh?.skills ?? []), ...(site?.skills ?? [])]), projects, links: setLinks(current.links, body), updatedAt: new Date() })
    .where(eq(schema.profiles.userId, user.id))
    .returning();
  if (user.onboardedAt && (gh || site)) await scoreJobsForUser(user.id);
  res.json({ profile, errors });
});

profileRouter.post("/complete-onboarding", async (req, res) => {
  const user = me(req);
  if (isLocal() && (!user.name || !user.email)) throw badRequest("Fill in your name and email address first.");
  if (!user.onboardedAt) await db.update(schema.users).set({ onboardedAt: new Date() }).where(eq(schema.users.id, user.id));
  const scored = await scoreJobsForUser(user.id);
  res.json({ ok: true, scored });
});
