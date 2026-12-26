import type { SentenceCheck } from "./facts";
import { greetedName, greetingMatches, isValidEmailAddress } from "./safeText";
import { checkSpam } from "./spam";
import type { EmailStatus, MessageKind } from "./types";

/**
 * The last look at an email before it leaves. Pure: the caller gathers the facts, this decides.
 * It runs when the user approves and again at the moment of sending, because both can be days apart.
 */
export type GateCode =
  | "opted_out"
  | "already_replied"
  | "no_recipient"
  | "bad_address"
  | "address_unverified"
  | "wrong_person"
  | "wrong_company"
  | "job_closed"
  | "already_emailed"
  | "recipient_busy"
  | "placeholder_left"
  | "empty"
  | "ai_leftover"
  | "missing_attachment"
  | "odd_instructions"
  | "unsupported_claim"
  | "unknown_link"
  | "bad_news"
  | "spam_risk"
  | "too_long"
  | "template_text"
  | "autopilot_locked"
  | "not_approved";

export interface GateIssue {
  code: GateCode;
  message: string;
  /** stop = never send · fix = needs an edit · confirm = the user may send anyway · wait = try again at `until` */
  action: "stop" | "fix" | "confirm" | "wait";
  until?: Date;
}

export interface GateInput {
  kind: MessageKind;
  subject: string;
  body: string;
  toEmail: string;
  /** Who said yes: the user for this email, or autopilot on their behalf. Null = nobody yet. */
  approvedBy: "user" | "autopilot" | null;
  autopilotUnlocked: boolean;
  textBy: "ai" | "template" | "user";
  contactName: string | null;
  companyName: string | null;
  jobTitle: string | null;
  /** Other companies the user is writing to; their names don't belong in this email. */
  otherCompanies: string[];
  emailStatus: EmailStatus;
  /** Found on the company's own site or in its job post. */
  emailPublished: boolean;
  /** The job this email is about turned out to be at another company. */
  jobElsewhere: boolean;
  jobClosed: string | null;
  /** We haven't been able to see lately that the job is open. Worth saying, not worth holding the email for. */
  jobUnconfirmed: string | null;
  troublingNews: string | null;
  evidence: SentenceCheck[];
  allowedLinks: string[];
  /** A file goes along with this email. */
  attached: boolean;
  /** Why this address is off limits ("jane@acme.com asked not to be emailed."), or null. */
  optedOut: string | null;
  replied: boolean;
  lastFirstEmailAt: Date | null;
  recipientBusy: { message: string; until: Date } | null;
  /** Codes the user already answered with "send anyway" for this exact text. */
  confirmed: GateCode[];
}

const PLACEHOLDER = /\[(?!\d+\])[^\]\n]{1,40}\]|\{\{?[^{}\n]{1,40}\}?\}|<(?:name|first ?name|last ?name|company|role|title|link|your [^>\n]{1,20}|insert[^>\n]{0,30})>|\bXX+\b|\blorem ipsum\b|\binsert [\w ]{2,25} here\b|\bundefined\b(?! behaviou?r)|\[object Object\]/i;
const AI_LEFTOVER = /\bas an ai(?:\s*,|\s+(?:language\s+)?model\b|\s+assistant\b)|\bi(?:['’]m| am) (?:just )?an? (?:ai|large) language model\b|\bi(?:['’]m| am) sorry,? but i can(?:not|['’]t)\b|^[^\w\r\n]*(?:(?:certainly|sure thing|sure|of course)\W+)?here(?:['’]s| is) (?:the|a|an|your) (?:[\w-]+ ){0,3}(?:e-?mail|draft|message|version)\b[^\n]{0,80}:[ \t]*$|^[ \t]*(?:subject|body)[ \t]*:/im;
const ODD = /\b(?:ignore|disregard|forget) (?:all |any |the )*(?:previous|prior|above|earlier|preceding)\b[^.\n]{0,20}\b(?:instructions?|rules?|prompts?)\b|\bsystem prompt\b|<\/?(?:instructions?|system|untrusted|prompt)\b/i;
/** A file is meant: not "attached to your product", nor work on email attachments. */
const ATTACHED = /\battached\b(?!\s+to\b(?!\s+(?:this|the)\s+(?:e-?mail|message|mail)\b))|\b(?:attaching|enclosed)\b|\b(?:see|in|open|as|find)\s+(?:the\s+|an?\s+|my\s+)?attachments?\b/i;
const SHORTENER = /^(?:bit\.ly|tinyurl\.com|t\.co|goo\.gl|cutt\.ly|rb\.gy|is\.gd|ow\.ly|buff\.ly|shorturl\.at)\b/i;

const urlKey = (u: string) => u.trim().replace(/^https?:\/\//i, "").replace(/^www\./i, "").replace(/(?<![).,!?;:'"\]])[).,!?;:'"\]]+$/, "").replace(/(?<!\/)\/+$/, "").toLowerCase();
export const linksIn = (body: string) => [...body.matchAll(/\bhttps?:\/\/[^\s<>"']+|\bwww\.[^\s<>"']+/gi)].map((m) => m[0]);

const wordIn = (text: string, word: string) => new RegExp(`(^|[^\\p{L}\\d])${word.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?![\\p{L}\\d])`, "iu").test(text);
const list = (items: string[], max = 3) => `${items.slice(0, max).join("; ")}${items.length > max ? `; and ${items.length - max} more` : ""}`;

/** Every reason this email shouldn't leave as it is. Empty = good to go. */
export function checkSend(i: GateInput): GateIssue[] {
  const out: GateIssue[] = [];
  const add = (code: GateCode, action: GateIssue["action"], message: string, until?: Date) => out.push({ code, action, message, ...(until ? { until } : {}) });
  const reply = i.kind === "reply";
  const who = i.contactName ?? i.toEmail;
  const company = i.companyName ?? "this company";

  if (i.optedOut) add("opted_out", "stop", i.optedOut);
  if (!reply && i.replied) add("already_replied", "stop", `${who} already replied, so this automatic email isn't needed.`);

  if (!i.toEmail) add("no_recipient", "fix", "There's no email address to send this to.");
  else if (!isValidEmailAddress(i.toEmail)) add("bad_address", "fix", `"${i.toEmail.slice(0, 80)}" isn't a valid email address.`);
  else if (i.emailStatus === "invalid") add("bad_address", "fix", `${i.toEmail} doesn't exist, or an email to it came back before.`);
  else if (!reply && i.emailStatus !== "valid" && !i.emailPublished) {
    const why =
      i.emailStatus === "catch_all"
        ? `${i.toEmail.split("@")[1]} accepts every address, so we can't tell if ${i.toEmail} is real.`
        : i.emailStatus === "risky"
          ? `${i.toEmail} looks like a shared or risky inbox.`
          : `We couldn't confirm that ${i.toEmail} exists.`;
    add("address_unverified", "confirm", `${why} If it comes back, that counts against your mailbox.`);
  }

  const text = `${i.subject}\n${i.body}`;
  if (!i.body.trim() || (!i.subject.trim() && !reply)) add("empty", "fix", i.body.trim() ? "The subject is empty." : "The email is empty.");
  // "Engineer [Remote]" is a job title, not a gap somebody forgot to fill in
  const left = (i.jobTitle ? text.replaceAll(i.jobTitle, " ") : text).match(PLACEHOLDER)?.[0];
  if (left) add("placeholder_left", "fix", `There's a placeholder left in the text: ${left}`);
  if (AI_LEFTOVER.test(i.body)) add("ai_leftover", "fix", "The text still has a note from the AI in it. Remove it first.");
  if (!i.attached && ATTACHED.test(i.body)) add("missing_attachment", "confirm", "The text says that something is attached, but nothing is.");
  if (ODD.test(text)) add("odd_instructions", "confirm", "Part of the text reads like instructions to an AI, maybe copied from a web page. Check it before you send it.");

  if (i.contactName && greetingMatches(i.body, i.contactName) === "mismatch") add("wrong_person", "confirm", `The email greets "${greetedName(i.body)}" but goes to ${i.contactName}.`);
  if (!reply && i.companyName && !wordIn(text, i.companyName)) {
    const other = i.otherCompanies.find((c) => c.length > 3 && !wordIn(i.companyName!, c) && wordIn(text, c));
    if (other) add("wrong_company", "confirm", `The email talks about ${other} but goes to ${company}.`);
  }

  if (!reply) {
    if (i.jobElsewhere) add("wrong_company", "confirm", `The ${i.jobTitle ?? "job"} job in this email isn't at ${company}. Write a new version before you send it.`);
    if (i.jobClosed) add("job_closed", "confirm", i.jobClosed);
    if (i.troublingNews && i.kind === "cold") add("bad_news", "confirm", `Recent news about ${company}: "${i.troublingNews}". It may be a bad moment to write.`);
    if (i.lastFirstEmailAt && i.kind === "cold") add("already_emailed", "confirm", `You already wrote to ${who} on ${i.lastFirstEmailAt.toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" })}.`);
    if (i.recipientBusy && i.kind === "cold") add("recipient_busy", "wait", i.recipientBusy.message, i.recipientBusy.until);
  }

  const missing = i.evidence.filter((e) => e.status === "not_found");
  if (missing.length) add("unsupported_claim", "confirm", `We couldn't find a source for: ${list(missing.flatMap((e) => e.problems))}.`);
  const allowed = i.allowedLinks.map(urlKey).filter(Boolean);
  const links = linksIn(i.body);
  const short = links.find((l) => SHORTENER.test(urlKey(l)));
  const unknown = i.textBy === "user" ? short : (short ?? links.find((l) => !allowed.some((a) => urlKey(l) === a || urlKey(l).startsWith(`${a}/`) || urlKey(l).startsWith(`${a}?`))));
  if (unknown) add("unknown_link", "confirm", short ? `${unknown} hides where it goes, and spam filters block links like that.` : `${unknown} isn't one of your links. Check it before you send it.`);

  if (!reply) {
    const spam = checkSpam(i.subject, i.body);
    if (spam.level === "risky") add("spam_risk", "confirm", `This may land in spam: ${list([...spam.issues, ...spam.hits.map((h) => `"${h.phrase}"`)])}.`);
    const words = i.body.split(/\s+/).filter(Boolean).length;
    if (words > 350) add("too_long", "confirm", `${words} words is long for a first email. Under 150 gets more replies.`);
  }

  if (i.approvedBy === "autopilot") {
    if (!i.autopilotUnlocked) add("autopilot_locked", "confirm", "Autopilot is locked right now, so this one needs your OK.");
    if (i.textBy === "template") add("template_text", "confirm", "The AI writer wasn't available, so this is backup text. Have a look before it goes out.");
  }
  if (!i.approvedBy) add("not_approved", "confirm", "Nobody approved this email yet.");

  // "Send anyway" answers confirm-type issues only, and only when the user said it about this text
  return out.filter((x) => !(x.action === "confirm" && i.confirmed.includes(x.code)));
}

export interface CheckLine {
  label: string;
  ok: boolean;
  note?: string;
}

const LINES: { label: string; codes: GateCode[]; when?: (i: GateInput) => boolean; note?: (i: GateInput) => string | null }[] = [
  { label: "Right person", codes: ["wrong_person", "no_recipient"] },
  { label: "Right company", codes: ["wrong_company"], when: (i) => i.kind !== "reply" && Boolean(i.companyName) },
  { label: "Job still open", codes: ["job_closed", "bad_news"], when: (i) => i.kind !== "reply", note: (i) => i.jobUnconfirmed },
  { label: "Address checked", codes: ["bad_address", "address_unverified"] },
  { label: "No reply yet", codes: ["already_replied"], when: (i) => i.kind !== "reply" },
  { label: "Not on a do-not-contact list", codes: ["opted_out"] },
  { label: "Not emailed too often", codes: ["already_emailed", "recipient_busy"], when: (i) => i.kind === "cold" },
  { label: "Nothing left blank", codes: ["placeholder_left", "empty", "ai_leftover", "missing_attachment", "odd_instructions"] },
  { label: "Every claim has a source", codes: ["unsupported_claim", "unknown_link"] },
  { label: "Reads like a person, not spam", codes: ["spam_risk", "too_long"], when: (i) => i.kind !== "reply" },
  { label: "Approved", codes: ["autopilot_locked", "template_text", "not_approved"] },
];

/** The same result as a list of ticks and crosses, to show the user and to keep with the sent email. */
export function gateChecklist(i: GateInput, issues: GateIssue[] = checkSend(i)): CheckLine[] {
  return LINES.filter((l) => l.when?.(i) ?? true).map((l) => {
    const issue = issues.find((x) => l.codes.includes(x.code));
    const note = issue ? issue.message : i.confirmed.some((c) => l.codes.includes(c)) ? "You confirmed this" : l.note?.(i);
    return { label: l.label, ok: !issue, ...(note ? { note } : {}) };
  });
}
