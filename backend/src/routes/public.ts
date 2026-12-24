import { rankProjects, spokenRole, type TargetRole } from "shared";
import { and, eq } from "drizzle-orm";
import { Router } from "express";
import { z } from "zod";
import { db, schema } from "db";
import { notFound } from "../lib/errors";
import { webAddress } from "../lib/http";
import { readResume } from "../lib/storage";
import { openTo } from "../services/jobs";
import { publicProof } from "../services/proof";

/** Pages anybody can open: the user's profile, resume and company pages, once they switched them on. */
export const publicRouter = Router();

/** Only web addresses: whatever else was typed in stays text and can't become a link. */
const links = (l: Record<string, string | undefined>) => Object.fromEntries(Object.entries(l).flatMap(([k, v]) => (webAddress(v) ? [[k, webAddress(v)]] : [])));

async function visibleProfile(slug: string) {
  const [row] = await db.select({ user: schema.users, profile: schema.profiles }).from(schema.users).innerJoin(schema.profiles, eq(schema.profiles.userId, schema.users.id)).where(eq(schema.users.publicSlug, slug));
  if (!row?.profile.publicVisible) throw notFound("Profile not found");
  return row;
}

publicRouter.get("/proof/:slug", async (req, res) => {
  res.json(await publicProof(req.params.slug));
});

publicRouter.get("/resume/:slug", async (req, res) => {
  const { user } = await visibleProfile(req.params.slug.replace(/\.pdf$/, ""));
  const file = await readResume(user.id);
  if (!file) throw notFound("No resume uploaded");
  res.removeHeader("content-security-policy"); // it stops some browsers from showing a PDF
  res.set({ "content-type": "application/pdf", "content-disposition": `inline; filename="${user.publicSlug}-resume.pdf"`, "x-robots-tag": "noindex" }).send(file);
});

publicRouter.get("/:slug", async (req, res) => {
  const { user, profile: p } = await visibleProfile(req.params.slug);
  // Tailored view: ?for=<jobId> puts the projects that fit that job first
  const jobId = z.uuid().safeParse(req.query.for).data;
  const [job] = jobId ? await db.select().from(schema.jobs).where(and(eq(schema.jobs.id, jobId), openTo(user.id))) : [];
  const projects = job ? rankProjects(p.projects, `${job.title} ${job.description}`).map((r) => r.project) : p.projects;
  res.json({
    name: user.name,
    slug: user.publicSlug,
    headline: p.headline,
    summary: p.summary,
    skills: p.skills,
    projects: projects.map((x) => ({ ...x, url: webAddress(x.url) })),
    experience: p.experience,
    education: p.education,
    links: links(p.links),
    experienceLevel: p.experienceLevel,
    targetRoles: p.targetRoles,
    hasResume: Boolean(p.resumeFileName),
    tailoredFor: job ? [spokenRole(job.title, p.targetRoles as TargetRole[], job.companyName), job.companyName].filter(Boolean).join(" at ") : null,
  });
});
