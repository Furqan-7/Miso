import { annualPay, inferPayPeriod, tidyText, type PayPeriod } from "shared";

export interface Pay {
  min: number | null;
  max: number | null;
  currency: string | null;
  /** What the figures are per. Null when the text doesn't say. */
  period: PayPeriod | null;
}
const NOTHING: Pay = { min: null, max: null, currency: null, period: null };

/** "per hour", "/mo", "LPA", "per-year-salary", "1 YEAR" → what the figure is per. */
export function parsePayPeriod(s?: string | null): PayPeriod | null {
  if (!s) return null;
  if (/\b(?:lpa|lakhs? per annum|(?:per|a|an|1)[- ]?(?:year|annum)|annual(?:ly)?|yearly|p\.a\.?)(?![a-z])|\/\s?(?:yr|year|annum)\b|^\s*pa\b/i.test(s)) return "year";
  if (/\b(?:(?:per|a|1)[- ]?month|monthly|p\.m\.?)(?![a-z])|\/\s?(?:mo|mth|month)\b|^\s*pm\b/i.test(s)) return "month";
  if (/\b(?:(?:per|a|1)[- ]?week|weekly)\b|\/\s?(?:wk|week)\b/i.test(s)) return "week";
  if (/\b(?:(?:per|a|1)[- ]?day|daily)\b|\/\s?day\b/i.test(s)) return "day";
  if (/\b(?:(?:per|an|1)[- ]?hour|hourly)\b|\/\s?(?:hr|hour|h)\b/i.test(s)) return "hour";
  return null;
}

/** Longer spellings first: "CA$" isn't "$". */
const CURRENCIES: [code: string, spelled: RegExp][] = [
  ["CAD", /^(?:CA\$|C\$|CAD)$/i],
  ["AUD", /^(?:AU\$|A\$|AUD)$/i],
  ["SGD", /^(?:SG\$|S\$|SGD)$/i],
  ["NZD", /^(?:NZ\$|NZD)$/i],
  ["HKD", /^(?:HK\$|HKD)$/i],
  ["BRL", /^(?:R\$|BRL)$/i],
  ["USD", /^(?:US\$|USD|\$)$/i],
  ["INR", /^(?:₹|INR|Rs\.?)$/i],
  ["EUR", /^(?:€|EUR|euros?)$/i],
  ["GBP", /^(?:£|GBP)$/i],
  ["JPY", /^(?:¥|JPY|yen)$/i],
  ["CHF", /^CHF$/i],
  ["PLN", /^PLN$/i],
  ["SEK", /^SEK$/i],
  ["AED", /^AED$/i],
];
const codeOf = (s?: string) => (s && CURRENCIES.find(([, re]) => re.test(s))?.[0]) || null;
const CURRENCY = String.raw`(?:\b(?:CA|AU|SG|NZ|HK|US|C|A|S|R)\$|[$€£₹¥]|\b(?:CAD|AUD|SGD|NZD|HKD|BRL|USD|INR|EUR|GBP|JPY|CHF|PLN|SEK|AED)\b|\bRs\.?(?=\s?\d))`;
const MONEY = new RegExp(String.raw`(${CURRENCY})?\s?~?(?<![\d.,])(\d{1,3}(?:[ .,]\d{2,3})*[ .,]\d{3}(?!\d)(?:\.\d\d(?!\d))?|\d+(?:[.,]\d{1,2})?)(?![\d%])\s?(k|m|lpa|lakhs?|lacs?|l|cr|crores?)?(?![a-z\d])(\s?${CURRENCY})?`, "gi");
const UNITS: [RegExp, number][] = [[/^k$/i, 1_000], [/^m$/i, 1_000_000], [/^(?:lpa|l|la(?:kh|c)s?)$/i, 100_000], [/^cr/i, 10_000_000]];
const TO = /^\s*\+?\s*(?:-|–|—|−|~|to|up to)\s*$/i;

/** Money that isn't pay: a prize, a signing bonus, what a company raised, how many users it has. */
const NOT_PAY = /^\s*(?:\([^)]*\))?[\s)\]]*(?:[a-z-]+\s+)?(?:sign(?:ing)?[- ]on|signing|joining|bonus|equity|stock|options|prize|relocation|home[- ]office|learning|wellness|equipment|referral|budget|funding|raised|seed|valuation|arr|mrr|revenue|users?|customers?|employees|people|developers|companies|stars|downloads|requests|teams|members)\b/i;
const TARGET = /\b(?:ote|on[- ]target)\b/i;

/** "90.000" and "6,00,000" are whole numbers, "35,3" and "3.5" aren't. */
function toNumber(raw: string): number {
  const s = raw.replace(/ /g, "");
  const whole = s.match(/^(\d{1,3}(?:[.,]\d{2,3})*[.,]\d{3})(\.\d\d)?$/);
  if (whole) return Number(whole[1].replace(/[.,]/g, "") + (whole[2] ?? ""));
  return Number(/^\d+,\d{1,2}$/.test(s) ? s.replace(",", ".") : s.replace(/,/g, ""));
}

/** Rough worth in dollars, only to tell a year's pay from a month's or an hour's. */
const WORTH: Record<string, number> = { INR: 0.012, JPY: 0.0065, BRL: 0.19, PLN: 0.27, SEK: 0.1, AED: 0.27, HKD: 0.13 };
const believable = (amount: number, period: PayPeriod | null, currency: string | null) => {
  const year = (annualPay(amount, period, currency) ?? 0) * (WORTH[currency ?? ""] ?? 1);
  return year >= 500 && year <= 5_000_000;
};

/**
 * Pay as postings write it: "$120k – $150k", "₹6–9 LPA", "$195–250K", "€90.000", "£2,500-£3,000/month",
 * "up to $300k", "$30-40/hr". Several ranges of the same kind become one; a range in another currency or
 * for another period is left out.
 */
export function parseSalary(text?: string | null): Pay {
  if (!text) return NOTHING;
  const s = tidyText(text, 30_000).replace(/\b401\s?\(?k\)?/gi, "").replace(/(\d)['’](?=\d{3}\b)/g, "$1,");
  const tokens = [...s.matchAll(MONEY)].map((m) => ({
    n: toNumber(m[2]),
    unit: m[3]?.toLowerCase(),
    // "$120K CAD": the code says which dollar
    named: m[1] && m[1] !== "$" ? codeOf(m[1]) : codeOf(m[4]?.trim()),
    dollar: m[1] === "$",
    start: m.index,
    end: m.index + m[0].length,
  }));
  type Token = (typeof tokens)[number];
  const value = (t: Token, unit = t.unit) => t.n * (UNITS.find(([re]) => unit && re.test(unit))?.[1] ?? 1);

  const found: (Pay & { target: boolean; size: PayPeriod | null })[] = [];
  for (let i = 0; i < tokens.length; i++) {
    const a = tokens[i];
    const next = tokens[i + 1];
    const b = next && TO.test(s.slice(a.end, next.start)) ? next : null;
    const last = b ?? a;
    const before = s.slice(tokens[i - 1]?.end ?? 0, a.start).replace(/[~≈]\s*$/, "");
    if (b) i++;
    const after = s.slice(last.end, tokens[i + 1]?.start ?? s.length);
    const lpa = /^(?:lpa|l|la)/.test(last.unit ?? "");
    const currency = a.named ?? b?.named ?? (a.dollar || b?.dollar ? "USD" : lpa ? "INR" : null);
    // Millions are what companies raise; only yen salaries are written that way
    if (NOT_PAY.test(s.slice(last.end)) || ((a.unit === "m" || last.unit === "m") && currency !== "JPY")) continue;
    // "$100-120k" means 100k to 120k
    let low = value(a, !a.unit && b?.unit && a.n <= b.n ? b.unit : a.unit);
    const high = b ? value(b) : low;
    if (!b && !currency && s.trim() !== s.slice(a.start, a.end).trim()) continue; // a bare "10k" can be anything
    if (b && !currency && !b.unit && low < 10_000) continue;
    if (low > high) low = high;
    let period = last.unit === "lpa" ? "year" : (parsePayPeriod(after.slice(0, 40)) ?? parsePayPeriod(before.slice(-40)));
    if (period && !believable(high, period, currency)) period = null;
    const size = period ?? inferPayPeriod(high, currency);
    if (high < 1000 && !size) continue;
    const open = !b && /^\+(?![a-z\d])/i.test(after); // "$150k+", but not "$150k + equity"
    found.push({
      min: !b && /\b(?:up to|max(?:imum)?|to)\s*:?\s*$/i.test(before) ? null : low,
      max: !b && (open || /\b(?:from|starting(?: at)?|min(?:imum)?|at least|over)\s*:?\s*$/i.test(before)) ? null : high,
      currency,
      period,
      target: TARGET.test(before.slice(-20)) || TARGET.test(after.slice(0, 12)),
      size,
    });
  }
  // What they pay for sure goes before what's possible with commission
  const sure = found.filter((f) => !f.target);
  const [first, ...rest] = sure.length ? sure : found;
  if (!first) return NOTHING;
  const same = [first, ...rest.filter((r) => r.currency === first.currency && r.size === first.size)];
  const lows = same.map((r) => r.min ?? r.max!);
  const highs = same.map((r) => r.max ?? r.min!);
  return {
    min: same.length > 1 ? Math.min(...lows) : first.min,
    max: same.length > 1 ? Math.max(...highs) : first.max,
    currency: first.currency,
    period: first.period ?? same.find((r) => r.period)?.period ?? null,
  };
}
