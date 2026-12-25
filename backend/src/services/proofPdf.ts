import type { ProofContent } from "db/schema";
import { webAddress } from "../lib/http";
import { deepPrintable, openPdf, SOFT } from "../lib/pdfPage";
import { shortLinks, type ResumeOwner } from "./resumePdf";

const IDEA = { idea: "The idea", fix: "What I'd fix", demo: "What I built" } as const;
const paragraphs = (s: string) => s.split(/\n+/).map((p) => p.trim()).filter(Boolean);

export interface ProofFile {
  kind: keyof typeof IDEA;
  content: ProofContent;
  company: string;
  person: ResumeOwner & { headline?: string | null };
}

/** The page made for one company, as a file: the same words as on the web, for sending along or printing. */
export async function proofPdf(page: ProofFile): Promise<Buffer> {
  const c = deepPrintable({ ...page.content, idea: paragraphs(page.content.idea), noticed: paragraphs(page.content.noticed) });
  const { company, person } = deepPrintable({ company: page.company, person: page.person });
  const { doc, text, heading, list, finish } = openPdf(
    { title: `${c.headline} · ${person.name}`, author: person.name },
    [c, company, person],
    "Write them in Latin letters to send this page as a file.",
  );
  const body = { size: 10.5, gap: 5 };
  text(`For the team at ${company}`, { size: 9.5, color: SOFT, gap: 4 });
  text(c.headline, { size: 19, bold: true, gap: 3 });
  text(`By ${[person.name, person.headline].filter(Boolean).join(", ")}`, { size: 9.5, color: SOFT, gap: 4 });
  const demo = webAddress(c.demoUrl);
  if (demo) text(`Try the demo: ${demo}`, { ...body, link: demo });
  if (c.noticed.length) {
    heading("What I noticed");
    for (const p of c.noticed) text(p, body);
  }
  heading(IDEA[page.kind]);
  for (const p of c.idea) text(p, body);
  if (c.steps.length) {
    heading("How I'd start");
    list(c.steps, { mark: (i) => `${i + 1}.`, size: 10.5, indent: 20 });
    doc.y += 4;
  }
  if (c.project) {
    heading("Something close to it that I've built");
    text(c.project.name, { size: 10.5, bold: true, link: webAddress(c.project.url), gap: 1 });
    if (c.project.description) text(c.project.description, body);
    if (c.project.technologies.length) text(c.project.technologies.join(", "), { size: 9, color: SOFT });
  }
  doc.y += 14;
  text(person.email, { size: 9, color: SOFT });
  for (const l of shortLinks(person.links)) text(l.text, { size: 9, color: SOFT, link: l.url });
  return finish();
}
