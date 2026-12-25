import { annualPay } from "./pay";
import type { PayPeriod } from "./types";

export interface ScamCheckInput {
  title: string;
  company: string;
  description: string;
  url?: string | null;
  contactEmail?: string | null;
  salaryMin?: number | null;
  salaryMax?: number | null;
  currency?: string | null;
  salaryPeriod?: PayPeriod | null;
  /** Posted on the company's own site or hiring page, not by someone anonymous. */
  verifiedSource?: boolean;
}

export interface ScamResult {
  score: number; // 0 (clean) .. 100 (very likely a scam)
  level: "low" | "medium" | "high";
  reasons: string[];
}

/**
 * Rules look at one sentence at a time. `applicant` rules only count when the sentence is about the
 * person applying: "pay a security deposit to join" is a scam, "tenants pay security deposits in our
 * app" is a product.
 */
const RULES: { re: RegExp; weight: number; reason: string; applicant?: boolean; strong?: boolean }[] = [
  { re: /\b(registration|training|security|joining|processing|onboarding|kit) (fees?|deposits?|charges?)\b/i, weight: 45, reason: "Asks for a fee or deposit", applicant: true, strong: true },
  { re: /\b(?:pay|deposit|transfer|send)\s+(?:us\s+|a\s+|an\s+|the\s+|some\s+|rs\.?\s*|inr\s*|[$₹€£]\s?)[^.]{0,40}\b(?:before (?:joining|starting|you (?:start|join))|to (?:start|join|begin|confirm|secure|activate))\b/i, weight: 35, reason: "Asks for payment before starting", strong: true },
  { re: /\b(?:telegram|whats ?app)\b/i, weight: 25, reason: "Interview or contact only over Telegram/WhatsApp", applicant: true },
  { re: /\b(?:paid (?:in|via|with)|salary (?:in|via)|stipend (?:in|via)|(?:buy|purchase) (?:us )?(?:some )?)\s*(?:the )?(?:gift cards?|crypto(?:currency)?|bitcoin|btc|usdt)\b/i, weight: 30, reason: "Mentions gift cards or crypto payments", strong: true },
  { re: /\b(no experience (needed|required)|anyone can apply)\b[^.]{0,80}\b(earn|income|\$\d)/i, weight: 20, reason: "\"No experience\" combined with earnings promises" },
  { re: /\b(earn|make) (up to )?[$₹€£]?\s?\d[\d,]*\s*(\+\s*)?(per|a|\/)\s*(day|week)\b/i, weight: 25, reason: "Promises daily/weekly earnings" },
  { re: /\b(data entry|typing job|form filling|copy[- ]paste) (job|work|intern|operator|executive|from home|-)|\b(typing job|form filling job|copy[- ]paste job)\b/i, weight: 15, reason: "Common scam job category (data entry/typing)" },
  { re: /\b(?:send|share|provide|submit)\s+(?:us\s+)?(?:a cop(?:y|ies) of\s+)?your\s+(?:bank|aadhaar|ssn|social security|passport|pan)\b/i, weight: 40, reason: "Asks for bank or ID documents upfront", strong: true },
  { re: /\b(?:we(?:['’]ll| will)? (?:send|mail)|you(?:['’]ll| will)? receive|deposit)\b[^.]{0,30}\b(?:a|the) (?:check|cheque)\b[^.]{0,60}\b(?:equipment|supplies|laptop|purchase)\b/i, weight: 35, reason: "Cheque-for-equipment pattern", strong: true },
  { re: /\b(urgent(ly)?|immediate) (hiring|joining|requirement)\b.{0,300}\b(limited (seats|slots))\b/i, weight: 15, reason: "High-pressure urgency" },
  { re: /\b(mlm|multi[- ]level marketing|network marketing|refer (and|&) earn)\b/i, weight: 30, reason: "Multi-level marketing" },
];

const APPLICANT = /\b(you|your|candidates?|applicants?|selected|shortlisted|joinees?|freshers?|hr|recruiters?|interviews?|apply|resume|cv|before (?:joining|starting)|to (?:start|join|begin|apply|confirm|activate|secure))\b|^\s*(?:please\s+)?(?:pay|deposit|contact|message|dm|text)\b/i;
/** What the applicant would build, not what they're asked for. */
const PRODUCT = /\b(?:you(?:['’]ll| will)?|we|our|team)\b[^.]{0,30}\b(?:build|own|ship|design|develop|work on|maintain|scale|help|let|enable|power|process|automate|integrate|support)\w*\b/i;
const DENIED = /\b(?:no|never|not|don['’]?t|do not|without|free of)\b[^.]{0,30}\b(?:fees?|charges?|deposits?|pay|telegram|whats ?app|bank|passport|aadhaar)\b/i;

const FREE_MAIL = /@(gmail|yahoo|hotmail|outlook|rediffmail|proton(mail)?|aol|icloud|ymail)\.(com|in|me)$/i;
const SHORTENER = /\b(bit\.ly|tinyurl\.com|t\.co|goo\.gl|cutt\.ly|rb\.gy|forms\.gle)\b/i;

export function detectScam(job: ScamCheckInput): ScamResult {
  const text = `${job.title}\n${job.description}`;
  const sentences = text.split(/(?<=[.!?])\s+|\n+/).filter((s) => s.trim());
  const reasons: string[] = [];
  let score = 0;
  let strong = false;
  for (const r of RULES) {
    const hit = sentences.some((s) => r.re.test(s) && !DENIED.test(s) && (!r.applicant || (APPLICANT.test(s) && !PRODUCT.test(s))));
    if (!hit) continue;
    score += r.weight;
    strong ||= Boolean(r.strong);
    reasons.push(r.reason);
  }
  const emails = [...(job.contactEmail ? [job.contactEmail] : []), ...(text.match(/(?<![\w.+-])[\w.+-]+@[\w-]+\.[\w.]+/g) ?? []).map((e) => e.replace(/\.$/, ""))];
  if (emails.some((e) => FREE_MAIL.test(e)) && !/freelance|personal project/i.test(text)) {
    score += 20;
    reasons.push("Recruiter uses a free email address instead of a company domain");
  }
  if ((job.url && SHORTENER.test(job.url)) || SHORTENER.test(text)) {
    score += 10;
    reasons.push("Uses link shorteners or generic forms");
  }
  if (!job.verifiedSource && job.description.trim().length < 120) {
    score += 10;
    reasons.push("Very short description with few details");
  }
  // Unrealistic pay: > $250k/yr or ₹50 lakh+ for junior / intern titles, whatever period it's written in
  const pay = job.salaryMax ?? job.salaryMin ?? 0;
  const yearly = pay ? annualPay(pay, job.salaryPeriod, job.currency) ?? 0 : 0;
  if (/\b(intern|junior|entry|fresher|trainee)\b/i.test(job.title)) {
    if ((job.currency === "USD" && yearly > 250_000) || (job.currency === "INR" && yearly > 5_000_000)) {
      score += 25;
      reasons.push("Pay is unrealistically high for the level");
    }
  }
  if (!job.company || /^(confidential|hidden|n\/a|unknown)$/i.test(job.company.trim())) {
    score += 10;
    reasons.push("Company name is hidden");
  }
  // The company's own hiring page is good evidence that the job exists; a request for money still counts
  if (job.verifiedSource) score = Math.round(score * (strong ? 0.7 : 0.4));
  score = Math.min(100, score);
  return { score, level: score >= 50 ? "high" : score >= 25 ? "medium" : "low", reasons };
}
