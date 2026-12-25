import { AI_COMPANIES, type AiProvider } from "shared";
import type { z } from "zod";

export type Effort = "low" | "medium" | "high";

/** Which AI does the work, and with whose key. */
export interface Connection {
  provider: AiProvider;
  key: string;
  model: string;
}

export interface Question {
  /** Short name of the work, for the log. */
  task: string;
  system: string;
  prompt: string;
  pdf?: Buffer;
  /** The answer has to fit this form. */
  schema: z.ZodType;
  effort: Effort;
  /** Its thinking counts too. */
  maxTokens: number;
}

export interface Reply {
  /** The JSON, or null when there's none we can use. */
  text: string | null;
  /** Why there's none: declined, cut off… */
  why?: string;
  /** Paid for either way. */
  tokens: { input: number; output: number };
}

export interface Provider {
  ask(to: Connection, q: Question): Promise<Reply>;
  /** Every model this key may use that can write emails. Free to ask, so it's how a key gets checked first. */
  models(key: string): Promise<{ id: string; name: string }[]>;
}

/** What went wrong, sorted by what somebody can do about it. */
export type Trouble = "key" | "credit" | "model" | "busy" | "network" | "other";

export class AiError extends Error {
  constructor(
    readonly provider: AiProvider,
    readonly trouble: Trouble,
    /** In the company's own words, for the log. */
    readonly said: string,
  ) {
    super(`${provider}: ${trouble}: ${said}`);
  }

  /** For the person whose key it is. */
  get advice(): string {
    const { maker } = AI_COMPANIES[this.provider];
    switch (this.trouble) {
      case "key":
        return `${maker} didn't accept this key. Copy all of it again, or make a new one.`;
      case "credit":
        return `Your ${maker} account has no credit left. Add some on their website, then try again.`;
      case "model":
        return "This key can't use that model. Pick another one.";
      case "busy":
        return this.provider === "gemini" ? "Google is busy, or this key reached its limit. Free keys only get a few requests a minute and a day." : `${maker} is busy, or this key reached its limit. Try again in a minute.`;
      case "network":
        return `Couldn't reach ${maker}. Check your internet connection.`;
      default:
        return `${maker} couldn't do it: ${this.said.slice(0, 200)}`;
    }
  }
}

/** Sorts a refusal by its number and words. No number means that nobody answered. */
export function troubleOf(status: number | undefined, said: string): Trouble {
  if (status === undefined) return "network";
  if (status === 402 || /credit balance|insufficient_quota|prepa(?:id|yment)|billing (?:hard )?limit|spending (?:cap|limit)/i.test(said)) return "credit";
  if (status === 401 || status === 403 || /api[ _]key/i.test(said)) return "key";
  if (status === 404) return "model";
  return status === 408 || status === 409 || status === 429 || status >= 500 ? "busy" : "other";
}
