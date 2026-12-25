/**
 * The AI companies Miso can work with, their models and what those cost. The prices are the ones on each
 * company's own price page in December 2026. Nobody tells Miso when they change, so an amount worked out
 * from them is always "about".
 */
export const AI_PROVIDERS = ["claude", "openai", "gemini"] as const;
export type AiProvider = (typeof AI_PROVIDERS)[number];

/** Dollars per million tokens: what the model reads, and what it writes (its thinking included). */
export interface AiPrice {
  input: number;
  output: number;
}

export interface AiModel {
  id: string;
  name: string;
  /** For somebody who doesn't follow AI news. */
  about: string;
  /** Each holds from its date on. */
  prices: (AiPrice & { from?: string })[];
}

interface AiCompany {
  label: string;
  maker: string;
  /** Where people make a key, and where they see what things cost. */
  keysUrl: string;
  pricesUrl: string;
  /** How a key of theirs begins. */
  keyLooks: string;
  /** The model Miso picks until somebody chooses another. */
  recommended: string;
  models: AiModel[];
  /** For a model that isn't in the list. Rather too much than too little, because the daily limit counts with it. */
  others: [RegExp, AiPrice][];
}

export const AI_COMPANIES: Record<AiProvider, AiCompany> = {
  claude: {
    label: "Claude",
    maker: "Anthropic",
    keysUrl: "https://platform.claude.com/settings/keys",
    pricesUrl: "https://claude.com/pricing",
    keyLooks: "sk-ant-…",
    recommended: "claude-opus-5-5",
    models: [
      { id: "claude-opus-5-5", name: "Claude Opus 5.5", about: "Best writing", prices: [{ input: 4, output: 20 }] },
      { id: "claude-sonnet-5-6", name: "Claude Sonnet 5.6", about: "Good and cheaper", prices: [{ input: 2, output: 10 }] },
      { id: "claude-haiku-5-5", name: "Claude Haiku 5.5", about: "Cheapest", prices: [{ input: 0.1, output: 0.5 }] },
    ],
    others: [
      [/haiku/, { input: 1, output: 5 }],
      [/sonnet/, { input: 3, output: 15 }],
      [/opus/, { input: 5, output: 25 }],
      [/./, { input: 10, output: 50 }],
    ],
  },
  openai: {
    label: "OpenAI",
    maker: "OpenAI",
    keysUrl: "https://platform.openai.com/api-keys",
    pricesUrl: "https://openai.com/api/pricing",
    keyLooks: "sk-…",
    recommended: "gpt-6.2-sol",
    models: [
      { id: "gpt-6.3-astra", name: "GPT-6.3 Astra", about: "Strongest", prices: [{ input: 8, output: 40 }] },
      { id: "gpt-6.2-sol", name: "GPT-6.2 Sol", about: "Good writing at a fair price", prices: [{ input: 2, output: 10 }] },
      { id: "gpt-6.1-terra", name: "GPT-6.1 Terra", about: "Cheaper", prices: [{ input: 1, output: 5 }] },
      { id: "gpt-6-luna", name: "GPT-6 Luna", about: "Cheapest", prices: [{ input: 0.1, output: 0.5 }] },
    ],
    others: [[/./, { input: 8, output: 40 }]],
  },
  gemini: {
    label: "Gemini",
    maker: "Google",
    keysUrl: "https://aistudio.google.com/apikey",
    pricesUrl: "https://ai.google.dev/gemini-api/docs/pricing",
    keyLooks: "AIza… or AQ.…",
    recommended: "gemini-3.8-flash",
    models: [
      { id: "gemini-3.8-flash", name: "Gemini 3.8 Flash", about: "Good writing at a fair price", prices: [{ input: 0.75, output: 3.75 }, { from: "2027-01-01", input: 1.5, output: 7.5 }] },
      { id: "gemini-3.1-flash-lite", name: "Gemini 3.1 Flash-Lite", about: "Cheapest", prices: [{ input: 0.25, output: 1.5 }] },
    ],
    others: [[/./, { input: 4, output: 20 }]],
  },
};

/** What a model costs on a day, and whether that comes from the list or is a careful guess. */
export function priceOf(provider: AiProvider, model: string, on = new Date()): AiPrice & { known: boolean } {
  const { models, others } = AI_COMPANIES[provider];
  const day = on.toISOString().slice(0, 10);
  const listed = models.find((m) => m.id === model)?.prices.filter((p) => !p.from || p.from <= day).at(-1);
  const { input, output } = listed ?? others.find(([name]) => name.test(model))![1];
  return { input, output, known: Boolean(listed) };
}

/**
 * One first email takes two questions: write it, then check every sentence. On 60 real job posts that came to
 * about 4,000 tokens to read with a short profile, so a little more here, and an answer of the usual length.
 */
const EMAIL = { input: 5000, output: 1500 };
export const emailCost = (price: AiPrice): number => (EMAIL.input * price.input + EMAIL.output * price.output) / 1e6;

/** Models for pictures, speech, code, one trade and so on stand in the same lists as those that write. */
const NOT_FOR_EMAILS = /audio|realtime|transcribe|tts|speech|voice|image|vision|video|live|search|embed|moderation|instruct|codex|oss|robotics|computer|research|chat-latest|customtools|healthcare|law|cyber|rosalind|gpt-[\d.]+-pro/;
/** The same model again under the name of one day: "gpt-5-2025-08-07". */
const ONE_DAY = /-20\d\d-\d\d-\d\d$|-\d\d-20\d\d$/;
export function writesEmails(provider: AiProvider, model: string): boolean {
  if (AI_COMPANIES[provider].models.some((m) => m.id === model)) return true;
  if (NOT_FOR_EMAILS.test(model) || ONE_DAY.test(model)) return false;
  return provider === "openai" ? /^gpt-(?:[5-9]|\d\d)\b/.test(model) : model.startsWith(`${provider}-`);
}

/** Which company a key belongs to, or null when it looks like none of the three. */
export function keyBelongsTo(key: string): AiProvider | null {
  if (key.startsWith("sk-ant-")) return "claude";
  if (key.startsWith("sk-")) return "openai";
  return /^A[IQ]/.test(key) ? "gemini" : null;
}
