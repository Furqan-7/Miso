import { normalizeCompany } from "./dedupe";

export interface ConnectionRow {
  name: string;
  company: string;
  position: string;
  linkedinUrl?: string;
  email?: string;
  connectedOn?: string;
}

/** LinkedIn's own limit. */
export const MAX_CONNECTIONS = 30_000;

/** Small CSV reader: quoted fields, doubled quotes, line breaks inside quotes, CRLF, BOM. Empty rows are left out. */
export function parseCsv(text: string, max = Infinity): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let quoted = false;
  const endRow = () => {
    row.push(field.replace(/\r$/, ""));
    if (row.some((f) => f.trim())) rows.push(row);
    row = [];
    field = "";
  };
  const src = text.replace(/^\uFEFF/, "");
  for (let i = 0; i < src.length && rows.length < max; i++) {
    const c = src[i];
    if (quoted) {
      if (c === '"' && src[i + 1] === '"') {
        field += '"';
        i++;
      } else if (c === '"') quoted = false;
      else field += c;
    } else if (c === '"' && field === "") quoted = true;
    else if (c === ",") {
      row.push(field);
      field = "";
    } else if (c !== "\n") field += c;
    else if (field || row.length) endRow();
  }
  if (rows.length < max) endRow();
  return rows;
}

const NAME = ["name", "full name", "student name", "alumni name"];
const COMPANY = ["company", "company name", "current company", "organization", "organisation", "employer", "current employer"];

/**
 * LinkedIn's Connections.csv (Settings → Data privacy → Get a copy of your data), or any list with a
 * name and a company column, such as a college's alumni sheet. LinkedIn's file opens with a few lines
 * of notes before the real header, and most rows have no email address.
 */
export function parseConnections(text: string): ConnectionRow[] {
  const rows = parseCsv(text, MAX_CONNECTIONS + 20);
  const clean = (f: string) => f.trim().toLowerCase();
  const head = rows.slice(0, 20).findIndex((r) => r.some((f) => clean(f) === "first name" || NAME.includes(clean(f))) && r.some((f) => COMPANY.includes(clean(f))));
  if (head < 0) return [];
  const columns = rows[head].map(clean);
  const column = (...names: string[]) => {
    const i = columns.findIndex((c) => names.includes(c));
    return (r: string[]) => (r[i] ?? "").trim();
  };
  const [first, last, full, company] = [column("first name"), column("last name"), column(...NAME), column(...COMPANY)];
  const position = column("position", "title", "job title", "role", "designation", "current position", "current role");
  const [url, email, on] = [column("url", "profile url", "linkedin", "linkedin url", "linkedin profile"), column("email address", "email", "e-mail"), column("connected on")];
  return rows
    .slice(head + 1)
    .map((r) => ({
      name: [first(r), last(r)].filter(Boolean).join(" ") || full(r),
      company: company(r),
      position: position(r),
      linkedinUrl: url(r) || undefined,
      email: email(r) || undefined,
      connectedOn: on(r) || undefined,
    }))
    .filter((c) => c.name);
}

/** One spelling for a company, so "Razorpay" and "Razorpay Software Pvt Ltd" meet. */
export function companyKey(name: string): string {
  const base = normalizeCompany(name);
  return base.replace(/\b(software|solutions|systems|india|group|holdings|global|international)\b/g, " ").replace(/\s+/g, " ").trim() || base;
}

/** Same company? "Razorpay" and "Razorpay Software Pvt Ltd" are; "Acme" and "Acme Foods" aren't. */
export const sameCompany = (a: string, b: string): boolean => companyKey(a) !== "" && companyKey(a) === companyKey(b);

/** Who to ask first: people closest to hiring, then engineers, then everyone else. */
export function introRank(position: string): number {
  if (/\b(founder|ceo|cto|chief|vp|head|director)\b/i.test(position)) return 1;
  if (/\b(manager|lead|recruit\w*|talent|people|hr)\b/i.test(position)) return 2;
  if (/\b(engineer|developer|sde|swe|designer|scientist|product)\b/i.test(position)) return 3;
  return 4;
}
