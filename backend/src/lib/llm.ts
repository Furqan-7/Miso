import type { z } from "zod";
import { aiConnection, noteTrouble, noteWorking } from "../services/aiSettings";
import { AiError, ask, type Effort, withoutBlanks } from "./ai";
import { recordAiUse, withinAiBudget } from "./aiBudget";
import { logger } from "./logger";

export interface StructuredRequest<S extends z.ZodType> {
  /** Name used in logs. */
  task: string;
  schema: S;
  system: string;
  prompt: string;
  /** A document that goes along with the prompt. */
  pdf?: Buffer;
  effort?: Effort;
  maxTokens?: number;
  /** Deterministic fallback used when AI is disabled, refused, or errors. */
  fallback: () => z.infer<S> | Promise<z.infer<S>>;
}

export interface StructuredResult<T> {
  data: T;
  source: "ai" | "fallback";
}

/**
 * Ask the AI (Claude, OpenAI or Gemini, whichever this Miso uses) for JSON matching `schema`. Always returns
 * something: if there's no key, the request fails, the model declines, or the day's budget is used up, the
 * caller's deterministic fallback is used, so every feature keeps working offline (and in tests).
 */
export async function aiStructured<S extends z.ZodType>(req: StructuredRequest<S>): Promise<StructuredResult<z.infer<S>>> {
  return (await answer(req)) ?? { data: await req.fallback(), source: "fallback" };
}

async function answer<S extends z.ZodType>(req: StructuredRequest<S>): Promise<StructuredResult<z.infer<S>> | null> {
  try {
    const to = await aiConnection();
    if (!to) return null;
    if (!(await withinAiBudget())) {
      logger.warn(`ai:${req.task} skipped, the budget is used up`);
      return null;
    }
    const { text, why, tokens } = await ask(to, { ...req, effort: req.effort ?? "low", maxTokens: req.maxTokens ?? 16_000 });
    await recordAiUse(tokens, to).catch((e) => logger.error("could not record AI use", { error: String(e) }));
    await noteWorking();
    if (text === null) {
      logger.warn(`ai:${req.task} gave no usable answer`, { why });
      return null;
    }
    return { data: req.schema.parse(withoutBlanks(req.schema, JSON.parse(text))), source: "ai" };
  } catch (err) {
    if (err instanceof AiError) {
      logger.warn(`ai:${req.task} failed`, { provider: err.provider, trouble: err.trouble, said: err.said.slice(0, 500) });
      await noteTrouble(err).catch((e) => logger.error("could not note the AI trouble", { error: String(e) }));
    } else logger.warn(`ai:${req.task} failed`, { error: String(err).slice(0, 500) });
    return null;
  }
}
