import { AI_COMPANIES, AI_PROVIDERS, emailCost, keyBelongsTo, priceOf, type AiProvider } from "shared";
import { z } from "zod";
import { AiError, ask, modelsFor } from "../lib/ai";
import { aiSpentToday, recordAiUse } from "../lib/aiBudget";
import { encrypt } from "../lib/crypto";
import { badRequest } from "../lib/errors";
import { logger } from "../lib/logger";
import { aiConnection, aiFromEnv, aiSettings, changeAiSettings, DEFAULT_LIMIT_USD, savedKey, type AiSettings } from "./aiSettings";

export interface ModelChoice {
  id: string;
  name: string;
  about: string;
  /** What one first email costs with it, about. */
  emailUsd: number;
  /** False: the price is a careful guess. */
  priceKnown: boolean;
}

/** A company's models with what an email costs. `theirs` are the ones a key may use; without it, the ones we know. */
export function modelChoices(provider: AiProvider, theirs?: { id: string; name: string }[]): ModelChoice[] {
  const known = AI_COMPANIES[provider].models;
  const usable = theirs ? known.filter((m) => theirs.some((t) => t.id === m.id)) : known;
  const more = (theirs ?? []).filter((t) => !known.some((m) => m.id === t.id));
  const choice = (m: { id: string; name: string; about?: string }): ModelChoice => {
    const price = priceOf(provider, m.id);
    return { id: m.id, name: m.name, about: m.about ?? "", emailUsd: emailCost(price), priceKnown: price.known };
  };
  return [...usable, ...more.sort((a, b) => a.name.localeCompare(b.name))].map(choice);
}

export interface Checked {
  model: string;
  models: ModelChoice[];
  /** How long the answer took. */
  ms: number;
}

/**
 * Tries a key for real: the list of models, which is free, and then one small question with the model that
 * will write the emails, because an account without credit only says so then.
 */
export async function checkKey(provider: AiProvider, key: string, wanted?: string): Promise<Checked> {
  const { maker, recommended, models: known } = AI_COMPANIES[provider];
  const owner = keyBelongsTo(key);
  if (owner && owner !== provider) throw badRequest(`This looks like a key from ${AI_COMPANIES[owner].maker}, not ${maker}. Choose ${AI_COMPANIES[owner].label} above, or paste the other key.`);
  try {
    // A key may be allowed to ask questions but not to see the list
    const theirs = await modelsFor(provider, key).catch((e) => {
      if (e instanceof AiError && e.trouble === "key" && /scope|permission/i.test(e.said)) return undefined;
      throw e;
    });
    const may = (id?: string) => Boolean(id) && (!theirs || theirs.some((m) => m.id === id));
    const model = [wanted, recommended, ...known.map((m) => m.id), theirs?.[0]?.id].find(may);
    if (!model) throw new AiError(provider, "model", "this key has no model that writes text");
    const began = Date.now();
    const { text, why, tokens } = await ask({ provider, key, model }, { task: "check", system: "You answer with the form you are given.", prompt: "Say hello.", schema: z.object({ hello: z.string() }), effort: "low", maxTokens: 2000 });
    const ms = Date.now() - began;
    await recordAiUse(tokens, { provider, model });
    if (!text) throw new AiError(provider, "other", why ?? "the answer was empty");
    return { model, models: modelChoices(provider, theirs), ms };
  } catch (e) {
    if (!(e instanceof AiError)) throw e;
    logger.warn("ai key check failed", { provider, trouble: e.trouble, said: e.said.slice(0, 500) });
    throw badRequest(e.advice, { trouble: e.trouble });
  }
}

/** Enough of a key to recognise it. */
const hint = (key: string) => `…${key.slice(-4)}`;

/** Everything the settings page shows. No key ever leaves the server. */
export async function aiOverview() {
  const [s, now, spentToday] = await Promise.all([aiSettings(), aiConnection(), aiSpentToday()]);
  const env = aiFromEnv();
  return {
    provider: now?.provider ?? s.provider ?? null,
    model: now?.model ?? null,
    /** The key comes from the settings file, not from this page. */
    fromFile: Boolean(now && env && now.key === env.key),
    keys: Object.fromEntries(AI_PROVIDERS.flatMap((p) => {
      const key = savedKey(s, p);
      return key ? [[p, hint(key)]] : [];
    })) as Partial<Record<AiProvider, string>>,
    models: Object.fromEntries(AI_PROVIDERS.map((p) => [p, s.models?.[p] ?? AI_COMPANIES[p].recommended])) as Record<AiProvider, string>,
    dailyLimitUsd: s.dailyLimitUsd ?? DEFAULT_LIMIT_USD,
    spentTodayUsd: spentToday,
    trouble: s.trouble ?? null,
  };
}

/** Use this AI from now on. A new key is tried first, and a key that doesn't work isn't kept. */
export async function useAi({ provider, key, model }: { provider: AiProvider; key?: string; model?: string }): Promise<Checked> {
  const s = await aiSettings();
  const secret = key ?? savedKey(s, provider);
  if (!secret) throw badRequest(`Paste your ${AI_COMPANIES[provider].maker} key first.`);
  const checked = await checkKey(provider, secret, model ?? s.models?.[provider]);
  if (model && checked.model !== model) throw badRequest("This key can't use that model. Pick another one.");
  await changeAiSettings({ provider, models: { ...s.models, [provider]: checked.model }, ...(key ? { keys: { ...s.keys, [provider]: encrypt(key) } } : {}), trouble: null });
  return checked;
}

/** Forget a key. When it was the one in use, another saved key takes over. */
export async function forgetKey(provider: AiProvider) {
  const s = await aiSettings();
  const keys = Object.fromEntries(Object.entries(s.keys ?? {}).filter(([p]) => p !== provider)) as AiSettings["keys"];
  const next = s.provider === provider ? AI_PROVIDERS.find((p) => keys[p]) : undefined;
  await changeAiSettings({ keys, ...(next ? { provider: next } : {}), ...(s.trouble?.provider === provider ? { trouble: null } : {}) });
}
