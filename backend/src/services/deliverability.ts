import { promises as dns } from "node:dns";
import { and, desc, eq, gt, sql } from "drizzle-orm";
import { config } from "../config";
import { db, schema } from "db";
import { randomToken } from "../lib/crypto";
import { badRequest, conflict, HttpError } from "../lib/errors";
import { devOutbox, gmailFindPlacement, sendEmail, type EmailAccount } from "./mail/providers";
import { FREE_PROVIDERS, mailHosts } from "./emailVerify";
import { sendingSwitch } from "./platform";
import { recomputeHealth } from "./replies";

/** Personal addresses: the provider looks after the domain, there's nothing the user could set up. */
const isPersonal = (domain: string) => FREE_PROVIDERS.has(domain) || /^(?:outlook|hotmail|live|msn|yahoo)\.[a-z]{2,3}(?:\.[a-z]{2})?$/.test(domain);
const DKIM_SELECTORS = ["google", "selector1", "selector2", "default", "k1", "s1", "s2", "mail", "dkim", "zoho", "mxvault"];

/** The TXT records of a name. A lookup that fails says nothing about them, so it's an error, not "none". */
async function txt(name: string): Promise<string[]> {
  if (config.OFFLINE) return [];
  try {
    return (await dns.resolveTxt(name)).map((r) => r.join(""));
  } catch (e) {
    if (["ENODATA", "ENOTFOUND"].includes((e as NodeJS.ErrnoException).code ?? "")) return [];
    throw new HttpError(503, `We couldn't read the DNS records of ${name.replace(/^_dmarc\./, "")} just now. Try again in a minute.`);
  }
}

export interface DnsCheck {
  domain: string;
  hostedProvider: boolean;
  mx: { ok: boolean; hosts: string[]; provider: string | null };
  spf: { ok: boolean; record: string | null; issues: string[] };
  dkim: { ok: boolean; selectors: string[]; issues: string[] };
  dmarc: { ok: boolean; record: string | null; policy: string | null; issues: string[] };
  score: number;
  guides: { title: string; steps: string[] }[];
}

const spfRecords = (records: string[]) => records.filter((r) => /^v=spf1(?:\s|$)/i.test(r));

/** Where a record leads with include: and redirect=, and how many lookups receivers need for it. */
function spfTerms(record: string) {
  const terms = record.toLowerCase().split(/\s+/).slice(1).map((t) => t.replace(/^[+?~-]/, ""));
  return {
    includes: terms.flatMap((t) => t.match(/^(?:include:|redirect=)([^%]+)$/)?.[1] ?? []),
    lookups: terms.filter((t) => /^(?:include:|redirect=|exists:|(?:a|mx|ptr)(?:$|[:/]))/.test(t)).length,
  };
}

/** The same for everything behind it: a provider is often reached through somebody else's record. */
async function followSpf(record: string) {
  const all = spfTerms(record);
  for (let i = 0; i < all.includes.length && i < 20; i++) {
    const [next] = spfRecords(await txt(all.includes[i]));
    const more = spfTerms(next ?? "");
    all.lookups += more.lookups;
    all.includes.push(...more.includes.filter((d) => !all.includes.includes(d)));
  }
  return all;
}

export function analyzeSpf(records: string[], provider: string | null, { includes, lookups } = spfTerms(spfRecords(records)[0] ?? "")) {
  const spf = spfRecords(records);
  const issues: string[] = [];
  if (spf.length === 0) issues.push("No SPF record");
  if (spf.length > 1) issues.push("Multiple SPF records (only one is allowed)");
  const rec = spf[0] ?? null;
  if (rec) {
    if (/\s\+?all\b/i.test(rec)) issues.push("SPF uses +all, which lets anyone send as you");
    if (provider === "google" && !includes.includes("_spf.google.com")) issues.push("SPF doesn't include Google (include:_spf.google.com)");
    if (provider === "microsoft" && !includes.includes("spf.protection.outlook.com")) issues.push("SPF doesn't include Microsoft (include:spf.protection.outlook.com)");
    if (lookups > 10) issues.push(`SPF needs ${lookups} DNS lookups (max 10)`);
  }
  return { ok: Boolean(rec) && issues.length === 0, record: rec, issues };
}

export function analyzeDmarc(records: string[]) {
  const rec = records.find((r) => r.toLowerCase().startsWith("v=dmarc1")) ?? null;
  const policy = rec?.match(/;\s*p=(\w+)/i)?.[1]?.toLowerCase() ?? null;
  const issues: string[] = [];
  if (!rec) issues.push("No DMARC record");
  else if (policy === "none") issues.push("DMARC policy is p=none (monitoring only); move to quarantine once reports look clean");
  return { ok: Boolean(rec), record: rec, policy, issues };
}

function guidesFor(c: Omit<DnsCheck, "guides" | "score">): DnsCheck["guides"] {
  const g: DnsCheck["guides"] = [];
  const google = c.mx.provider === "google";
  if (!c.spf.ok) {
    g.push({
      title: "Fix SPF",
      steps: [
        "Open your domain's DNS settings (Cloudflare, GoDaddy, Namecheap…).",
        `Add or edit ONE TXT record at the root (@): v=spf1 ${google ? "include:_spf.google.com" : c.mx.provider === "microsoft" ? "include:spf.protection.outlook.com" : "include:<your-provider>"} ~all`,
        "Remove any second v=spf1 record. Wait up to an hour, then re-run this check.",
      ],
    });
  }
  if (!c.dkim.ok) {
    g.push({
      title: "Turn on DKIM",
      steps: google
        ? ["Google Admin → Apps → Google Workspace → Gmail → Authenticate email.", "Generate a 2048-bit key with selector 'google'.", "Add the TXT record google._domainkey to DNS, then click Start authentication."]
        : c.mx.provider === "microsoft"
          ? ["Microsoft Defender portal → Email & collaboration → Policies → DKIM.", "Select your domain, create the two CNAMEs (selector1/selector2) shown, then enable signing."]
          : ["In your email provider's admin panel, find DKIM / domain authentication.", "Copy the TXT or CNAME record it gives you into DNS and enable signing."],
    });
  }
  if (!c.dmarc.ok || c.dmarc.policy === "none") {
    g.push({
      title: c.dmarc.ok ? "Tighten DMARC" : "Add DMARC",
      steps: [
        `Add a TXT record at _dmarc.${c.domain}: v=DMARC1; p=${c.dmarc.ok ? "quarantine" : "none"}; rua=mailto:dmarc@${c.domain}; adkim=s; aspf=s`,
        "Start with p=none for a week, then move to p=quarantine once SPF and DKIM both pass.",
      ],
    });
  }
  return g;
}

export async function checkDomain(domain: string): Promise<DnsCheck> {
  const d = domain.toLowerCase();
  if (isPersonal(d)) {
    return {
      domain: d,
      hostedProvider: true,
      mx: { ok: true, hosts: [], provider: d.includes("gmail") ? "google" : "microsoft" },
      spf: { ok: true, record: "managed by provider", issues: [] },
      dkim: { ok: true, selectors: ["managed by provider"], issues: [] },
      dmarc: { ok: true, record: "managed by provider", policy: "managed", issues: [] },
      score: 100,
      guides: [],
    };
  }
  const { state, hosts } = await mailHosts(d);
  if (state === "unknown" && !config.OFFLINE) throw new HttpError(503, `We couldn't read the DNS records of ${d} just now. Try again in a minute.`);
  const provider = hosts.some((h) => h.includes("google")) ? "google" : hosts.some((h) => h.includes("outlook") || h.includes("protection.outlook")) ? "microsoft" : hosts.length ? "other" : null;
  const [spfText, dmarcText] = await Promise.all([txt(d), txt(`_dmarc.${d}`)]);
  const [record] = spfRecords(spfText);
  const spf = analyzeSpf(spfText, provider, record ? await followSpf(record) : undefined);
  const dmarc = analyzeDmarc(dmarcText);
  // A key with an empty p= was withdrawn
  const signed = await Promise.all(DKIM_SELECTORS.map((s) => txt(`${s}._domainkey.${d}`).then((recs) => recs.some((r) => /\bp=\s*[\w+/]/i.test(r)), () => false)));
  const selectors = DKIM_SELECTORS.filter((_, i) => signed[i]);
  const dkim = { ok: selectors.length > 0, selectors, issues: selectors.length ? [] : ["None under the usual names. If your provider uses a name of its own, this can be fine"] };
  const base = { domain: d, hostedProvider: false, mx: { ok: hosts.length > 0, hosts, provider }, spf, dkim, dmarc };
  const score = (base.mx.ok ? 20 : 0) + (spf.ok ? 30 : spf.record ? 15 : 0) + (base.dkim.ok ? 30 : 0) + (dmarc.ok ? (dmarc.policy === "none" ? 12 : 20) : 0);
  return { ...base, score, guides: guidesFor(base) };
}

export async function runDeliverabilityCheck(account: EmailAccount) {
  const domain = account.email.split("@")[1];
  const result = await checkDomain(domain);
  await db.insert(schema.deliverabilityChecks).values({ emailAccountId: account.id, domain, result: result as unknown as Record<string, unknown>, score: result.score });
  const health = await recomputeHealth(account.id);
  return { dns: result, health };
}

/**
 * Inbox-placement test: write to another mailbox the user has connected, then look which folder it landed
 * in. Only to a connected mailbox: a free-form address would let anyone send test mail to strangers.
 */
export async function startPlacementTest(account: EmailAccount, seed: EmailAccount) {
  if (seed.id === account.id) throw badRequest("Pick a different mailbox than the one you're testing.");
  if (seed.provider !== "gmail" && config.NODE_ENV === "production") throw badRequest("Pick a connected Gmail mailbox: that's the only kind whose folders Miso can look into.");
  if (account.status !== "active") throw conflict(account.status === "paused" ? "This mailbox is paused. Resume it first." : "Reconnect this mailbox first.");
  if ((await sendingSwitch()).off) throw conflict("Sending is switched off for everyone right now. Try again later.");
  const [{ n }] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(schema.placementTests)
    .where(and(eq(schema.placementTests.emailAccountId, account.id), gt(schema.placementTests.createdAt, new Date(Date.now() - 24 * 3_600_000))));
  if (n >= 3) throw conflict("Three tests a day are enough to know. Try again tomorrow.");
  const token = `JP-${randomToken(6)}`;
  await sendEmail(account, {
    from: account.email,
    to: seed.email,
    subject: `Quick question about your team (${token})`,
    text: `Hi,\n\nThis is a deliverability test from Miso (${token}). You can delete it.\n\nThanks`,
  });
  const [row] = await db.insert(schema.placementTests).values({ emailAccountId: account.id, seedEmail: seed.email, token }).returning();
  return row;
}

export async function checkPlacementTests(account: EmailAccount, seeds: EmailAccount[]) {
  const pending = await db.select().from(schema.placementTests).where(and(eq(schema.placementTests.emailAccountId, account.id), eq(schema.placementTests.result, "pending"))).orderBy(desc(schema.placementTests.createdAt));
  const results = [];
  for (const t of pending) {
    // Each test is looked up in the mailbox it was sent to, not in whichever one was picked last
    const seed = seeds.find((s) => s.provider !== "outlook" && s.status !== "error" && s.email === t.seedEmail);
    if (!seed) continue;
    const placement = seed.provider === "dev" ? (devOutbox.some((m) => m.subject.includes(t.token)) ? "inbox" : "missing") : await gmailFindPlacement(seed, t.token);
    if (placement === "missing" && Date.now() - t.createdAt.getTime() < 10 * 60_000) continue; // still on its way
    const [u] = await db.update(schema.placementTests).set({ result: placement, checkedAt: new Date() }).where(eq(schema.placementTests.id, t.id)).returning();
    results.push(u);
  }
  if (results.length) await recomputeHealth(account.id);
  return { results, waiting: pending.length - results.length };
}
