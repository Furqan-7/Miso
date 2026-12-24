import { createRequire } from "node:module";
import PDFDocument from "pdfkit";
import type { TailoredResume } from "shared";
import { HttpError } from "../lib/errors";
import { webAddress } from "../lib/http";

const require = createRequire(import.meta.url);
const REGULAR = require.resolve("dejavu-fonts-ttf/ttf/DejaVuSans.ttf");
const BOLD = require.resolve("dejavu-fonts-ttf/ttf/DejaVuSans-Bold.ttf");

export interface ResumeOwner {
  name: string;
  email: string;
  phone?: string | null;
  links: { github?: string; linkedin?: string; portfolio?: string };
}

const INK = "#111111";
const SOFT = "#555555";
const LEFT = 52;

type Doc = InstanceType<typeof PDFDocument>;
/** The font can't draw every script. A resume with boxes instead of letters must never go out. */
function missingLetters(doc: Doc, text: string): string[] {
  const { font } = (doc as unknown as { _font: { font: { hasGlyphForCodePoint(c: number): boolean } } })._font;
  return [...new Set([...text].filter((c) => !/\s/.test(c) && !font.hasGlyphForCodePoint(c.codePointAt(0)!)))];
}

/** Control characters and emoji have no place on a printed page. */
const printable = (s: string) => s.normalize("NFC").replace(/[\p{Extended_Pictographic}\u200d\ufe0f]/gu, "").replace(/[\u0000-\u001f\u007f\u00ad\u200b]+/g, " ").replace(/ {2,}/g, " ").trim();
const deep = <T>(v: T): T => (typeof v === "string" ? printable(v) : Array.isArray(v) ? v.map(deep) : v && typeof v === "object" ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, deep(x)])) : v) as T;

/** One column, real text and plain headings: easy to read for people and for hiring software. */
export async function resumePdf(resume: TailoredResume, person: ResumeOwner): Promise<Buffer> {
  const r = deep(resume);
  const who = deep(person);
  const doc = new PDFDocument({ size: "A4", margins: { top: 46, bottom: 46, left: LEFT, right: LEFT }, info: { Title: `${who.name}, resume`, Author: who.name }, lang: "en" });
  const parts: Buffer[] = [];
  const done = new Promise<Buffer>((resolve, reject) => {
    doc.on("data", (b: Buffer) => parts.push(b));
    doc.on("end", () => resolve(Buffer.concat(parts)));
    doc.on("error", reject);
  });
  doc.font(BOLD).font(REGULAR);
  const missing = missingLetters(doc, JSON.stringify([who, r.headline, r.summary?.text, r.skills, r.experience, r.projects, r.education]));
  if (missing.length) throw new HttpError(422, `The PDF can't show these letters yet: ${missing.slice(0, 8).join(" ")}. Use your own resume file for this one.`);

  const width = doc.page.width - LEFT * 2;
  const bottom = () => doc.page.height - 46;
  const room = (h: number) => {
    if (doc.y + h > bottom()) doc.addPage();
  };
  const text = (s: string, o: { size?: number; bold?: boolean; color?: string; gap?: number; link?: string } = {}) => {
    doc.font(o.bold ? BOLD : REGULAR).fontSize(o.size ?? 9.5).fillColor(o.color ?? INK);
    room(doc.heightOfString(s, { width }));
    doc.text(s, LEFT, doc.y, { width, lineGap: 1.5, ...(o.link ? { link: o.link } : {}) });
    if (o.gap) doc.y += o.gap;
  };
  const heading = (s: string) => {
    doc.y += 9;
    room(44); // never a heading alone at the foot of a page
    text(s.toUpperCase(), { size: 9.5, bold: true, gap: 2 });
    doc.moveTo(LEFT, doc.y).lineTo(LEFT + width, doc.y).lineWidth(0.6).strokeColor("#bbbbbb").stroke();
    doc.y += 5;
  };
  const bullets = (lines: { text: string }[]) => {
    for (const l of lines) {
      doc.font(REGULAR).fontSize(9.5).fillColor(INK);
      room(doc.heightOfString(l.text, { width: width - 12 }));
      const y = doc.y;
      doc.text("•", LEFT + 1, y, { width: 10, lineBreak: false });
      doc.text(l.text, LEFT + 12, y, { width: width - 12, lineGap: 1.5 });
      doc.y += 1.5;
    }
  };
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
  const span = (a?: string, b?: string) => [a, b].filter(Boolean).join(" to ");

  text(who.name, { size: 19, bold: true, gap: 2 });
  if (r.headline) text(r.headline, { size: 10.5, color: SOFT, gap: 1 });
  const links = Object.values(who.links).map((l) => webAddress(l)).filter((l): l is string => Boolean(l));
  text([who.email, who.phone, ...links.map((l) => l.replace(/^https?:\/\/(?:www\.)?/, "").replace(/\/$/, ""))].filter(Boolean).join("  |  "), { size: 9, color: SOFT });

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
      entry([e.title, e.company].filter(Boolean).join(", "), span(e.start, e.end));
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
      entry([[e.degree, e.field].filter(Boolean).join(" in "), e.institution].filter(Boolean).join(", "), span(e.start, e.end));
      if (e.grade) text(e.grade, { size: 9, color: SOFT });
      doc.y += 2;
    }
  }
  doc.end();
  return done;
}
