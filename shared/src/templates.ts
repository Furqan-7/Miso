import { bestProject } from "./projectMatch";
import { greetingName } from "./safeText";
import { humanList } from "./scoring";
import type { EducationItem, ExperienceItem, Project, Tone } from "./types";

export interface EmailContext {
  sender: {
    name: string;
    headline?: string;
    summary?: string;
    skills: string[];
    projects: Project[];
    experience?: ExperienceItem[];
    education?: EducationItem[];
    yearsExperience?: number;
    links: { github?: string; portfolio?: string; linkedin?: string };
    experienceLevel: string;
    college?: string;
    /** When the user says they're free, in their own words. Never guessed. */
    availability?: string;
    bookingUrl?: string;
  };
  recipient: { name: string; firstName?: string; title?: string; role?: string; recentPosts?: { title: string; url?: string }[] };
  /** `recentNews` holds only headlines checked as good news about this company. */
  company: { name: string; product?: string; description?: string; industry?: string; website?: string; techStack?: string[]; recentNews?: { title: string; url?: string }[] };
  job?: { title: string; description?: string; url?: string };
  tone: Tone;
  step?: number; // 0 initial, 1.. follow-ups
  resumeUrl?: string;
  /** The email this one follows up on. */
  previous?: { subject: string; body: string };
  /** What they wrote back, when this is an answer. */
  received?: string;
  /** The user told us they sent the application form too. */
  applied?: boolean;
  /** Who suggested writing, when the user has a real introduction. */
  intro?: string;
  /** Page the user made for this company. */
  proof?: { title: string; url: string };
  /** Anything else the user told us that may be said. */
  facts?: string[];
}

export interface DraftEmail {
  subject: string;
  subjects: string[];
  body: string;
  projectUsed?: string;
}

function first(name: string, fallback?: string) {
  return fallback || greetingName(name) || "there";
}

/**
 * Deterministic writer used without an AI key (and in tests). Keeps emails short, and says only what
 * the profile, the job post and the company page say.
 */
export function templateEmail(ctx: EmailContext): DraftEmail {
  const fn = first(ctx.recipient.name, ctx.recipient.firstName);
  const target = `${ctx.job?.title ?? ""} ${ctx.job?.description ?? ""} ${ctx.company.product ?? ""} ${(ctx.company.techStack ?? []).join(" ")}`;
  const match = bestProject(ctx.sender.projects, target);
  const project = match?.project;
  const overlap = match?.overlap.length ? match.overlap : ctx.sender.skills.filter((s) => (ctx.company.techStack ?? []).includes(s)).slice(0, 3);
  const role = ctx.job?.title ?? (ctx.sender.experienceLevel === "fresher" ? "an internship or junior role" : "an engineering role");
  const theRole = ctx.job ? `the ${role} role` : role;
  const hook = ctx.recipient.recentPosts?.[0]
    ? `I came across your post "${ctx.recipient.recentPosts[0].title}"`
    : ctx.job
      ? `I saw the ${ctx.job.title} opening at ${ctx.company.name}`
      : ctx.company.product
        ? `I came across ${ctx.company.name}'s ${ctx.company.product}`
        : `I came across ${ctx.company.name}`;
  const projectLine = project
    ? `I built ${project.name}${project.description ? ` (${lowerFirst(project.description.split(/[.!](?:\s|$)/)[0].trim())})` : ""}${overlap.length ? ` with ${humanList(overlap.slice(0, 3))}` : ""}.`
    : `I work mostly with ${humanList(ctx.sender.skills.slice(0, 4))}.`;
  const links = [ctx.sender.links.portfolio, ctx.sender.links.github].filter(Boolean) as string[];
  const linkLine = [
    ctx.proof ? `I also put together a short page for ${ctx.company.name}: ${ctx.proof.url}` : "",
    ctx.resumeUrl ? `Resume: ${ctx.resumeUrl}` : links.length ? `Work: ${links[0]}` : "",
  ].filter(Boolean).join("\n");
  const opener = [ctx.intro ? `${ctx.intro} suggested I write to you.` : "", `${hook}${ctx.applied ? " and sent my application through the form" : ""}.`].filter(Boolean).join(" ");

  if ((ctx.step ?? 0) > 0) {
    const followups = [
      `Hi ${fn},\n\nBumping this in case it got buried. I'd still love to help with ${theRole} at ${ctx.company.name}. Happy to do a small trial task if that's easier.\n\n${ctx.sender.name}`,
      `Hi ${fn},\n\nOne more idea: ${project ? `I could walk you through ${project.name} in 15 minutes` : "I could show you a quick demo of my work"}. If the timing isn't right, no worries at all.\n\n${ctx.sender.name}`,
      `Hi ${fn},\n\nI'll stop here so I don't crowd your inbox. If ${theRole} opens up later at ${ctx.company.name}, I'd love to be considered.\n\nThanks,\n${ctx.sender.name}`,
    ];
    const body = followups[Math.min(ctx.step! - 1, followups.length - 1)];
    const subject = ctx.previous ? (/^re:/i.test(ctx.previous.subject) ? ctx.previous.subject : `Re: ${ctx.previous.subject}`) : `Re: ${role} at ${ctx.company.name}`;
    return { subject, subjects: [subject], body, projectUsed: project?.name };
  }

  let body: string;
  if (ctx.tone === "formal") {
    body = `Dear ${fn},\n\n${opener} I'm writing to express my interest in ${theRole}.\n\n${projectLine}\n\nI would welcome the chance to discuss how I could contribute.\n\n${linkLine}\n\nKind regards,\n${ctx.sender.name}`;
  } else if (ctx.tone === "founder") {
    body = `Hey ${fn},\n\n${opener} I like building things too: ${projectLine.startsWith("I ") ? projectLine : lowerFirst(projectLine)}\n\nI'd love to help ${ctx.company.name} ship faster. Worth a 15-min chat this week?\n\n${linkLine}\n\n${ctx.sender.name}`;
  } else {
    body = `Hi ${fn},\n\n${opener} ${projectLine}\n\nI'd love to be considered for ${theRole}. Open to a quick call?\n\n${linkLine}\n\nThanks,\n${ctx.sender.name}`;
  }
  body = body.replace(/\n{3,}/g, "\n\n").replace(/ \n/g, "\n");

  const subjects = subjectLines(ctx, { project: project?.name, overlap });
  return { subject: subjects[0], subjects, body, projectUsed: project?.name };
}

/**
 * Subject ideas in a fixed order, so an A/B test compares two approaches ("shows my project" against
 * "names the role") and not two random lines.
 */
export const SUBJECT_STRATEGIES = { A: "Leads with your project", B: "Names the role and company" } as const;

export function subjectLines(ctx: EmailContext, opts: { project?: string; overlap?: string[] } = {}): string[] {
  const role = ctx.job?.title ?? (ctx.sender.experienceLevel === "fresher" ? "Internship" : "Engineering role");
  const fn = greetingName(ctx.recipient.name);
  return [
    opts.project ? `${ctx.sender.experienceLevel === "fresher" ? "Intern" : "Engineer"} who built ${opts.project}` : `${humanList(ctx.sender.skills.slice(0, 2)) || "Engineer"} for ${ctx.company.name}`,
    `${role} at ${ctx.company.name}`,
    `Question about ${ctx.company.name}'s ${ctx.company.product && ctx.company.product.length < 30 ? ctx.company.product : "team"}`,
    opts.overlap?.length ? `${humanList(opts.overlap.slice(0, 2))} dev for ${ctx.company.name}?` : `Can I help ${ctx.company.name}?`,
    fn ? `${fn}, about ${role}` : `About ${role}`,
  ].map((s) => (s.length > 70 ? `${s.slice(0, 67).trimEnd()}...` : s));
}

function lowerFirst(s: string) {
  // "RAG chatbot" and "AI tool" keep their capitals
  return /^\p{Lu}-?\p{Ll}/u.test(s) || /^A /.test(s) ? s.charAt(0).toLowerCase() + s.slice(1) : s;
}

/** LinkedIn connection notes are capped at 300 characters. */
export function templateLinkedInNote(ctx: EmailContext): string {
  const fn = first(ctx.recipient.name, ctx.recipient.firstName);
  const match = bestProject(ctx.sender.projects, `${ctx.job?.title ?? ""} ${ctx.company.product ?? ""} ${(ctx.company.techStack ?? []).join(" ")}`);
  const about = ctx.job ? ` about the ${ctx.job.title} role` : "";
  const long = `Hi ${fn}, I'm ${ctx.sender.name}${ctx.sender.headline ? `, ${ctx.sender.headline}` : ""}. ${match ? `I built ${match.project.name}${match.overlap.length ? ` with ${humanList(match.overlap.slice(0, 2))}` : ""}.` : `I came across ${ctx.company.name}.`} Would love to connect${about}!`;
  // Too long: say less, never cut a sentence in half
  const options = [long, `Hi ${fn}, I'm ${ctx.sender.name}.${match ? ` I built ${match.project.name}.` : ""} Would love to connect${about}!`, `Hi ${fn}, I'm ${ctx.sender.name}. Would love to connect!`];
  return options.find((o) => o.length <= 300) ?? options[2].slice(0, 300);
}

/**
 * Ask somebody the user knows for an introduction: short, easy to say no to, and with a part they can
 * forward as it is. The user sends it themselves. `ctx.recipient` is the person being asked.
 */
export function templateIntroAsk(ctx: EmailContext, about: { worksThere: boolean; contact?: { name: string; title?: string | null } }): string {
  const match = bestProject(ctx.sender.projects, `${ctx.job?.title ?? ""} ${ctx.job?.description ?? ""} ${ctx.company.product ?? ""} ${(ctx.company.techStack ?? []).join(" ")}`);
  const role = ctx.job ? `the ${ctx.job.title} role` : ctx.sender.experienceLevel === "fresher" ? "an internship or junior role" : "an engineering role";
  const who = about.contact ? `${about.contact.name}${about.contact.title ? ` (${about.contact.title})` : ""}` : "whoever is hiring for it";
  const built = match ? ` I built ${match.project.name}${match.overlap.length ? ` with ${humanList(match.overlap.slice(0, 3))}` : ""}.` : ctx.sender.skills.length ? ` I work with ${humanList(ctx.sender.skills.slice(0, 4))}.` : "";
  const links = [ctx.job?.url ? `The job: ${ctx.job.url}` : "", ctx.resumeUrl ? `My resume: ${ctx.resumeUrl}` : ""].filter(Boolean);
  return [
    `Hi ${first(ctx.recipient.name, ctx.recipient.firstName)},`,
    "",
    `I'd like to work on ${role} at ${ctx.company.name}, and ${about.worksThere ? "I saw that you work there" : "I thought of you because you know people there"}. Would you be comfortable introducing me to ${who}? No worries at all if not.`,
    "",
    "Here's a note you can forward:",
    "",
    `I'm ${ctx.sender.name}${ctx.sender.headline ? `, ${ctx.sender.headline}` : ""}, and I'm interested in ${role} at ${ctx.company.name}.${built} I'd love a short call.`,
    ...links,
    "",
    "Thank you!",
    ctx.sender.name,
  ].join("\n");
}

export function templateCoverLetter(ctx: EmailContext): string {
  const match = bestProject(ctx.sender.projects, `${ctx.job?.title ?? ""} ${ctx.job?.description ?? ""}`);
  const skills = humanList(ctx.sender.skills.slice(0, 6));
  return [
    `Dear Hiring Team at ${ctx.company.name},`,
    ``,
    `I'm applying for the ${ctx.job?.title ?? "open engineering"} position.${skills ? ` I work with ${skills}.` : ""}${ctx.sender.college ? ` I studied at ${ctx.sender.college}.` : ""}`,
    ``,
    match
      ? `The most relevant thing I've built is ${match.project.name}: ${match.project.description.replace(/([^.!?])$/, "$1.")}${match.project.technologies.length ? ` It uses ${humanList(match.project.technologies.slice(0, 4))}.` : ""}`
      : `My resume has the details of my recent work.`,
    ``,
    `I'd like to bring this to ${ctx.company.name}${ctx.company.product ? ` and work on ${ctx.company.product}` : ""}.`,
    ``,
    `Thank you for your time. I'd welcome the chance to talk.`,
    ``,
    `Sincerely,`,
    ctx.sender.name,
  ].join("\n");
}
