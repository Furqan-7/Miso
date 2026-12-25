import { writesEmails, type AiProvider } from "shared";
import { claude } from "./claude";
import { gemini } from "./gemini";
import { openai } from "./openai";
import type { Connection, Provider, Question } from "./types";

export { AiError, type Connection, type Effort, type Trouble } from "./types";
export { withoutBlanks } from "./schema";

const COMPANIES: Record<AiProvider, Provider> = { claude, openai, gemini };

export const ask = (to: Connection, q: Question) => COMPANIES[to.provider].ask(to, q);
export const modelsFor = async (provider: AiProvider, key: string) => (await COMPANIES[provider].models(key)).filter((m) => writesEmails(provider, m.id));
