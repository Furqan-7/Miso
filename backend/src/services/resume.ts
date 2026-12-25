import { parseResumeText, skillNames, withinReason, type ParsedResume } from "shared";
import { z } from "zod";
import { webAddress } from "../lib/http";
import { aiStructured, pdfBlock } from "../lib/llm";
import { logger } from "../lib/logger";
import { readPdf } from "../lib/pdf";
import type { PdfText } from "../lib/pdfText";
import { mentions } from "./enrich";

const ResumeSchema = z.object({
  name: z.string().optional(),
  email: z.string().optional(),
  phone: z.string().optional(),
  headline: z.string().optional(),
  summary: z.string().optional(),
  skills: z.array(z.string()),
  projects: z.array(
    z.object({
      name: z.string(),
      description: z.string(),
      technologies: z.array(z.string()),
      url: z.string().optional(),
      highlights: z.array(z.string()).optional(),
    }),
  ),
  experience: z.array(
    z.object({
      company: z.string(),
      title: z.string(),
      start: z.string().optional(),
      end: z.string().optional(),
      description: z.string().optional(),
      technologies: z.array(z.string()).optional(),
    }),
  ),
  education: z.array(
    z.object({
      institution: z.string(),
      degree: z.string().optional(),
      field: z.string().optional(),
      start: z.string().optional(),
      end: z.string().optional(),
      grade: z.string().optional(),
    }),
  ),
  links: z.object({ github: z.string().optional(), linkedin: z.string().optional(), portfolio: z.string().optional() }),
  yearsExperience: z.number(),
});

export const pdfToText = async (file: Buffer): Promise<string> => (await readPdf(file)).text;

const SYSTEM = `You extract structured data from resumes for a job-search assistant.
Rules:
- Only include facts present in the resume. Never invent employers, dates, or links.
- skills: concrete technologies, languages, frameworks and tools (e.g. "Next.js", "PostgreSQL"), under the name the resume uses, no soft skills.
- projects: each with a one-sentence description, its bullet points as highlights in the resume's own words, and the technologies it used.
- experience: the description is the bullet points in the resume's own words, each ending with a full stop.
- start and end: as written. A single date such as "Summer 2023" is both. end is "Present" only when the resume says it still goes on.
- yearsExperience: total full-time professional experience in years (internships count as 0), as a number.
- links: full URLs when present. portfolio is the person's own site, never the domain of their email address.`;

/**
 * Everything the emails say about someone starts here, so what the AI read has to be in the resume: an
 * employer, school, project or skill that isn't there is left out. A scan has no text to compare with.
 */
export function onlyWhatItSays(r: ParsedResume, text: string): ParsedResume {
  if (text.replace(/\s/g, "").length < 200) return r;
  const says = mentions(text);
  const tech = (list?: string[]) => list?.filter(says);
  // The domain of an email address isn't anybody's site
  const addresses = text.replace(/(?<![\w.+-])[\w.+-]+@[\w.-]+/g, " ").toLowerCase();
  const link = (url?: string) => (url && addresses.includes(url.replace(/^(?:https?:\/\/)?(?:www\.)?|\/+$/gi, "").toLowerCase()) ? url : undefined);
  return {
    ...r,
    links: { github: link(r.links.github), linkedin: link(r.links.linkedin), portfolio: link(r.links.portfolio) },
    skills: r.skills.filter(says),
    projects: r.projects.filter((p) => says(p.name)).map((p) => ({ ...p, url: link(p.url), technologies: tech(p.technologies) ?? [] })),
    experience: r.experience.filter((e) => says(e.company)).map((e) => ({ ...e, ...(e.technologies ? { technologies: tech(e.technologies) } : {}) })),
    education: r.education.filter((e) => says(e.institution)),
  };
}

export async function parseResume(input: { pdf?: Buffer; text?: string }): Promise<{ resume: ParsedResume; text: string; source: "ai" | "fallback" }> {
  let read: PdfText = { text: input.text ?? "", links: [] };
  if (input.pdf && !read.text) {
    try {
      read = await readPdf(input.pdf);
    } catch (e) {
      logger.warn("pdf text extraction failed", { error: String(e) });
    }
  }
  const text = withinReason(read.text);
  const heuristic = parseResumeText(text, { biggest: read.biggest });
  const links = read.links.map((l) => `- ${l.words}: ${l.url}`).join("\n").slice(0, 4000);
  const prompt = input.pdf
    ? [pdfBlock(input.pdf), { type: "text" as const, text: `Extract this resume.${links ? ` These words in it are links:\n<links>\n${links}\n</links>` : ""}` }]
    : `Extract this resume:\n\n<resume>\n${text}\n</resume>`;
  const { data, source } = await aiStructured({
    task: "resume",
    schema: ResumeSchema,
    system: SYSTEM,
    prompt,
    effort: "low",
    fallback: () => heuristic,
  });
  const found = source === "ai" ? onlyWhatItSays(data, text) : data;
  const resume: ParsedResume = {
    ...found,
    skills: skillNames(found.skills),
    projects: found.projects.map((p) => ({ ...p, url: webAddress(p.url) })),
    links: Object.fromEntries((["github", "linkedin", "portfolio"] as const).flatMap((k) => {
      const url = webAddress(found.links[k]) ?? webAddress(heuristic.links[k]);
      return url ? [[k, url]] : [];
    })),
  };
  return { resume, text, source };
}
