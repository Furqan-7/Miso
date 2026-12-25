import "dotenv/config";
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

  ANTHROPIC_API_KEY: z.string().optional(),
  ANTHROPIC_MODEL: z.string().default("claude-opus-5-5"),
  AI_DISABLED: bool(false),
  /** Most the whole platform spends on AI in a day (UTC), in dollars. 0 = no limit. */
  AI_DAILY_BUDGET_USD: amount(25),
  /** What the model above costs per million tokens, in dollars. Change them together. */
  AI_PRICE_INPUT: amount(4),
  AI_PRICE_OUTPUT: amount(20),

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

export type Config = typeof config;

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
export function productionWarnings(c: Pick<Config, "RESEND_API_KEY" | "ADMIN_EMAILS" | "DATABASE_URL" | "ANTHROPIC_API_KEY" | "DISCOVERY_SKIP">): string[] {
  return [
    ...(c.RESEND_API_KEY ? [] : ["RESEND_API_KEY is not set: nobody can reset a password or confirm their email"]),
    ...(c.ADMIN_EMAILS.trim() ? [] : ["ADMIN_EMAILS is not set: nobody can stop sending, approve colleges or see alerts"]),
    ...(/:postgres@/.test(c.DATABASE_URL) ? ["the database still has its default password"] : []),
    ...(c.ANTHROPIC_API_KEY ? [] : ["ANTHROPIC_API_KEY is not set: emails come from templates and always wait for approval"]),
    ...(c.DISCOVERY_SKIP.includes("remotive") ? [] : ["Remotive's terms forbid showing their jobs only after a sign-up: ask them first, or set DISCOVERY_SKIP=remotive"]),
  ];
}

if (config.NODE_ENV === "production") {
  const problems = productionProblems(config);
  if (problems.length) throw new Error(`Miso won't start in production yet:\n- ${problems.join("\n- ")}`);
}

export const adminEmails = list(config.ADMIN_EMAILS.toLowerCase());
export const extensionIds = list(config.EXTENSION_IDS);
export const isExtensionId = (id: string) => /^[a-p]{32}$/.test(id) && (extensionIds.includes(id) || config.NODE_ENV !== "production");

export const aiEnabled = () => Boolean(config.ANTHROPIC_API_KEY) && !config.AI_DISABLED && !config.OFFLINE;
