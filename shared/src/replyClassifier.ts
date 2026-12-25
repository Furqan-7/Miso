import { tidyText } from "./safeText";
import type { ReplyCategory } from "./types";

/** Clear requests to be left alone. One match is enough: the address is never written to again. */
const OPT_OUT: RegExp[] = [
  /(?:^|\n)[^\w\n]*unsubscribe\b|\b(?:please|pls|kindly|want to|like to|how (?:do|can) i)\s+unsubscribe\b|\bunsubscribe\s+(?:me|us|my|this)\b/i,
  /(?:^|\n)[^\w\n]*opt[- ]?out\b|\b(?:i|we|please|want to|like to)\b[^.?!\n]{0,20}\bopt(?:ing)?[- ]?(?:me\s+)?out\b/i,
  /\b(?:abmelden|d[ée]sabonne[rz]|darme de baja|no me contacte|cancelar (?:la )?suscripci[oó]n)\b/i,
  /\b(?:remove|delete|erase)\s+(?:me|us)\b/i,
  /\b(?:remove|delete|erase)\s+(?:my|our|this)\s+(?:e-?mail|address|name|contact|details|info(?:rmation)?|data)\b/i,
  /\btake\s+(?:me|us|my (?:e-?mail|address|name))\b[^.?!\n]{0,20}\boff\b/i,
  /\b(?:stop|quit|cease)\s+(?:e-?mailing|contacting|messaging|writing|spamming|bothering|sending)\b/i,
  /\b(?:do not|don['’]?t|never)\s+(?:ever\s+)?(?:e-?mail|contact|message|write(?: to)?|bother)\s+(?:me|us)\b/i,
  /\b(?:do not|don['’]?t|never)\s+(?:ever\s+)?send\s+(?:me|us)\s+(?:any\s+)?(?:more|further|these|such|e-?mails?|messages?|mail)\b/i,
  /\bno (?:more|further) (?:e-?mails?|messages?|contact|mail)\b/i,
  /[,.;:!?]\s*(?:just |so |then |and )?unsubscribe\b\W*(?:\n|$)/i,
  /\b(?:do not|don['’]?t|no longer)\s+(?:want|wish|like|care)\s+to\s+(?:be (?:contacted|e-?mailed|messaged|bothered)|hear from you|(?:receive|get)\s+(?:(?:any|these|this|such|your|more|further|kind of)\s+)*(?:e-?mails?|messages?|mail|spam|outreach))\b/i,
  /\brefrain from (?:e-?mailing|contacting|messaging|writing|sending)\b/i,
  /\b(?:address|e-?mail|data|details|info(?:rmation)?)\b[^\n]{0,40}\b(?:remove|delete|erase)\s+(?:it|them)\b/i,
  /\b(?:lose|forget)\s+my\s+(?:e-?mail|address|contact|details|name)\b/i,
  /\bright to (?:erasure|object)\b/i,
];
/**
 * What a mail app sends for its "Unsubscribe" button when the sender left an address instead of a web page:
 * nothing but this subject, with our number of the email behind it. Null for any other mail.
 */
export function unsubscribeMail(subject: string): { id?: string } | null {
  const m = subject.match(/^\s*unsubscribe(?:\s+([\w-]{8,64}))?\s*$/i);
  return m && (m[1] ? { id: m[1] } : {});
}
/** Angry replies count as complaints: they opt the address out and slow the mailbox down. */
const ANGRY: RegExp[] = [
  /\bleave me alone\b/i,
  /\b(?:piss|f\W?[u*]\W?[c*]\W?k)\W? ?off\b/i,
  /\b(?:this is|it['’]?s|stop the|stop this) (?:spam|harassment|spamming)\b/i,
  /\bstop spamming\b/i,
  /\b(?:report(?:ed|ing)?|mark(?:ed|ing)?|flag(?:ged|ging)?)\b[^.?!\n]{0,25}\bspam\b/i,
];

const POSITIVE: { category: ReplyCategory; re: RegExp; weight: number }[] = [
  { category: "asked_for_resume", re: /\b(?:send|share|attach|forward|email)\b[^.?!\n]{0,30}\b(?:resume|résumé|cv|portfolio)\b|\b(?:resume|résumé|cv)\b[^.?!\n]{0,20}\?/gi, weight: 4 },
  { category: "interested", re: /\b(?:would love to|['’]d love to|call me|when can (?:you|we)|can (?:you|we) (?:chat|talk|meet)|happy to (?:chat|talk|connect|meet)|let['’]?s (?:chat|talk|connect|set up|schedule|meet|do)|are you (?:free|available)|what(?:['’]?s| is| are) your (?:availability|timings?)|book a (?:time|call|slot)|schedule a (?:call|chat|time)|calendly|cal\.com|next steps|interview|sounds (?:great|interesting|good)|interested|(?:jump|hop|get) on a (?:quick )?call|time (?:to|for a) (?:chat|call|talk)|available for)\b/gi, weight: 3 },
];

/** "isn't", "dont", "won't"… spelled out, because "want", "went" and "recent" end in "nt" too. */
const NT = "(?:is|are|was|were|do|does|did|ca|wo|would|could|should|have|has|had)n['’]?t";
const JOB = "(?:roles?|positions?|openings?|vacanc(?:y|ies)|spots?)";
/** The many ways to say no to the job. "We aren't just hiring one person" and "not looking at email" aren't among them. */
const REJECTED = new RegExp(
  [
    `\\b(?:not|${NT}|no longer) (?:currently |actively |really )?(?:hiring|recruiting|accepting|looking(?! (?:at|into|forward)))\\b`,
    `\\b(?:stopped|paused|finished) (?:all )?(?:hiring|recruiting)\\b|\\bhiring (?:freeze|pause|(?:is|has been) (?:paused|frozen|closed|on hold))\\b`,
    `\\bno (?:open |current |suitable )?${JOB}\\b|\\bno longer (?:open|available)\\b`,
    `\\b(?:do|does|did)(?: not|n['’]?t) (?:currently |really |actually )?have (?:any|an?) (?:\\w+ )?${JOB}\\b`,
    `\\b(?:is|are)(?: not|n['’]?t) (?:currently |really )?(?:any|an?) (?:\\w+ )?${JOB}\\b`,
    `\\b(?:position|role|spot|vacancy|job|opening|internship) (?:has been|is|was) (?:already |now |since )?(?:filled|closed|taken)\\b|\\b(?:already|just) filled\\b`,
    `(?<!\\b(?:not|never|${NT}) (?:yet )?)\\bfilled (?:the|this|that|our) ${JOB}\\b`,
    `\\b(?:team|batch|cohort) is (?:already |currently )?full\\b`,
    `\\b(?:do not|don['’]?t) (?:currently |really |actually )?(?:hire|recruit|take(?: on)?) (?:any |new |more )?(?:interns?|freshers?|juniors?|students?|contractors?|freelancers?|candidates?)\\b`,
    `\\bnot (?:for us|something we (?:need|want))\\b|\\balready (?:found|hired) (?:someone|somebody)\\b|\\bnot able to (?:offer|hire)\\b`,
    // "I don't think it's a fit", "isn't the right match"
    `\\b(?:not|${NT})(?: (?:think|believe|feel|see)(?: that)?(?: (?:it|this|you|we|there)(?:['’]?s|['’]?re|['’]?d be| is| are| would be)?)?)?(?: quite| really)? (?:a|the) (?:right |good |great |best |strong )?(?:fit|match)\\b`,
    `\\b(?:not|${NT}|cannot|unable) (?:to )?(?:be )?(?:able to )?(?:proceed(?:ing)?|(?:move|moving|go|going) (?:forward|ahead))\\b`,
    `\\b(?:move|moving|go|going|went|gone) (?:(?:forward|ahead) )?with (?:other|another|a different|someone else)\\b|\\b(?:chosen|selected|hired) (?:someone else|another|a different|other)\\b`,
    `\\bwon['’]?t be (?:moving|able)\\b|\\b(?:are|is) unable to (?:offer|move)\\b|\\bregret to\\b`,
    `\\b(?:we|i)['’]?(?:ll| will) (?:have to )?pass\\b(?!\\s+(?:(?:this|it|that|you|your\\s+\\w+)\\s+)?(?:along|on|over)\\b)|\\bpass on this\\b|\\bgoing to (?:have to )?pass\\b(?! (?:this|it|that|you))`,
    `\\bkeep your (?:details|resume|profile|cv) on file\\b|\\bno,? thanks?\\b|\\bno thank you\\b`,
  ].join("|"),
  "gi",
);
/** Said before a no, but also before "I'm travelling this week". */
const UNFORTUNATELY = /\bunfortunately\b/i;
/** The whole answer is "No" or "Yes please", maybe with a name under it. */
const JUST_NO = /^(?:sorry\W+)?(?:no|nope|nah)\W*$/i;
const JUST_YES = /^(?:yes|yep|yeah|sure|absolutely|definitely|of course)(?:[\s,]+(?:please|thanks?|thank you|of course|sure))*\W*$/i;

const OUT_OF_OFFICE = /\b(?:out of (?:the )?office|ooo|on (?:annual |parental |sick |maternity |paternity )?leave|on (?:vacation|holiday)|away (?:until|from)|limited access to (?:my )?e-?mail|auto(?:matic)?[- ]?(?:reply|response)|currently travell?ing)\b/gi;

/** Followed by a name, an address or "our/my …", so a "Contact: +1 555" signature doesn't count. */
const REFERRAL = /\b(?:[Rr]each out to|[Gg]et in touch with|[Tt]alk to|[Ss]peak (?:to|with)|[Cc]ontact|[Ee]mail|[Ww]rite to|[Cc]onnect (?:you )?with|[Ll]oop(?:ing)? in|[Cc][Cc]['’]?(?:ing|d)?|[Ii]ntroduc(?:e|ing) you to|[Ff]orward(?:ed|ing) (?:this|you|it) to)\s+(?:(?:our|my|the)\s+\w+|(?:her|him|them)\b[^.?!\n]{0,20}\s[\w.+-]+@[\w-]+\.\w+|[A-Z][\p{L}'’-]+|[\w.+-]+@[\w-]+\.\w+)/gu;
const WRONG_PERSON = /\b(?:not|n['’]t) the (?:right|best) person\b|\b(?:better|right) person\b|\bwrong person\b/gi;

const LEFT_COMPANY = /\b(?:no longer (?:with|at|works?|working|employed|part of)|(?:has|have) left (?:the )?(?:company|organi[sz]ation|team|[A-Z]\w+)|(?:mailbox|inbox|address|account) is (?:no longer|not) (?:monitored|in use|active))\b/i;

/** Words that flip what follows: "not interested", "don't have time for a call". */
const NEGATION = new RegExp(`\\b(?:not|no|never|cannot|unable|without|nor|neither|nobody|none|hardly|${NT}|no longer)\\b`, "i");
const NOT_NEGATIVE = /\b(?:can['’]?t|cannot|couldn['’]?t) wait\b|\bno (?:problem|worries|rush|issue)\b|\bwhy (?:not|don['’]?t we)\b|\bnot only\b|\bwouldn['’]?t mind\b/gi;

export interface ClassifiedReply {
  category: ReplyCategory;
  confidence: number;
  asksForAvailability: boolean;
  scores: Partial<Record<ReplyCategory, number>>;
  /** Reads as a complaint, not just a "no". */
  angry: boolean;
  /** The person doesn't work there any more, or nobody reads this inbox. */
  leftCompany: boolean;
}

/** Below this, treat the category as a hint only: nothing automatic should follow from it. */
export const SURE_ENOUGH = 0.75;

/** Strip quoted history ("On Tue, X wrote:" and lines starting with ">"). */
export function stripQuoted(body: string): string {
  const cut = tidyText(body, 100_000).split(/\n\s*(?:On [^\n]{5,200}(?:\n[^\n]{0,120})?wrote:|-{2,} ?(?:Original|Forwarded) Message ?-{2,}|_{10,}|From: .+\n(?:Sent|Date|To): )/i)[0];
  return cut
    .split("\n")
    .filter((l) => !l.trim().startsWith(">"))
    .join("\n")
    .trim()
    .slice(0, 20_000);
}

/** Is this match turned around by a "not", "don't" or "no" earlier in the same clause? */
function negated(text: string, index: number, match: string): boolean {
  const clause = text.slice(Math.max(0, index - 70), index).split(/[.?!;\n]|,\s+(?:but|and|so)\b|\bbut\b/i).pop() ?? "";
  const words = clause.replace(NOT_NEGATIVE, " ").trim().split(/\s+/).slice(-6).join(" ");
  // "no, thanks, happy to chat" is rare; "not interested" and "won't have time to talk" are not
  return NEGATION.test(words) || /^(?:not|no)\b/i.test(match);
}

export function classifyReplyHeuristic(subject: string, body: string): ClassifiedReply {
  const own = stripQuoted(body);
  const text = `${subject}\n${own}`.replace(/’/g, "'");
  const scores: Partial<Record<ReplyCategory, number>> = {};
  const add = (c: ReplyCategory, n: number) => (scores[c] = (scores[c] ?? 0) + n);

  const auto = /^\s*(auto(matic)?[- ]?(reply|response)|out of office)/i.test(subject) || /out of (the )?office/i.test(subject);
  const angry = ANGRY.some((re) => re.test(own));
  const optOut = angry || unsubscribeMail(subject) !== null || /^\s*(?:please\s+)?stop\W*$/i.test(own) || OPT_OUT.some((re) => re.test(own));

  for (const r of POSITIVE) {
    let yes = 0;
    let no = 0;
    for (const m of text.matchAll(r.re)) {
      if (!negated(text, m.index, m[0])) yes++;
      // "Not interested" and "no time for a call" are an answer; "no need to send your CV" and "not available for a call today" aren't
      else if (/^(?:interested|time )/i.test(m[0])) no++;
    }
    if (yes) add(r.category, r.weight * Math.min(yes, 3));
    if (no) add("rejected", 4 * Math.min(no, 2));
  }
  const first = own.split("\n").map((l) => l.trim()).find(Boolean) ?? "";
  if (JUST_NO.test(first)) add("rejected", 4);
  if (JUST_YES.test(first)) add("interested", 3);
  const rejections = [...text.matchAll(REJECTED)];
  if (rejections.length) add("rejected", 4 * Math.min(rejections.length, 3));
  if (UNFORTUNATELY.test(text)) add("rejected", 1.5);
  const away = text.match(OUT_OF_OFFICE)?.length ?? 0;
  if (away) add("out_of_office", 5 * Math.min(away, 3));
  if (auto) add("out_of_office", 10);
  const pointers = own.match(REFERRAL)?.length ?? 0;
  if (pointers) add("referral", 4 * Math.min(pointers, 2));
  if (WRONG_PERSON.test(own)) add("referral", 3);
  WRONG_PERSON.lastIndex = 0;

  // "Unfortunately … but feel free to reach out to x@acme.io" → the useful part is the referral
  if (scores.referral && scores.rejected && /(?<![\w.+-])[\w.+-]+@[\w-]+\.\w+/.test(own)) scores.referral += 4;
  // "interested" + "send your resume" → the resume request is the actionable bit
  if (scores.asked_for_resume && scores.interested) scores.asked_for_resume += 2;
  // "On holiday until Monday, but let's talk after that" comes from a person. Calling it an automatic message would hide a real answer
  if (away && !auto && (scores.interested || scores.asked_for_resume || rejections.length)) scores.out_of_office = 1;

  const asksForAvailability = /\b(availability|available|free (to|for|on|this|next)|time(s)? (that )?work|when (are|would) you|schedule|book a)\b/i.test(text);
  const base = { asksForAvailability, scores, angry, leftCompany: LEFT_COMPANY.test(own) };
  if (optOut && !(auto && !angry)) return { ...base, category: "opted_out", confidence: 0.97, asksForAvailability: false };

  const ranked = (Object.entries(scores) as [ReplyCategory, number][]).sort((a, b) => b[1] - a[1]);
  if (!ranked.length) return { ...base, category: "other", confidence: 0.3 };
  const total = ranked.reduce((s, [, v]) => s + v, 0);
  const [category, top] = ranked[0];
  // One weak phrase is a hint; several, or a clear "no", is an answer
  const ceiling = top >= 6 ? 0.95 : top >= 4 ? 0.88 : top >= 3 ? 0.78 : 0.6;
  let confidence = Number(Math.min(ceiling, 0.45 + (top / total) * 0.5).toFixed(2));
  // "We aren't hiring, but …": whatever comes after the "but" may matter more, so don't close anything over it
  const last = rejections.at(-1);
  if (category === "rejected" && last && /\b(?:but|however|although|though|that said)\b/i.test(text.slice(last.index + last[0].length))) confidence = Math.min(confidence, 0.6);
  // A yes and a no in the same reply: say we don't know instead of picking one
  const opposed = scores.interested && scores.rejected && Math.min(scores.interested, scores.rejected) / Math.max(scores.interested, scores.rejected) > 0.6;
  if (opposed && (category === "interested" || category === "rejected")) return { ...base, category: "other", confidence: 0.5 };
  return { ...base, category, confidence };
}

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
const DAYS = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"];

/** "I'm away until 12 January" → that date, so follow-ups wait until they're back. */
export function parseReturnDate(text: string, now: Date): Date | null {
  const after = text.match(/\b(?:until|till|through|back (?:in the office )?(?:on|in)?|return(?:ing)?(?: to the office)?(?: on)?|away to)\s+(?:on\s+)?([^.\n]{3,40})/i)?.[1]?.toLowerCase();
  if (!after) return null;
  const month = after.match(/\b(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\b/);
  let date: Date | null = null;
  if (month) {
    const day = after.match(/\b(\d{1,2})(?:st|nd|rd|th)?\b/);
    const year = after.match(/\b(20\d{2})\b/);
    if (!day || Number(day[1]) < 1 || Number(day[1]) > 31) return null;
    date = new Date(Date.UTC(year ? Number(year[1]) : now.getUTCFullYear(), MONTHS.indexOf(month[1]), Number(day[1]), 9));
    // "until 3 January", written in December, means next year
    if (!year && date.getTime() < now.getTime() - 14 * 86400000) date.setUTCFullYear(date.getUTCFullYear() + 1);
  } else {
    const weekday = DAYS.findIndex((d) => new RegExp(`\\b${d}\\b`).test(after));
    if (weekday < 0) return null;
    const ahead = (weekday - now.getUTCDay() + 7) % 7 || 7;
    date = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + ahead, 9));
  }
  const days = (date.getTime() - now.getTime()) / 86400000;
  return days > 0 && days < 200 ? date : null;
}
