import { createRequire } from "node:module";
import PDFDocument from "pdfkit";
import { HttpError } from "./errors";

const require = createRequire(import.meta.url);
export const REGULAR = require.resolve("dejavu-fonts-ttf/ttf/DejaVuSans.ttf");
export const BOLD = require.resolve("dejavu-fonts-ttf/ttf/DejaVuSans-Bold.ttf");

export const INK = "#111111";
export const SOFT = "#555555";
export const LEFT = 52;
const EDGE = 46;

type Doc = InstanceType<typeof PDFDocument>;
/** The font can't draw every script. A page with boxes instead of letters must never go out. */
function missingLetters(doc: Doc, text: string): string[] {
  const { font } = (doc as unknown as { _font: { font: { hasGlyphForCodePoint(c: number): boolean } } })._font;
  return [...new Set([...text].filter((c) => !/\s/.test(c) && !font.hasGlyphForCodePoint(c.codePointAt(0)!)))];
}

/** Control characters and emoji have no place on a printed page. */
const printable = (s: string) => s.normalize("NFC").replace(/[\p{Extended_Pictographic}\u200d\ufe0f]/gu, "").replace(/[\u0000-\u001f\u007f\u00ad\u200b]+/g, " ").replace(/ {2,}/g, " ").trim();
export const deepPrintable = <T>(v: T): T =>
  (typeof v === "string" ? printable(v) : Array.isArray(v) ? v.map(deepPrintable) : v && typeof v === "object" ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, deepPrintable(x)])) : v) as T;

export interface TextStyle {
  size?: number;
  bold?: boolean;
  color?: string;
  gap?: number;
  link?: string;
}

/**
 * One column of real text on A4, easy to read for people and for software. `content` is everything that will
 * be printed, checked before anything is; `hint` says what to do when a letter can't be shown.
 */
export function openPdf(info: { title: string; author: string }, content: unknown, hint: string) {
  // With its own first font pdfkit looks for files that the packed laptop version doesn't have
  const doc = new PDFDocument({ font: REGULAR, size: "A4", margins: { top: EDGE, bottom: EDGE, left: LEFT, right: LEFT }, info: { Title: info.title, Author: info.author }, lang: "en" });
  const parts: Buffer[] = [];
  const done = new Promise<Buffer>((resolve, reject) => {
    doc.on("data", (b: Buffer) => parts.push(b));
    doc.on("end", () => resolve(Buffer.concat(parts)));
    doc.on("error", reject);
  });
  doc.font(BOLD).font(REGULAR);
  const missing = missingLetters(doc, JSON.stringify(content));
  if (missing.length) throw new HttpError(422, `The PDF can't show these letters yet: ${missing.slice(0, 8).join(" ")}. ${hint}`);

  const width = doc.page.width - LEFT * 2;
  const bottom = () => doc.page.height - EDGE;
  const room = (h: number) => {
    if (doc.y + h > bottom()) doc.addPage();
  };
  const text = (s: string, o: TextStyle = {}) => {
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
  const list = (lines: string[], { mark = () => "•", size = 9.5, indent = 12 }: { mark?: (i: number) => string; size?: number; indent?: number } = {}) => {
    for (const [i, line] of lines.entries()) {
      doc.font(REGULAR).fontSize(size).fillColor(INK);
      room(doc.heightOfString(line, { width: width - indent }));
      const y = doc.y;
      doc.text(mark(i), LEFT + 1, y, { width: indent - 2, lineBreak: false });
      doc.text(line, LEFT + indent, y, { width: width - indent, lineGap: 1.5 });
      doc.y += 1.5;
    }
  };
  return {
    doc,
    width,
    room,
    text,
    heading,
    list,
    finish: () => {
      doc.end();
      return done;
    },
  };
}
