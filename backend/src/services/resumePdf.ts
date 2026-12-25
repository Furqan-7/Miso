import { fromTo, type TailoredResume } from "shared";
import { webAddress } from "../lib/http";
import { BOLD, deepPrintable, INK, LEFT, openPdf, REGULAR, SOFT } from "../lib/pdfPage";

export interface ResumeOwner {
  name: string;
  email: string;
  phone?: string | null;
  links: { github?: string; linkedin?: string; portfolio?: string };
}

/** One column, real text and plain headings: easy to read for people and for hiring software. */
export async function resumePdf(resume: TailoredResume, person: ResumeOwner): Promise<Buffer> {
  const r = deepPrintable(resume);
  const who = deepPrintable(person);
  const { doc, width, room, text, heading, list, finish } = openPdf(
    { title: `${who.name}, resume`, author: who.name },
    [who, r.headline, r.summary?.text, r.skills, r.experience, r.projects, r.education],
    "Use your own resume file for this one.",
  );
  const bullets = (lines: { text: string }[]) => list(lines.map((l) => l.text));
  /** Title on the left, dates on the right. On two lines when they don't fit on one. */
  const entry = (title: string, dates: string, link?: string) => {
    room(30);
    doc.font(REGULAR).fontSize(9);
    const w = dates ? doc.widthOfString(dates) + 14 : 0;
    doc.font(BOLD).fontSize(10);
    if (!dates || doc.widthOfString(title) + w > width) {
      text(title, { size: 10, bold: true, link });
      if (dates) text(dates, { size: 9, color: SOFT });
      return;
    }
    const y = doc.y;
    doc.fillColor(INK).text(title, LEFT, y, { width: width - w, lineBreak: false, ...(link ? { link } : {}) });
    doc.font(REGULAR).fontSize(9).fillColor(SOFT).text(dates, LEFT + width - w, y + 1, { width: w, align: "right", lineBreak: false });
    doc.x = LEFT;
    doc.y = y + 15;
  };

  text(who.name, { size: 19, bold: true, gap: 2 });
  if (r.headline) text(r.headline, { size: 10.5, color: SOFT, gap: 1 });
  text([who.email, who.phone, ...shortLinks(who.links).map((l) => l.text)].filter(Boolean).join("  |  "), { size: 9, color: SOFT });

  if (r.summary?.text) {
    heading("Summary");
    text(r.summary.text);
  }
  if (r.skills.length) {
    heading("Skills");
    text(r.skills.join(", "));
  }
  if (r.experience.length) {
    heading("Experience");
    for (const e of r.experience) {
      entry([e.title, e.company].filter(Boolean).join(", "), fromTo(e.start, e.end));
      bullets(e.lines);
      doc.y += 4;
    }
  }
  if (r.projects.length) {
    heading("Projects");
    for (const p of r.projects) {
      entry(p.name, "", webAddress(p.url));
      if (p.technologies.length) text(p.technologies.join(", "), { size: 9, color: SOFT, gap: 1 });
      bullets(p.lines);
      doc.y += 4;
    }
  }
  if (r.education.length) {
    heading("Education");
    for (const e of r.education) {
      entry([[e.degree, e.field].filter(Boolean).join(" in "), e.institution].filter(Boolean).join(", "), fromTo(e.start, e.end));
      if (e.grade) text(e.grade, { size: 9, color: SOFT });
      doc.y += 2;
    }
  }
  return finish();
}

/** The person's own pages, as they're written on paper. */
export const shortLinks = (links: ResumeOwner["links"]) =>
  Object.values(links)
    .map((l) => webAddress(l))
    .filter((l): l is string => Boolean(l))
    .map((url) => ({ url, text: url.replace(/^https?:\/\/(?:www\.)?/, "").replace(/\/$/, "") }));
