import { AI_COMPANIES, AI_PROVIDERS, priceOf, type AiPrice, type AiProvider } from "shared";
import { config, isLocal } from "../config";
import { db, schema } from "db";
import { AiError, type Connection, type Trouble } from "../lib/ai";
import { decrypt } from "../lib/crypto";
import { logger } from "../lib/logger";
import { alertAdmins } from "./alerts";
import { notifyOnce } from "./notify";
import { merge, read } from "./platform";

/** What the settings page of a laptop keeps. Online, only `trouble` is used: the server's settings file says the rest. */
export interface AiSettings {
  provider: AiProvider;
  models: Partial<Record<AiProvider, string>>;
  /** Encrypted. */
  keys: Partial<Record<AiProvider, string>>;
  dailyLimitUsd: number;
  /** Set while the AI can't be used until somebody does something about it. */
  trouble: { provider: AiProvider; kind: Trouble; advice: string; at: string } | null;
}
export const aiSettings = () => read<AiSettings>("ai");
export const changeAiSettings = (patch: Partial<AiSettings>) => merge("ai", patch as Record<string, unknown>);

/** Until the person says otherwise. Enough for a working day of emails with every recommended model. */
export const DEFAULT_LIMIT_USD = 2;

/** The AI from the settings file: always online, and for a laptop that was started with one. */
export function aiFromEnv(): Connection | null {
  const keys: Record<AiProvider, string | undefined> = { claude: config.ANTHROPIC_API_KEY, openai: config.OPENAI_API_KEY, gemini: config.GEMINI_API_KEY };
  const provider = config.AI_PROVIDER ?? AI_PROVIDERS.find((p) => keys[p]);
  const key = provider && keys[provider];
  if (!key) return null;
  return { provider, key, model: config.AI_MODEL ?? (provider === "claude" ? config.ANTHROPIC_MODEL : undefined) ?? AI_COMPANIES[provider].recommended };
}

/** The key the person saved for a company, or undefined. */
export function savedKey(s: Partial<AiSettings>, provider: AiProvider): string | undefined {
  const kept = s.keys?.[provider];
  try {
    return kept && decrypt(kept);
  } catch {
    logger.error("the saved AI key can't be read with this ENCRYPTION_KEY", { provider });
    return undefined;
  }
}

/** Who does the AI work right now. Null when nobody does: every feature then uses its own rules. */
export async function aiConnection(): Promise<Connection | null> {
  if (config.AI_DISABLED || config.OFFLINE) return null;
  if (!isLocal()) return aiFromEnv();
  const s = await aiSettings();
  const key = s.provider && savedKey(s, s.provider);
  return s.provider && key ? { provider: s.provider, key, model: s.models?.[s.provider] ?? AI_COMPANIES[s.provider].recommended } : aiFromEnv();
}

/** The most that may go to AI in a day, in dollars. 0 = no limit. */
export const dailyAiLimit = async () => (isLocal() ? ((await aiSettings()).dailyLimitUsd ?? DEFAULT_LIMIT_USD) : config.AI_DAILY_BUDGET_USD);

/** What the AI costs now. Whoever runs a server can set it, because prices change. */
export function aiPrice({ provider, model }: Pick<Connection, "provider" | "model">): AiPrice {
  const listed = priceOf(provider, model);
  return { input: config.AI_PRICE_INPUT ?? listed.input, output: config.AI_PRICE_OUTPUT ?? listed.output };
}

/** The one person on a laptop, for whatever Miso has to tell them. */
async function theirId() {
  const [u] = await db.select({ id: schema.users.id }).from(schema.users).orderBy(schema.users.createdAt).limit(1);
  return u?.id;
}
/** Tell whoever pays for the AI. */
export async function tellOwner(n: { type: string; title: string; body: string }) {
  if (!isLocal()) return alertAdmins(n.type, n.title, n.body);
  const id = await theirId();
  if (id) await notifyOnce(id, { ...n, link: "/settings?tab=ai" }, 24);
}

/** A wrong key, an empty account and a missing model don't get better by waiting. */
const LASTING: Trouble[] = ["key", "credit", "model"];

/** Remember what's wrong and say so once, not after every email that had to come from a template. */
export async function noteTrouble(e: AiError) {
  if (!LASTING.includes(e.trouble)) return;
  const { trouble: before } = await aiSettings();
  await changeAiSettings({ trouble: { provider: e.provider, kind: e.trouble, advice: e.advice, at: before?.kind === e.trouble ? before.at : new Date().toISOString() } });
  if (before?.provider === e.provider && before.kind === e.trouble) return;
  await tellOwner({ type: "ai_trouble", title: "The AI stopped working", body: `${e.advice} Until then, new emails come from templates and wait for your approval.` });
}

/** It answered, so whatever was wrong is over. */
export async function noteWorking() {
  if ((await aiSettings()).trouble) await changeAiSettings({ trouble: null });
}
