import { randomBytes } from "node:crypto";

export interface OutgoingEmail {
  from: string;
  fromName?: string;
  /** Address only; the name goes in `toName`. */
  to: string;
  toName?: string | null;
  subject: string;
  text: string;
  html?: string;
  messageId?: string;
  inReplyTo?: string | null;
  references?: string[];
  headers?: Record<string, string>;
  attachments?: { filename: string; contentType: string; content: Buffer }[];
}

/** A header value is one line. Anything else would let text from the web add its own headers. */
const oneLine = (s: string) => s.replace(/[\u0000-\u001f\u007f\u2028\u2029]+/g, " ").trim();

const ASCII = /^[\x20-\x7e]*$/;

/** RFC 2047: non-ASCII text in pieces of at most 75 characters, never cutting a character in half. */
function encodeWords(s: string): string {
  const words: string[] = [];
  let part = "";
  for (const ch of s) {
    if (Buffer.byteLength(part + ch, "utf8") > 45) {
      words.push(part);
      part = "";
    }
    part += ch;
  }
  if (part) words.push(part);
  return words.map((w) => `=?UTF-8?B?${Buffer.from(w, "utf8").toString("base64")}?=`).join("\r\n ");
}
const encodeText = (raw: string) => {
  const s = oneLine(raw);
  return ASCII.test(s) ? s : encodeWords(s);
};

/** `"Doe, Jane" <jane@acme.com>`, `=?UTF-8?…?= <jose@acme.com>` or just the address. */
export function formatAddress(address: string, name?: string | null): string {
  const addr = oneLine(address).replace(/[<>\s]/g, "");
  // Angle brackets are what an address is recognised by, so a name never gets to keep any
  const n = name ? oneLine(name.replace(/[<>]/g, " ").replace(/ {2,}/g, " ")) : "";
  if (!n) return addr;
  if (!ASCII.test(n)) return `${encodeWords(n)} <${addr}>`;
  return /^[A-Za-z0-9 !#$%&'*+/=?^_`{|}~-]+$/.test(n) ? `${n} <${addr}>` : `"${n.replace(/(["\\])/g, "\\$1")}" <${addr}>`;
}

const wrap76 = (b64: string) => b64.replace(/.{1,76}/g, "$&\r\n").trimEnd();

export function newMessageId(domain: string) {
  return `<${Date.now().toString(36)}.${randomBytes(8).toString("hex")}@${domain}>`;
}

export function escapeHtml(s: string) {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

/** Links become clickable; a full stop or bracket after a link stays outside it. */
function linkify(text: string): string {
  let out = "";
  let last = 0;
  for (const m of text.matchAll(/https?:\/\/[^\s<>"]+/g)) {
    const bare = (s: string) => s.replace(/(?<![.,;:!?'’”])[.,;:!?'’”]+$/, "");
    let url = bare(m[0]);
    if (url.endsWith(")") && !url.includes("(")) url = bare(url.replace(/(?<!\))\)+$/, ""));
    const href = escapeHtml(url);
    out += `${escapeHtml(text.slice(last, m.index))}<a href="${href}">${href}</a>`;
    last = m.index + url.length;
  }
  return out + escapeHtml(text.slice(last));
}

/** Plain text → simple HTML (links clickable, paragraphs kept), with an optional 1×1 open-tracking pixel. */
export function textToHtml(text: string, pixelUrl?: string) {
  const body = linkify(text)
    .split(/\n{2,}/)
    .map((p) => `<p style="margin:0 0 12px">${p.replace(/\n/g, "<br>")}</p>`)
    .join("");
  const pixel = pixelUrl ? `<img src="${escapeHtml(pixelUrl)}" width="1" height="1" alt="" style="display:none">` : "";
  return `<div style="font-family:Arial,Helvetica,sans-serif;font-size:14px;line-height:1.5;color:#111">${body}${pixel}</div>`;
}

/** Build an RFC 5322 message (multipart/alternative, optional attachments). */
export function buildMime(m: OutgoingEmail): string {
  const alt = `alt_${randomBytes(8).toString("hex")}`;
  const mixed = `mix_${randomBytes(8).toString("hex")}`;
  const headers: string[] = [
    `From: ${formatAddress(m.from, m.fromName)}`,
    `To: ${formatAddress(m.to, m.toName)}`,
    `Subject: ${encodeText(m.subject)}`,
    `Date: ${new Date().toUTCString().replace("GMT", "+0000")}`,
    `MIME-Version: 1.0`,
  ];
  if (m.messageId) headers.push(`Message-ID: ${oneLine(m.messageId)}`);
  if (m.inReplyTo) headers.push(`In-Reply-To: ${oneLine(m.inReplyTo)}`);
  if (m.references?.length) headers.push(`References: ${m.references.map(oneLine).join("\r\n ")}`);
  for (const [k, v] of Object.entries(m.headers ?? {})) headers.push(`${k.replace(/[^\w-]/g, "")}: ${oneLine(v)}`);

  const altPart = [
    `--${alt}`,
    `Content-Type: text/plain; charset="UTF-8"`,
    `Content-Transfer-Encoding: base64`,
    ``,
    wrap76(Buffer.from(m.text, "utf8").toString("base64")),
    `--${alt}`,
    `Content-Type: text/html; charset="UTF-8"`,
    `Content-Transfer-Encoding: base64`,
    ``,
    wrap76(Buffer.from(m.html ?? textToHtml(m.text), "utf8").toString("base64")),
    `--${alt}--`,
  ].join("\r\n");

  if (!m.attachments?.length) {
    return [...headers, `Content-Type: multipart/alternative; boundary="${alt}"`, ``, altPart, ``].join("\r\n");
  }
  const parts = [`--${mixed}`, `Content-Type: multipart/alternative; boundary="${alt}"`, ``, altPart];
  for (const a of m.attachments) {
    const filename = oneLine(a.filename).replace(/["\\/]/g, "_");
    parts.push(
      `--${mixed}`,
      `Content-Type: ${oneLine(a.contentType)}; name="${filename}"`,
      `Content-Disposition: attachment; filename="${filename}"`,
      `Content-Transfer-Encoding: base64`,
      ``,
      wrap76(a.content.toString("base64")),
    );
  }
  parts.push(`--${mixed}--`);
  return [...headers, `Content-Type: multipart/mixed; boundary="${mixed}"`, ``, parts.join("\r\n"), ``].join("\r\n");
}

export const base64url = (s: string | Buffer) => Buffer.from(s).toString("base64url");
