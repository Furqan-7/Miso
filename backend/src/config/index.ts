import "dotenv/config";
import { setSecret } from "db/secret";
import { AI_PROVIDERS } from "shared";
import { z } from "zod";

/** "true"/"1"/"yes" → true, "false"/"0"/"no"/"" → false (z.coerce.boolean treats "false" as true). */
const bool = (def: boolean) =>
  z
    .string()
    .optional()
    .transform((v) => (v === undefined || v.trim() === "" ? def : ["true", "1", "yes", "on"].includes(v.trim().toLowerCase())));

/** A blank line in .env means "use the default", not zero. */
const amount = (def: number) =>
  z
    .string()
    .optional()
    .transform((v) => (v === undefined || v.trim() === "" ? def : Number(v)))
    .pipe(z.number().min(0));

/** Text where a blank line means "not set". */
const text = z.string().optional().transform((v) => v?.trim() || undefined);
const price = text.transform((v) => (v === undefined ? undefined : Number(v))).pipe(z.number().min(0).optional());

const list = (s: string) => s.split(",").map((x) => x.trim()).filter(Boolean);

/** Where jobs and news come from. "ats" is the companies' own hiring pages. */
export const SOURCES = ["ats", "remotive", "remoteok", "hn", "yc", "x", "funding"] as const;

const DEFAULT_JWT = "dev-secret-change-me-please-32chars";
const DEFAULT_ENC = "dev-encryption-key-change-me-32bytes!";

const Env = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  PORT: z.coerce.number().default(3001),
  DATABASE_URL: z.string().default("postgres://postgres:postgres@localhost:5432/jobpilot"),
  REDIS_URL: z.string().default("redis://localhost:6379"),
  JWT_SECRET: z.string().min(16).default(DEFAULT_JWT),
  ENCRYPTION_KEY: z.string().min(16).default(DEFAULT_ENC),
  APP_URL: z.string().default("http://localhost:3000"),
  API_URL: z.string().default("http://localhost:3001"),
  /** "cloud": a website where people sign up. "local": one person, on their own computer, with their own AI key. */
  MISO_EDITION: z.enum(["cloud", "local"]).default("cloud"),
  /** Laptop: where the website runs, so that this server can stand in front of it and everything has one address. */
  WEB_URL: text,
  /** The address to listen on. Not set = every address on a server, only this computer on a laptop. */
  LISTEN_HOST: text,
  /** Set by the program behind Miso's icon on a laptop, which starts this server and talks to it. */
  MISO_LAUNCHER: bool(false),

  /** Whose AI does the work. Not set = the first one below that has a key. On a laptop the settings page decides. */
  AI_PROVIDER: text.pipe(z.enum(AI_PROVIDERS).optional()),
  /** Not set = the model Miso recommends for that company. */
  AI_MODEL: text,
  ANTHROPIC_API_KEY: text,
  OPENAI_API_KEY: text,
  GEMINI_API_KEY: text,
  /** The older name of AI_MODEL, when Claude was the only choice. */
  ANTHROPIC_MODEL: text,
  AI_DISABLED: bool(false),
  /** Most the whole platform spends on AI in a day (UTC), in dollars. 0 = no limit. */
  AI_DAILY_BUDGET_USD: amount(25),
  /** Dollars per million tokens, for a model that isn't in shared/src/aiModels.ts or when the prices there are old. */
  AI_PRICE_INPUT: price,
  AI_PRICE_OUTPUT: price,

  /** Who runs this Miso (comma list). They see the admin page once they confirmed their address. */
  ADMIN_EMAILS: z.string().default(""),
  /** Sends account emails (password reset, confirmation, notices) through resend.com. */
  RESEND_API_KEY: z.string().optional(),
  MAIL_FROM: z.string().default("Miso <no-reply@localhost>"),
  /** Web servers between a visitor and this API that report the visitor's address. 1 = only the web app. */
  TRUST_PROXY: amount(1),
  /** Chrome extension ids that may sign in (comma list). Any id works outside production. */
  EXTENSION_IDS: z.string().default(""),

  GOOGLE_CLIENT_ID: z.string().optional(),
  GOOGLE_CLIENT_SECRET: z.string().optional(),
  GOOGLE_PUBSUB_TOPIC: z.string().optional(), // projects/<id>/topics/<name>
  GOOGLE_PUBSUB_VERIFICATION_TOKEN: z.string().optional(),
  MICROSOFT_CLIENT_ID: z.string().optional(),
  MICROSOFT_CLIENT_SECRET: z.string().optional(),
  MICROSOFT_TENANT: z.string().default("common"),

  /** Payments through stripe.com: the secret key, the key that proves a message came from Stripe, and the price of Pro. */
  STRIPE_SECRET_KEY: text,
  STRIPE_WEBHOOK_SECRET: text,
  STRIPE_PRICE_ID: text,
  /** Let Stripe work out and add sales tax or VAT. Switch on Stripe Tax there first. */
  STRIPE_TAX: bool(false),

  GITHUB_TOKEN: z.string().optional(),
  X_BEARER_TOKEN: z.string().optional(),
  APOLLO_API_KEY: z.string().optional(),
  HUNTER_API_KEY: z.string().optional(),

  VAPID_PUBLIC_KEY: z.string().optional(),
  VAPID_PRIVATE_KEY: z.string().optional(),
  VAPID_SUBJECT: z.string().default("mailto:admin@example.com"),
  TWILIO_ACCOUNT_SID: z.string().optional(),
  TWILIO_AUTH_TOKEN: z.string().optional(),
  TWILIO_WHATSAPP_FROM: z.string().optional(), // e.g. whatsapp:+14155238886

  SMTP_VERIFY_FROM: z.string().default("verify@example.com"),
  SMTP_VERIFY_ENABLED: bool(true),
  DISCOVERY_COMPANIES: z.string().optional(), // comma list like greenhouse:stripe,lever:meesho
  DISCOVERY_SKIP: z.string().default("").transform((s) => list(s.toLowerCase())).pipe(z.array(z.enum(SOURCES))), // comma list of SOURCES to leave out
  OFFLINE: bool(false), // skip all outbound network calls (tests)
  RUN_SCHEDULER_INLINE: bool(false), // run ticks in the API process when no worker
});

export const config = Env.parse(process.env);
setSecret(config.ENCRYPTION_KEY);

export type Config = typeof config;

/** Miso on somebody's own computer: one person, no accounts, no plans, their own AI key. */
export const isLocal = () => config.MISO_EDITION === "local";

/** Whether people can pay here. Until the server has its keys for Stripe there's only the trial. */
export const takesPayments = () => !isLocal() && Boolean(config.STRIPE_SECRET_KEY && config.STRIPE_WEBHOOK_SECRET && config.STRIPE_PRICE_ID);

const PLACEHOLDER = /change[-_ ]?me|dev-secret|dev-encryption|your[-_ ]|example|^(.)\1+$/i;
const local = (url: string) => /^https?:\/\/(?:localhost|127\.0\.0\.1|\[::1\])(?::|\/|$)/.test(url);

/** What has to be fixed before real people's mailboxes can be trusted to this server. */
export function productionProblems(c: Pick<Config, "JWT_SECRET" | "ENCRYPTION_KEY" | "APP_URL" | "API_URL" | "GOOGLE_PUBSUB_TOPIC" | "GOOGLE_PUBSUB_VERIFICATION_TOKEN">): string[] {
  const out: string[] = [];
  for (const key of ["JWT_SECRET", "ENCRYPTION_KEY"] as const) {
    if (c[key].length < 32 || PLACEHOLDER.test(c[key])) out.push(`${key} must be your own random value, at least 32 characters long (openssl rand -base64 48)`);
  }
  if (c.JWT_SECRET === c.ENCRYPTION_KEY) out.push("JWT_SECRET and ENCRYPTION_KEY must be different");
  for (const key of ["APP_URL", "API_URL"] as const) if (!/^https:\/\//.test(c[key]) && !local(c[key])) out.push(`${key} must start with https://`);
  if (c.GOOGLE_PUBSUB_TOPIC && (c.GOOGLE_PUBSUB_VERIFICATION_TOKEN ?? "").length < 16) out.push("GOOGLE_PUBSUB_VERIFICATION_TOKEN must be a random value when GOOGLE_PUBSUB_TOPIC is set");
  return out;
}

/** Things that work badly rather than unsafely, so they only show up in the log. */
export function productionWarnings(c: Pick<Config, "RESEND_API_KEY" | "ADMIN_EMAILS" | "DATABASE_URL" | "ANTHROPIC_API_KEY" | "OPENAI_API_KEY" | "GEMINI_API_KEY" | "DISCOVERY_SKIP" | "MISO_EDITION" | "STRIPE_SECRET_KEY" | "STRIPE_WEBHOOK_SECRET" | "STRIPE_PRICE_ID">): string[] {
  if (c.MISO_EDITION === "local") return []; // all of these are about a server for other people
  const stripe = [c.STRIPE_SECRET_KEY, c.STRIPE_WEBHOOK_SECRET, c.STRIPE_PRICE_ID].filter(Boolean).length;
  return [
    ...(stripe === 1 || stripe === 2 ? ["STRIPE_SECRET_KEY, STRIPE_WEBHOOK_SECRET and STRIPE_PRICE_ID belong together: nobody can pay until all three are set"] : []),
    ...(/^[sr]k_test_/.test(c.STRIPE_SECRET_KEY ?? "") ? ["STRIPE_SECRET_KEY is a test key: Pro can be had with a made-up card"] : []),
    ...(c.RESEND_API_KEY ? [] : ["RESEND_API_KEY is not set: nobody can reset a password or confirm their email"]),
    ...(c.ADMIN_EMAILS.trim() ? [] : ["ADMIN_EMAILS is not set: nobody can stop sending, approve colleges or see alerts"]),
    ...(/:postgres@/.test(c.DATABASE_URL) ? ["the database still has its default password"] : []),
    ...(c.ANTHROPIC_API_KEY || c.OPENAI_API_KEY || c.GEMINI_API_KEY ? [] : ["no AI key is set (ANTHROPIC_API_KEY, OPENAI_API_KEY or GEMINI_API_KEY): emails come from templates and always wait for approval"]),
    ...(c.DISCOVERY_SKIP.includes("remotive") ? [] : ["Remotive's terms forbid showing their jobs only after a sign-up: ask them first, or set DISCOVERY_SKIP=remotive"]),
  ];
}

if (config.NODE_ENV === "production") {
  const problems = productionProblems(config);
  if (problems.length) throw new Error(`Miso won't start in production yet:\n- ${problems.join("\n- ")}`);
}

export const adminEmails = list(config.ADMIN_EMAILS.toLowerCase());
export const extensionIds = list(config.EXTENSION_IDS);
export const isExtensionId = (id: string) => /^[a-p]{32}$/.test(id) && (extensionIds.includes(id) || config.NODE_ENV !== "production" || isLocal());
