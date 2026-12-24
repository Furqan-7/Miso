import { lookup as dnsLookup, type LookupAddress } from "node:dns";
import { lookup } from "node:dns/promises";
import net from "node:net";
import { tidyText } from "shared";
import { Agent, fetch as undiciFetch, type RequestInit as UndiciInit } from "undici";
import { z } from "zod";
import { config } from "../config";

export class OfflineError extends Error {
  constructor(url: string) {
    super(`network disabled (OFFLINE=true): ${url}`);
  }
}

const UA = "MisoBot/0.1 (+job-search assistant)";
const MB = 1024 * 1024;

export class BlockedUrlError extends Error {}
export class TooLargeError extends Error {}

function privateV4(ip: string): boolean {
  const [a, b, c] = ip.split(".").map(Number);
  return (
    a === 0 ||
    a === 10 ||
    a === 127 ||
    (a === 100 && b >= 64 && b <= 127) ||
    (a === 169 && b === 254) ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168) ||
    (a === 192 && b === 0 && c === 0) ||
    (a === 198 && (b === 18 || b === 19)) ||
    a >= 224
  );
}

/** The eight 16-bit groups of an IPv6 address in any spelling, or null. */
function v6Groups(ip: string): number[] | null {
  let s = ip.toLowerCase().split("%")[0];
  const v4 = s.match(/^(.*:)(\d+)\.(\d+)\.(\d+)\.(\d+)$/);
  if (v4) s = `${v4[1]}${((+v4[2] << 8) | +v4[3]).toString(16)}:${((+v4[4] << 8) | +v4[5]).toString(16)}`;
  const [head, tail] = s.split("::");
  const h = head ? head.split(":") : [];
  const t = tail ? tail.split(":") : [];
  if (tail === undefined && h.length !== 8) return null;
  const fill = tail === undefined ? 0 : 8 - h.length - t.length;
  if (fill < 0) return null;
  const g = [...h, ...Array<string>(fill).fill("0"), ...t].map((x) => parseInt(x, 16));
  return g.length === 8 && g.every((n) => n >= 0 && n <= 0xffff) ? g : null;
}
const v4From = (hi: number, lo: number) => `${hi >> 8}.${hi & 255}.${lo >> 8}.${lo & 255}`;

/** True for every address that isn't a normal public one, including IPv4 addresses written inside IPv6. */
export function isPrivateAddress(ip: string): boolean {
  if (net.isIPv4(ip)) return privateV4(ip);
  if (!net.isIPv6(ip)) return true;
  const g = v6Groups(ip);
  if (!g) return true;
  const zeros = (n: number) => g.slice(0, n).every((x) => x === 0);
  if (zeros(6)) return g[6] === 0 ? true : privateV4(v4From(g[6], g[7])); // ::, ::1, ::a.b.c.d
  if (zeros(5) && g[5] === 0xffff) return privateV4(v4From(g[6], g[7])); // ::ffff:a.b.c.d
  if (zeros(4) && g[4] === 0xffff && g[5] === 0) return privateV4(v4From(g[6], g[7])); // ::ffff:0:a.b.c.d
  if (g[0] === 0x64 && g[1] === 0xff9b) return g.slice(2, 6).every((x) => x === 0) ? privateV4(v4From(g[6], g[7])) : true; // NAT64
  if (g[0] === 0x2002) return privateV4(v4From(g[1], g[2])); // 6to4
  if (g[0] === 0x2001 && (g[1] === 0 || g[1] === 0xdb8)) return true; // Teredo, documentation
  // Only 2000::/3 is handed out as public space; that leaves out fc00::/7, fe80::/10 and ff00::/8
  return (g[0] & 0xe000) !== 0x2000;
}

/** Refuse non-http(s) URLs and hosts that resolve to internal addresses (SSRF protection). */
export async function assertPublicUrl(raw: string): Promise<URL> {
  let u: URL;
  try {
    u = new URL(raw);
  } catch {
    throw new BlockedUrlError(`Invalid URL: ${raw}`);
  }
  if (u.protocol !== "http:" && u.protocol !== "https:") throw new BlockedUrlError(`Blocked protocol: ${u.protocol}`);
  const host = u.hostname.replace(/^\[|\]$/g, "").replace(/\.+$/, "").toLowerCase();
  if (!host || host === "localhost" || /\.(localhost|internal|local|lan|home|corp)$/.test(host)) throw new BlockedUrlError(`Blocked host: ${host}`);
  const addrs = net.isIP(host) ? [{ address: host }] : await lookup(host, { all: true });
  if (!addrs.length || addrs.some((a) => isPrivateAddress(a.address))) throw new BlockedUrlError(`Blocked internal address for ${host}`);
  return u;
}

/** DNS lookup used for the connection itself, so the address we checked is the address we talk to. */
export const publicLookup: net.LookupFunction = (hostname, options, callback) => {
  dnsLookup(hostname, { ...options, all: true }, (err, found) => {
    const addrs = found as LookupAddress[] | undefined;
    if (err || !addrs?.length) return callback(err ?? new Error(`No address for ${hostname}`), "", 0);
    if (addrs.some((a) => isPrivateAddress(a.address))) return callback(new BlockedUrlError(`Blocked internal address for ${hostname}`), "", 0);
    if (options.all) return callback(null, addrs);
    callback(null, addrs[0].address, addrs[0].family);
  });
};

const agent = new Agent({ connect: { lookup: publicLookup, timeout: 10_000 } });

/** Read a body, giving up once it's bigger than we're willing to hold in memory. */
export async function readLimited(body: AsyncIterable<Uint8Array> | null, maxBytes: number): Promise<Buffer> {
  const parts: Uint8Array[] = [];
  let size = 0;
  for await (const part of body ?? []) {
    size += part.byteLength;
    if (size > maxBytes) throw new TooLargeError(`Response is bigger than ${Math.round(maxBytes / MB)} MB`);
    parts.push(part);
  }
  return Buffer.concat(parts);
}

/** Headers that must not follow a redirect to another site. */
const SECRET_HEADER = /^(authorization|cookie|proxy-authorization|x-api-key|api-key)$/i;

export type FetchInit = RequestInit & { timeoutMs?: number; maxBytes?: number };

/**
 * fetch with a timeout that covers the whole answer, a size limit, a polite user agent, SSRF protection
 * on every redirect hop and on the connection itself, and an OFFLINE kill-switch for tests.
 */
export async function httpFetch(url: string, init: FetchInit = {}): Promise<Response> {
  if (config.OFFLINE) throw new OfflineError(url);
  const { timeoutMs = 15_000, maxBytes = 30 * MB, ...rest } = init;
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(new Error(`No answer from ${new URL(url).host} in ${Math.round(timeoutMs / 1000)} seconds`)), timeoutMs);
  try {
    let current = url;
    let method = (rest.method ?? "GET").toUpperCase();
    let body = rest.body;
    let headers = new Headers({ "user-agent": UA, accept: "application/json, text/html;q=0.9, */*;q=0.8" });
    new Headers(rest.headers).forEach((v, k) => headers.set(k, v));
    for (let hop = 0; hop < 5; hop++) {
      await assertPublicUrl(current);
      const res = await undiciFetch(current, {
        ...rest,
        method,
        body: body ?? undefined,
        headers: Object.fromEntries(headers),
        redirect: "manual",
        signal: ctrl.signal,
        dispatcher: agent,
      } as UndiciInit);
      const location = res.headers.get("location");
      if (res.status >= 300 && res.status < 400 && location) {
        await res.body?.cancel();
        const next = new URL(location, current);
        if (next.origin !== new URL(current).origin) headers = new Headers([...headers].filter(([k]) => !SECRET_HEADER.test(k)));
        if (res.status === 303 || ((res.status === 301 || res.status === 302) && method === "POST")) {
          method = "GET";
          body = undefined;
          headers.delete("content-type");
        }
        current = next.toString();
        continue;
      }
      const data = await readLimited(res.body as AsyncIterable<Uint8Array> | null, maxBytes);
      const empty = res.status === 204 || res.status === 205 || res.status === 304;
      return new Response(empty ? null : new Uint8Array(data), { status: res.status, statusText: res.statusText, headers: [...res.headers] });
    }
    throw new Error(`Too many redirects: ${url}`);
  } finally {
    clearTimeout(timer);
  }
}

/** The other side answered, but not with what we asked for. */
export class HttpStatusError extends Error {
  constructor(url: string, public status: number) {
    super(`GET ${url} → ${status}`);
  }
}

export async function getJson<T = unknown>(url: string, init: FetchInit = {}): Promise<T> {
  const res = await httpFetch(url, init);
  if (!res.ok) throw new HttpStatusError(url, res.status);
  return (await res.json()) as T;
}

export async function getText(url: string, init: FetchInit = {}): Promise<string> {
  const res = await httpFetch(url, { maxBytes: 5 * MB, ...init });
  if (!res.ok) throw new HttpStatusError(url, res.status);
  return res.text();
}

/** Characters that pages and mails write as names. */
const NAMED: Record<string, string> = {
  amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", ensp: " ", emsp: " ", thinsp: " ", shy: "", zwnj: "", zwj: "",
  lsquo: "\u2018", rsquo: "\u2019", sbquo: "\u201a", ldquo: "\u201c", rdquo: "\u201d", bdquo: "\u201e", laquo: "«", raquo: "»",
  ndash: "–", mdash: "—", minus: "−", hellip: "…", bull: "•", middot: "·", times: "×", deg: "°", frac12: "½", rarr: "→", larr: "←", check: "✓",
  copy: "©", reg: "®", trade: "™", euro: "€", pound: "£", yen: "¥", cent: "¢", szlig: "ß", aelig: "æ", oslash: "ø", aring: "å", ccedil: "ç", ntilde: "ñ",
};
const MARKS: Record<string, string> = { acute: "\u0301", grave: "\u0300", circ: "\u0302", uml: "\u0308", tilde: "\u0303", caron: "\u030c", cedil: "\u0327" };
/** Numbers 128 to 159 come from old Windows text, and every browser reads them that way. */
const WINDOWS = "€\u0081‚ƒ„…†‡ˆ‰Š‹Œ\u008dŽ\u008f\u0090\u2018\u2019\u201c\u201d•–—˜™š›œ\u009džŸ";

function named(name: string): string | undefined {
  if (Object.hasOwn(NAMED, name)) return NAMED[name];
  const lower = name.toLowerCase();
  if (Object.hasOwn(NAMED, lower)) return NAMED[lower].toUpperCase();
  const [, letter, mark] = name.match(/^([a-z])(acute|grave|circ|uml|tilde|caron|cedil)$/i) ?? [];
  return letter && `${letter}${MARKS[mark.toLowerCase()]}`.normalize("NFC");
}
function numbered(n: number): string {
  if (n === 160) return " ";
  if (n >= 128 && n < 160) return WINDOWS[n - 128];
  if (n === 9 || n === 10 || n === 13) return n === 9 ? " " : "\n";
  return n < 32 || n > 0x10ffff || (n >= 0xd800 && n < 0xe000) ? "" : String.fromCodePoint(n);
}
/** "We&rsquo;re hiring R&amp;D" → "We’re hiring R&D". Once only, so an escaped page needs a second call. */
export const decodeEntities = (s: string) =>
  s.replace(/&(?:#(\d{1,7})|#x([\da-f]{1,6})|([a-z][a-z\d]{1,9}));/gi, (all, dec?: string, hex?: string, name?: string) => (name ? named(name) : numbered(dec ? Number(dec) : parseInt(hex!, 16))) ?? all);

/** The rest of a tag. A ">" in quotes doesn't end it (class="[&>svg]:w-4"), and it never runs past the next "<", so no part of a page is read twice. */
const TAG_REST = String.raw`(?:[^"'<>]|"[^"<]*"|'[^'<]*')*>`;
/** Every opening tag of a kind. */
export const tagsOf = (name: string) => new RegExp(String.raw`<${name}\b${TAG_REST}`, "gi");
const LIST_ITEM = tagsOf("li");
/** With a quote too many in it, a tag still ends at its first ">". */
const ANY_TAG = new RegExp(String.raw`<(?=[a-z/!?])(?:${TAG_REST}|[^<>]+>)`, "gi");

/** What a page says, as plain lines. */
export function stripHtml(html: string): string {
  const text = html
    .slice(0, 5 * MB)
    // Never shown. When one isn't closed, the rest of the page belongs to it, as it does in a browser
    .replace(/<!--[\s\S]*?(?:-->|$)|<(script|style)\b[\s\S]*?(?:<\/\1\s*>|$)/gi, " ")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/(p|div|li|h[1-6]|tr)>/gi, "\n")
    .replace(LIST_ITEM, "• ")
    .replace(ANY_TAG, " ");
  return tidyText(decodeEntities(text), Infinity);
}

export function domainFromUrl(url?: string | null): string | null {
  if (!url) return null;
  try {
    const u = new URL(url.startsWith("http") ? url : `https://${url}`);
    return u.hostname.replace(/^www\./, "").toLowerCase();
  } catch {
    return null;
  }
}

/** A normal web address, or undefined. Anything else (javascript:, data:, file:…) must never become a link. */
export function httpUrl(raw?: string | null): string | undefined {
  if (!raw) return undefined;
  try {
    const u = new URL(raw.trim());
    return u.protocol === "https:" || u.protocol === "http:" ? u.toString() : undefined;
  } catch {
    return undefined;
  }
}

/** What people type in a "website" box: "asha.dev" means https://asha.dev. */
export function webAddress(raw?: string | null): string | undefined {
  const s = raw?.trim();
  if (!s) return undefined;
  const url = httpUrl(/^[a-z][a-z\d+.-]*:/i.test(s) ? s : `https://${s}`);
  return url && new URL(url).hostname.includes(".") ? url : undefined;
}

/** A web address in a request: undefined when the box was left empty, refused with `hint` when it isn't one. */
export const WebLink = (hint: string) =>
  z
    .string()
    .max(2000)
    .transform((s, ctx) => {
      const url = webAddress(s);
      if (url || !s.trim()) return url;
      ctx.addIssue({ code: "custom", message: hint });
      return z.NEVER;
    });

/** Pause between requests to the same host. */
export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
