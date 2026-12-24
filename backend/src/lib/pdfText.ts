/**
 * The text of a resume PDF the way it looks on the page. A PDF only says where each piece of text stands,
 * so bullets, columns, wrapped lines and the links behind words have to be worked out from the positions.
 */
import "./polyfills"; // must load before pdf.js (see file)
import { knownSkill, sectionOf } from "shared";

/** More than any resume has. What goes beyond isn't read. */
const MAX_PAGES = 30;
const MAX_PIECES = 20_000;

interface Piece {
  text: string;
  x: number;
  right: number;
  size: number;
  font: string;
  links: string[];
}
interface Row {
  page: number;
  /** Where text ends on this page if its margins are the same left and right. */
  edge: number;
  y: number;
  size: number;
  left: number;
  right: number;
  pieces: Piece[];
}
/** A row put into words: cells are what a wide gap keeps apart. */
interface Line extends Row {
  text: string;
  /** Starts with a bullet sign. */
  sign: boolean;
  x: number;
  /** Where its last cell starts. */
  cellX: number;
  /** Where the words start, after the sign. */
  wordsX: number;
  level: number;
}

export interface PdfText {
  /** Bullets as "• " (two spaces deeper for each level), wide gaps as tabs, links as "GitHub (https://…)". */
  text: string;
  /** The biggest words on the first page: nearly always the name. */
  biggest?: string;
  links: { words: string; url: string }[];
}

/** Bullet signs, also the way Word's Symbol and Wingdings fonts come out. */
const SIGN = /^(?:[•●▪◦‣○■□▫·➢➤➔✓✔»*§\uF0A7\uF0B7\uF0D8\uF0FC\uF076\uFFFD]\s*|[-–—Øüolnqv]\s+(?=[\p{Lu}\d]))(?=\S)/u;
const LABEL = /^\p{L}[\p{L} &/+-]{1,30}:/u;
/** "real-" at the end of a line is "real-time" on the next one. "devel-" is "development". */
const KEEPS_ITS_HYPHEN = /(?:^|[^\p{L}])(?:\p{Lu}+|real|full|end|to|front|back|cross|multi|open|co|pre|role|data|user|high|low|event|object|third|state|of|the|sub|in|on|off|peer|self|web|cloud|server|client|key|token|long|short|large|small|first|second|hands|well|day|time|test|type|non|e|per|part|cost|rule|single|two|three|four|decision|problem|cutting|industry|award)-$/iu;

const address = (url: string) => url.replace(/^(?:https?:\/\/|mailto:)?(?:www\.)?/i, "").replace(/\/$/, "").toLowerCase();

/** The pieces of a page as rows, in the order they were drawn: one column after the other. */
function rowsOf(items: { str?: string; transform?: number[]; width?: number; height?: number; fontName?: string }[], page: number, view: number[]): Row[] {
  const rows: Row[] = [];
  for (const { str, transform, width = 0, height = 0, fontName = "" } of items) {
    if (!str?.trim() || !transform) continue;
    const [a, b, c, d, x, y] = transform;
    if (Math.abs(b) > Math.abs(a)) continue; // sideways
    const size = Math.hypot(c, d) || height || 10;
    const piece: Piece = { text: str, x, right: x + width, size, font: fontName, links: [] };
    const beside = (r: Row) => Math.abs(r.y - y) < 0.5 * Math.min(size, r.size) || (Math.abs(r.y - y) < 0.5 * Math.max(size, r.size) && size !== r.size);
    const fits = (r: Row) => x >= r.right - 0.5 * size || piece.right <= r.left + 0.5 * size;
    const last = rows[rows.length - 1];
    // Bold made by printing the same words twice
    if (last && beside(last) && last.pieces.slice(-50).some((p) => p.text === str && Math.abs(p.x - x) < 0.2 * size)) continue;
    // In a table, a cell of two lines comes before the next cell of the row
    const row = last && beside(last) && fits(last) ? last : rows.slice(-5, -1).reverse().find((r) => beside(r) && x >= r.right && r.pieces.some((p, i) => i > 0 && p.x - r.pieces[i - 1].right > 1.8 * r.size));
    if (!row) rows.push({ page, edge: 0, y, size, left: x, right: piece.right, pieces: [piece] });
    else {
      row.pieces.push(piece);
      Object.assign(row, { size: Math.max(row.size, size), left: Math.min(row.left, x), right: Math.max(row.right, piece.right) });
    }
  }
  const left = Math.min(...rows.map((r) => r.left));
  return rows.map((r) => ({ ...r, edge: view[2] - (left - view[0]) }));
}

/** Puts an address behind the words that link to it. */
function linkUp(rows: Row[], notes: { subtype?: string; url?: string; rect?: number[] }[]): PdfText["links"] {
  return notes.flatMap(({ subtype, url, rect }) => {
    if (subtype !== "Link" || !url || !rect || !/^(?:https?|mailto):/i.test(url)) return [];
    const [left, right] = [Math.min(rect[0], rect[2]), Math.max(rect[0], rect[2])];
    const [low, high] = [Math.min(rect[1], rect[3]), Math.max(rect[1], rect[3])];
    const row = rows.find((r) => r.y >= low - 1 && r.y <= high);
    const under = row?.pieces.filter((p) => Math.min(p.right, right) - Math.max(p.x, left) > 0.3 * Math.min(p.right - p.x, right - left)) ?? [];
    if (!under.length) return [];
    const words = under.map((p) => p.text.trim()).join(" ");
    if (!address(row!.pieces.map((p) => p.text).join("")).includes(address(url))) under[under.length - 1].links.push(url.replace(/^mailto:([^?]*).*/i, "$1"));
    return [{ words, url }];
  });
}

function toLine(row: Row): Line[] {
  const pieces = [...row.pieces].sort((a, b) => a.x - b.x);
  let text = "";
  let cellX = pieces[0].x;
  for (let i = 0; i < pieces.length; i++) {
    const [p, before] = [pieces[i], pieces[i - 1]];
    const gap = before ? p.x - before.right : 0;
    const said = p.text.trim() + p.links.map((l) => ` (${l})`).join("");
    const wide = gap > 1.8 * row.size && !(text.length === 1 && SIGN.test(`${text} X`)) ? "\t" : "";
    if (wide) cellX = p.x;
    // Some designs put the heading beside its section
    const heading = wide ? sectionOf(text) : null;
    if (heading && !(heading === "other" && knownSkill(p.text.split(",")[0]))) return [...toLine({ ...row, pieces: pieces.slice(0, i) }), ...toLine({ ...row, pieces: pieces.slice(i) })];
    text += before ? (wide || (gap > 0.12 * row.size || /\s$/.test(before.text) || /^\s/.test(p.text) || before.links.length ? " " : "")) + said : said;
  }
  if (/^(?:page\s*)?\d{1,2}(?:\s*(?:of|\/)\s*\d{1,2})?$/i.test(text)) return []; // page numbers
  const sign = SIGN.test(text);
  const wordsX = !sign ? pieces[0].x : pieces[0].text.trim().length === 1 && pieces[1] ? pieces[1].x : pieces[0].x + row.size;
  return [{ ...row, pieces, text: sign ? text.replace(SIGN, "") : text, sign, wordsX, x: pieces[0].x, right: Math.max(...pieces.map((p) => p.right)), cellX, level: 0 }];
}

/** Nobody ends a sentence on one of these, so the next line belongs to it. */
const CARRIES_ON = /(?:[,;&(/-]|\b(?:and|or|the|an?|using|via|that|which|as|into|per))$/i;
/** These can end one too: "the model that 200k orders depend on". */
const MAY_CARRY_ON = /\b(?:with|for|to|of|in|on|at|by|from|over)$/i;

/** Whether `next` is only the rest of `line`, which didn't fit. The lines around it end at `longest`, those of plain text at `column`. */
function wrapped(line: Line, next: Line, { longest, column }: { longest: number; column: number }): boolean {
  const down = line.y - next.y;
  const [end, start] = [line.pieces[line.pieces.length - 1], next.pieces[0]];
  if (next.page !== line.page || next.sign || down < 0.5 * line.size || down > 2 * line.size || Math.abs(next.size - line.size) > 0.1 * line.size) return false;
  if (LABEL.test(next.text) || next.text.includes("\t") || sectionOf(next.text) || sectionOf(line.text)) return false;
  if (next.x < line.cellX - 0.6 * line.size || next.x > line.cellX + (line.sign ? 3 : 0.6) * line.size) return false;
  const [first] = next.text.split(/\s/);
  const word = ((start.right - start.x) * first.length) / Math.max(1, start.text.length);
  if (CARRIES_ON.test(line.text) || (/^(?:\p{Ll}(?!\p{Lu})|\()/u.test(first) && !/@|\.\p{L}{2}/u.test(first))) return line.right + word > column - line.size;
  if (MAY_CARRY_ON.test(line.text)) return line.right + word > longest - line.size;
  // It starts like a new line, so it only belongs here if the first word really had no room left
  return line.text.length > 45 && end.font === start.font && line.right + word > Math.max(longest, line.edge) - line.size;
}

function join(line: Line, next: Line): void {
  const [end, start] = [line.text.split(/\s/).pop()!, next.text];
  const inAddress = /^(?:https?:\/\/|www\.|[\w-]+\.[a-z]{2,}\/)\S*[-/_.=&?]$/i.test(end);
  if (inAddress || (/[\p{L}\d]-$/u.test(line.text) && (KEEPS_ITS_HYPHEN.test(line.text) || !/^\p{Ll}/u.test(start)))) line.text += start;
  else if (/\p{L}{2}-$/u.test(line.text) && /^\p{Ll}/u.test(start)) line.text = line.text.slice(0, -1) + start;
  else line.text += ` ${start}`;
  Object.assign(line, { y: next.y, right: next.right, pieces: next.pieces, cellX: line.sign ? line.cellX : next.x });
}

/** Finds the lists: lines that stand further in than the rest of their section, with or without a sign. */
function setLevels(lines: Line[]): void {
  const sections: Line[][] = [];
  let open = false;
  lines.forEach((l, i) => {
    const heading = !l.sign && sectionOf(l.text) !== null;
    // Back up on the same page is the next column
    if (heading || (i && l.page === lines[i - 1].page && l.y > lines[i - 1].y + 2 * l.size)) open = heading;
    if (heading) sections.push([]);
    else if (open) sections[sections.length - 1].push(l);
  });
  const near = (l: Line, x: number) => Math.abs(l.x - x) < 0.5 * l.size;
  const edge = Math.max(0, ...lines.map((l) => l.right));
  const onTheRight = (l: Line) => l.right > edge - l.size && l.x > edge / 2;
  const lists: number[] = [];
  const base = (s: Line[]) => Math.min(...s.filter((l) => !onTheRight(l)).map((l) => l.x));
  for (const s of sections) {
    const from = base(s);
    for (const l of s) if (!l.sign && !onTheRight(l) && l.x > from + 0.7 * l.size && !lists.some((x) => near(l, x))) lists.push(l.x);
  }
  for (const s of sections) {
    const from = base(s);
    // A section that is one list from top to bottom: the same indent is a list elsewhere
    // What stands right under the words of an item with a sign goes on with that item
    const under = (l: Line) => s.some((o) => o.sign && Math.abs(o.wordsX - l.x) < 0.6 * l.size);
    const items = s.filter((l) => l.sign || (!onTheRight(l) && !under(l) && (l.x > from + 0.7 * l.size || lists.some((x) => near(l, x)))));
    const depths: number[] = [];
    for (const l of [...items].sort((a, b) => a.x - b.x)) if (!depths.some((x) => near(l, x))) depths.push(l.x);
    for (const l of items) l.level = depths.findIndex((x) => near(l, x)) + 1;
  }
  for (const l of lines) if (l.sign && !l.level) l.level = 1;
}

/** Only for the process that reads PDFs: everybody else calls `readPdf` in pdf.ts. */
export async function textOf(file: Uint8Array): Promise<PdfText> {
  const { getDocumentProxy } = await import("unpdf");
  const pdf = await getDocumentProxy(new Uint8Array(file));
  const rows: Row[] = [];
  let left = MAX_PIECES;
  const links: PdfText["links"] = [];
  try {
    for (let n = 1; n <= Math.min(pdf.numPages, MAX_PAGES) && left > 0; n++) {
      const page = await pdf.getPage(n);
      const items: Parameters<typeof rowsOf>[0] = [];
      const pieces = page.streamTextContent().getReader();
      for (let more = await pieces.read(); !more.done; more = await pieces.read()) {
        items.push(...more.value.items);
        if (items.length < left) continue;
        await pieces.cancel(new Error("That's enough"));
        break;
      }
      left -= items.length;
      const found = rowsOf(items, n, page.view);
      links.push(...linkUp(found, await page.getAnnotations().catch(() => [])));
      rows.push(...found);
    }
  } finally {
    await pdf.loadingTask.destroy();
  }
  const all = rows.flatMap(toLine);
  const heading = all.findIndex((l) => sectionOf(l.text));
  const body = heading < 0 ? [] : all.slice(heading);
  const around = (l: Line) => {
    const near = (body.length ? body : all).filter((r) => Math.abs(r.x - l.x) < 8 * l.size);
    // Dates on the right often stand further out than the text ever goes
    return { longest: Math.max(...near.map((r) => r.right), 0), column: Math.max(...near.filter((r) => !r.text.includes("\t")).map((r) => r.right), 0) };
  };

  // A first and a last name in two big lines are one name
  const top = Math.max(0, ...all.filter((l) => l.page === 1 && /\p{L}{2}/u.test(l.text)).map((l) => l.size));
  const usual = all.map((l) => l.size).sort((a, b) => a - b)[all.length >> 1] ?? 0;
  const big = (l: Line) => l.page === 1 && l.size > 0.97 * top && top > 1.25 * usual && l.text.length < 40;

  const lines: Line[] = [];
  for (const l of all) {
    const before = lines[lines.length - 1];
    if (before && big(before) && big(l) && !sectionOf(l.text) && !sectionOf(before.text)) before.text += ` ${l.text}`;
    else if (before && wrapped(before, l, around(before))) join(before, l);
    else lines.push(l);
  }
  setLevels(lines);
  return {
    text: lines.map((l) => (l.level ? `${"  ".repeat(l.level - 1)}• ${l.text}` : l.text)).join("\n"),
    biggest: lines.find(big)?.text,
    links,
  };
}
