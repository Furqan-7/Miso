import { promises as dns } from "node:dns";
import net from "node:net";
import { isValidEmailAddress } from "shared";
import { config, isLocal } from "../config";
import { isPrivateAddress, publicLookup, sleep } from "../lib/http";

export type VerifyStatus = "valid" | "invalid" | "risky" | "catch_all" | "unknown";

export interface VerifyResult {
  email: string;
  /** unknown = we couldn't check, which says nothing about the address */
  status: VerifyStatus;
  hasMx: boolean;
  mx?: string;
  smtpCode?: number;
  reason: string;
  /** This computer can't ask any mail server: its internet connection doesn't let it. */
  blocked?: boolean;
}

const DISPOSABLE = new Set(["mailinator.com", "guerrillamail.com", "10minutemail.com", "tempmail.com", "yopmail.com", "trashmail.com", "sharklasers.com", "getnada.com", "maildrop.cc"]);
const ROLE_LOCALS = new Set(["info", "hello", "contact", "admin", "support", "jobs", "careers", "hr", "team", "sales", "office", "press", "billing", "no-reply", "noreply", "hiring", "recruiting", "recruitment", "talent", "people", "careers-team", "resume", "resumes", "cv", "apply", "privacy", "legal", "security", "marketing", "help"]);
export const FREE_PROVIDERS = new Set(["gmail.com", "googlemail.com", "outlook.com", "hotmail.com", "live.com", "msn.com", "yahoo.com", "icloud.com", "me.com", "proton.me", "protonmail.com", "aol.com"]);

export const syntaxOk = isValidEmailAddress;
/** info@, jobs@ and the like: a shared inbox, not a person. */
export const isRoleAddress = (email: string) => ROLE_LOCALS.has(email.split("@")[0].toLowerCase());

/** Where a domain receives its mail. "unknown" when the lookup itself failed. */
export type MailHosts = { state: "ok"; hosts: string[] } | { state: "none" | "unknown"; hosts: string[]; reason: string };

const HOUR = 3_600_000;
const cache = new Map<string, { until: number; value: MailHosts }>();
export const forgetMailHosts = () => {
  cache.clear();
  shutUntil = 0;
};

const codeOf = (e: unknown) => (e as NodeJS.ErrnoException)?.code ?? "";
/** ENODATA = the domain exists without such a record. ENOTFOUND = no such domain. Anything else is a hiccup. */
const NOTHING = new Set(["ENODATA", "ENOTFOUND"]);

async function lookUp(domain: string): Promise<MailHosts> {
  const cant = (e: unknown): MailHosts => ({ state: "unknown", hosts: [], reason: `Couldn't look up ${domain} right now (${codeOf(e) || "no answer"})` });
  try {
    const mx = (await dns.resolveMx(domain)).sort((a, b) => a.priority - b.priority).map((m) => m.exchange.replace(/\.$/, "").toLowerCase());
    if (mx.some(Boolean)) return { state: "ok", hosts: mx.filter(Boolean) };
    if (mx.length) return { state: "none", hosts: [], reason: `${domain} says it doesn't accept email` };
  } catch (e) {
    if (codeOf(e) === "ENOTFOUND") return { state: "none", hosts: [], reason: `${domain} doesn't exist` };
    if (!NOTHING.has(codeOf(e))) return cant(e);
  }
  // Without an MX record mail goes to the domain's own address, if it has one
  for (const find of [dns.resolve4, dns.resolve6]) {
    try {
      if ((await find(domain)).length) return { state: "ok", hosts: [domain] };
    } catch (e) {
      if (!NOTHING.has(codeOf(e))) return cant(e);
    }
  }
  return { state: "none", hosts: [], reason: `${domain} can't receive email` };
}

export async function mailHosts(domain: string): Promise<MailHosts> {
  const d = domain.toLowerCase();
  if (config.OFFLINE) return { state: "unknown", hosts: [], reason: "Offline: not checked" };
  const hit = cache.get(d);
  if (hit && hit.until > Date.now()) return hit.value;
  let value = await lookUp(d);
  if (value.state === "unknown") {
    await sleep(500);
    value = await lookUp(d);
  }
  // A failed lookup is never remembered: it says nothing about the domain
  if (value.state !== "unknown") {
    if (cache.size > 5000) cache.delete(cache.keys().next().value!);
    cache.set(d, { value, until: Date.now() + (value.state === "ok" ? HOUR : HOUR / 6) });
  }
  return value;
}

export interface ProbeResult {
  /** Reply codes for each RCPT TO, in order. */
  codes: number[];
  texts: string[];
  error?: string;
  /** False = there never was a connection. */
  reached: boolean;
}

/**
 * Minimal SMTP conversation: EHLO, MAIL FROM, RCPT TO, QUIT. Never sends DATA, so no email is delivered.
 * Many cloud hosts and home connections block outbound port 25; in that case we report "unknown" rather than guessing.
 */
export function smtpProbe(mxHost: string, rcpts: string[], timeoutMs = 10_000, port = 25): Promise<ProbeResult> {
  return new Promise((resolve) => {
    // The host comes from a stranger's DNS: it may not point back into our own network
    if (net.isIP(mxHost) && isPrivateAddress(mxHost)) return resolve({ codes: [], texts: [], error: "blocked address", reached: true });
    const socket = net.createConnection({ host: mxHost, port, lookup: publicLookup });
    const codes: number[] = [];
    const texts: string[] = [];
    const steps = [`EHLO ${config.SMTP_VERIFY_FROM.split("@")[1] ?? "example.com"}`, `MAIL FROM:<${config.SMTP_VERIFY_FROM}>`, ...rcpts.map((r) => `RCPT TO:<${r}>`), "QUIT"];
    let step = -1;
    let buffer = "";
    let finished = false;
    let reached = false;
    socket.on("connect", () => (reached = true));
    const done = (error?: string) => {
      if (finished) return;
      finished = true;
      clearTimeout(timer);
      socket.destroy();
      resolve({ codes, texts, reached, ...(error && codes.length < rcpts.length ? { error } : {}) });
    };
    // Covers the whole conversation, so a server that drips one byte a minute can't hold us
    const timer = setTimeout(() => done("timeout"), timeoutMs * 2);
    socket.setTimeout(timeoutMs, () => done("timeout"));
    socket.on("error", (e) => done(e.message));
    socket.on("close", () => done("connection closed"));
    socket.on("data", (chunk) => {
      buffer += chunk.toString();
      if (buffer.length > 64_000) return done("reply too long");
      // wait for a complete reply (last line has "NNN " not "NNN-")
      const lines = buffer.split("\r\n").filter(Boolean);
      const last = lines[lines.length - 1];
      if (!last || !buffer.endsWith("\r\n") || !/^\d{3}(?: |$)/.test(last)) return;
      const text = buffer;
      buffer = "";
      const code = Number(last.slice(0, 3));
      if (step >= 2 && codes.length < rcpts.length) {
        codes.push(code); // RCPT responses
        texts.push(text.trim().slice(0, 500));
      }
      if (code >= 400 && step < 2) return done(`smtp ${code}`);
      step++;
      if (step < steps.length) socket.write(`${steps[step]}\r\n`);
      else done();
    });
  });
}

/** Mail servers that are never down at the same time. When none of them answers, it's our connection. */
const ALWAYS_THERE = ["gmail-smtp-in.l.google.com", "outlook-com.olc.protection.outlook.com"];
const answers = (host: string) =>
  new Promise<void>((resolve, reject) => {
    const socket = net.createConnection({ host, port: 25, timeout: 6000 });
    socket.on("connect", () => {
      socket.destroy();
      resolve();
    });
    socket.on("timeout", () => socket.destroy(new Error("no answer")));
    socket.on("error", reject);
  });
let shutUntil = 0;
let asking: Promise<boolean> | null = null;
/** Can this computer reach no mail server at all? A yes is kept for an hour, so nobody waits for a timeout per address. */
function shutOff(): Promise<boolean> {
  asking ??= Promise.any(ALWAYS_THERE.map(answers))
    .then(
      () => false,
      () => {
        shutUntil = Date.now() + HOUR;
        return true;
      },
    )
    .finally(() => (asking = null));
  return asking;
}

const randomLocal = () => `zz-noexist-${Math.random().toString(36).slice(2, 10)}`;
/** The server objects to us (our address, our network), not to the mailbox we asked about. */
const REFUSES_US = /\b5\.7\.\d+|spamhaus|blacklist|blocklist|block list|\bblocked\b|reputation|policy|denied|not (?:permitted|allowed|authori[sz]ed)|authenticat|\brelay|reverse dns|\bptr\b|\bspf\b|dynamic ip/i;
const NO_SUCH_USER = /\b5\.1\.[1-3]\b|user unknown|unknown user|no such (?:user|recipient|mailbox)|does not exist|doesn['’]t exist|mailbox (?:unavailable|not found)|invalid (?:recipient|mailbox)|recipient (?:not found|unknown|rejected)|address rejected/i;

export async function verifyEmail(email: string, opts: { smtp?: boolean } = {}): Promise<VerifyResult> {
  const lower = email.toLowerCase().trim();
  if (!syntaxOk(lower)) return { email: lower, status: "invalid", hasMx: false, reason: "Bad syntax" };
  const at = lower.lastIndexOf("@");
  const [local, domain] = [lower.slice(0, at), lower.slice(at + 1)];
  if (DISPOSABLE.has(domain)) return { email: lower, status: "invalid", hasMx: false, reason: "Disposable domain" };
  const mail = await mailHosts(domain);
  if (mail.state !== "ok") return { email: lower, status: mail.state === "none" ? "invalid" : "unknown", hasMx: false, reason: mail.reason };
  const roleBased = ROLE_LOCALS.has(local);
  const base = { email: lower, hasMx: true, mx: mail.hosts[0] };
  const unsure = (reason: string, smtpCode?: number): VerifyResult => ({ ...base, status: roleBased ? "risky" : "unknown", reason, ...(smtpCode ? { smtpCode } : {}) });
  if (opts.smtp === false || !config.SMTP_VERIFY_ENABLED || FREE_PROVIDERS.has(domain)) return unsure(FREE_PROVIDERS.has(domain) ? "Free provider; mailbox checks are blocked" : "Domain receives email; mailbox check skipped");

  const cantAsk = (): VerifyResult => ({ ...unsure(`${isLocal() ? "Your internet connection doesn't let Miso" : "Miso's server can't"} ask other mail servers, so this address couldn't be checked`), blocked: true });
  if (shutUntil > Date.now()) return cantAsk();
  // Probe the real address and a random one to detect catch-all domains.
  const rcpts = [lower, `${randomLocal()}@${domain}`];
  let probe = await smtpProbe(mail.hosts[0], rcpts);
  if (!probe.codes.length && mail.hosts[1]) probe = await smtpProbe(mail.hosts[1], rcpts);
  if (!probe.reached && (await shutOff())) return cantAsk();
  if (probe.codes.length < 2) return unsure(`Their mail server didn't let us check (${probe.error ?? "no response"})`);
  const [real, fake] = probe.codes;
  const text = probe.texts[0];
  if (real >= 500) {
    if (REFUSES_US.test(text) && !NO_SUCH_USER.test(text)) return unsure("Their mail server refuses our checks", real);
    return { ...base, status: "invalid", smtpCode: real, reason: "Mailbox rejected" };
  }
  if (real >= 400) return unsure("Their mail server asked us to try again later", real);
  if (fake >= 200 && fake < 300) return { ...base, status: "catch_all", smtpCode: real, reason: "Domain accepts all addresses" };
  if (fake >= 400 && fake < 500) return unsure("Their mail server asked us to try again later", fake); // can't rule out a catch-all
  return { ...base, status: roleBased ? "risky" : "valid", smtpCode: real, reason: roleBased ? "Role address (shared inbox)" : "Mailbox exists" };
}
