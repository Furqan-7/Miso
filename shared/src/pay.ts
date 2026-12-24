import type { JobForMatching, PayPeriod } from "./types";

const PER_YEAR: Record<PayPeriod, number> = { hour: 2080, day: 260, week: 52, month: 12, year: 1 };

/** Best reading of a pay figure when the posting doesn't say per what. Null when it could be either. */
export function inferPayPeriod(amount: number, currency?: string | null): PayPeriod | null {
  if (currency === "INR") return amount >= 300_000 ? "year" : amount >= 3_000 && amount < 150_000 ? "month" : null;
  if (currency && ["USD", "EUR", "GBP", "CAD", "AUD", "SGD"].includes(currency)) return amount >= 20_000 ? "year" : amount >= 1_000 && amount <= 12_000 ? "month" : amount <= 250 ? "hour" : null;
  return null;
}

/** Yearly value, so ₹40,000/month and ₹4,80,000/year compare as equal. Null when the period is unknown. */
export function annualPay(amount: number, period: PayPeriod | null | undefined, currency?: string | null): number | null {
  const p = period ?? inferPayPeriod(amount, currency);
  return p ? amount * PER_YEAR[p] : null;
}

/** 1,80,000 rupees are "1.8L", 152,000 dollars "152k". Small amounts stay exact: nobody wants 4,500 shown as "5k". */
function short(n: number, currency?: string | null): string {
  const by = (unit: number, name: string, digits = 1) => `${Number((n / unit).toFixed(digits))}${name}`;
  if (currency === "INR" && n >= 1e5) return n >= 1e7 ? by(1e7, " Cr", 2) : by(1e5, "L");
  if (n >= 1e6) return by(1e6, "M", 2);
  if (n >= 1e4) return by(1e3, "k", n >= 1e5 ? 0 : 1);
  return n.toLocaleString("en-US");
}

const SIGN: Record<string, string> = { INR: "₹", EUR: "€", GBP: "£", USD: "$" };

/** "₹18L–24L a year". Without a period when the post doesn't give one, "from" or "up to" when it gives one end. */
export function payText(job: Pick<JobForMatching, "salaryMin" | "salaryMax" | "currency" | "salaryPeriod">): string | null {
  const [min, max] = [job.salaryMin, job.salaryMax].map((n) => (n ? short(n, job.currency) : null));
  if (!min && !max) return null;
  const sign = SIGN[job.currency ?? ""] ?? (job.currency ? `${job.currency} ` : "");
  const amount = min === max ? `${sign}${min}` : min && max ? `${sign}${min}–${max}` : min ? `from ${sign}${min}` : `up to ${sign}${max}`;
  return job.salaryPeriod ? `${amount} ${job.salaryPeriod === "hour" ? "an" : "a"} ${job.salaryPeriod}` : amount;
}
