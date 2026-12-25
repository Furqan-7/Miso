import { createServer, type IncomingMessage } from "node:http";
import type { AddressInfo } from "node:net";
import type { AiProvider } from "shared";

/**
 * Pretend Claude, OpenAI and Gemini on this computer. They check a request the way the real ones do (the key,
 * the form's rules, the settings a model knows) and answer in their own format. The real packages talk to
 * them, so what they'd send over the internet is what gets tested.
 */
type Json = Record<string, unknown>;
export interface Asked {
  provider: AiProvider;
  path: string;
  key: string;
  body: Json;
  /** The same things out of the three formats. */
  system: string;
  prompt: string;
  pdf: string | null;
  rules: Json;
  model: string;
}
type Trouble =
  | { status: number; message: string; code?: string; type?: string; times?: number }
  /** It answers, but not with something to use. */
  | { stop: "refused" | "cut off" }
  /** The line drops. */
  | { dropped: true };

const MODELS: Record<AiProvider, [string, string][]> = {
  claude: [["claude-opus-5-5", "Claude Opus 5.5"], ["claude-sonnet-5-6", "Claude Sonnet 5.6"], ["claude-haiku-5-5", "Claude Haiku 5.5"], ["claude-opus-4-8", "Claude Opus 4.8"]],
  openai: [["gpt-6.2-sol", ""], ["gpt-6-luna", ""], ["gpt-5.4-mini", ""], ["gpt-5.4-mini-2026-03-17", ""], ["gpt-5.1-codex", ""], ["text-embedding-3-small", ""], ["whisper-1", ""], ["gpt-4o", ""]],
  gemini: [["gemini-3.8-flash", "Gemini 3.8 Flash"], ["gemini-3.1-flash-lite", "Gemini 3.1 Flash-Lite"], ["gemini-4-hydrogen", "Gemini 4 Hydrogen"], ["gemini-3.1-flash-image", "Nano Banana"], ["gemini-embedding-2", "Embedding"]],
};
export const KEYS: Record<AiProvider, string> = { claude: "sk-ant-pretend-key-0001", openai: "sk-pretend-key-00000002", gemini: "AIzaPretendKey00000003" };

/** The keywords each company says it reads. Anything else is an error there. */
const READS: Record<AiProvider, Set<string>> = {
  claude: new Set(["type", "enum", "const", "anyOf", "allOf", "$ref", "$defs", "properties", "required", "additionalProperties", "items", "minItems", "format", "description", "title"]),
  openai: new Set(["type", "enum", "const", "anyOf", "$ref", "$defs", "properties", "required", "additionalProperties", "items", "description", "minimum", "maximum", "minItems", "maxItems", "pattern", "format"]),
  gemini: new Set(["type", "format", "title", "description", "enum", "items", "prefixItems", "minItems", "maxItems", "minimum", "maximum", "anyOf", "oneOf", "properties", "additionalProperties", "required", "$ref", "$defs"]),
};
const parts = (rules: Json) => [...Object.values((rules.properties ?? {}) as Json), ...Object.values((rules.$defs ?? {}) as Json), ...((rules.anyOf ?? []) as Json[]), ...(rules.items ? [rules.items] : [])] as Json[];
const total = (rules: Json, count: (r: Json) => number): number => count(rules) + parts(rules).reduce((sum, p) => sum + total(p, count), 0);

/** What a company would complain about in a form, or null. */
export function complaint(provider: AiProvider, rules: Json, top = true): string | null {
  for (const k of Object.keys(rules)) if (!READS[provider].has(k)) return `unknown keyword ${k}`;
  if (top && provider === "claude") {
    // https://platform.claude.com/docs/en/build-with-claude/structured-outputs/earlier-models
    const optional = total(rules, (r) => Object.keys((r.properties ?? {}) as Json).filter((k) => !((r.required ?? []) as string[]).includes(k)).length);
    const orNothing = total(rules, (r) => (r.anyOf || Array.isArray(r.type) ? 1 : 0));
    if (optional > 24 || orNothing > 16) return `too complex: ${optional} fields that may be left out, ${orNothing} with a choice of types`;
  }
  if (top && rules.type !== "object") return "the form has to be an object";
  if (rules.type === "object") {
    const names = Object.keys((rules.properties ?? {}) as Json);
    if (rules.additionalProperties !== false && provider !== "gemini") return "additionalProperties has to be false";
    if (provider === "openai" && names.some((n) => !((rules.required ?? []) as string[]).includes(n))) return `'required' has to list every property: ${names.join(", ")}`;
  }
  return parts(rules).map((x) => complaint(provider, x, false)).find(Boolean) ?? null;
}

/** An answer that fits the form: the first choice of every list, a few words for every text, and null wherever null is allowed. */
export function sample(rules: Json, words = "Thanks for the honest answer about the storefront", defs = rules.$defs as Json): unknown {
  if (rules.$ref) return sample(defs[String(rules.$ref).split("/").at(-1)!] as Json, words, defs);
  if (rules.anyOf) return (rules.anyOf as Json[]).some((o) => o.type === "null") ? null : sample((rules.anyOf as Json[])[0], words, defs);
  if (Array.isArray(rules.type)) return null;
  if (rules.enum) return (rules.enum as unknown[])[0];
  if (rules.type === "object") return Object.fromEntries(Object.entries(rules.properties as Record<string, Json>).map(([k, v]) => [k, sample(v, words, defs)]));
  if (rules.type === "array") return [sample(rules.items as Json, words, defs)];
  return rules.type === "string" ? words : rules.type === "boolean" ? true : 1;
}

export const ai = {
  asked: [] as Asked[],
  /** Decides the answer. Null = something that fits the form. */
  answer: null as null | ((q: Asked) => unknown),
  trouble: {} as Partial<Record<AiProvider, Trouble>>,
  /** Tokens every answer says it used. */
  used: { input: 1000, output: 200 },
  reset() {
    ai.asked = [];
    ai.answer = null;
    ai.trouble = {};
  },
};

const read = async (req: IncomingMessage) => {
  const got: Buffer[] = [];
  for await (const p of req) got.push(p as Buffer);
  return got.length ? (JSON.parse(Buffer.concat(got).toString("utf8")) as Json) : {};
};

const FORMATS: Record<AiProvider, { key: (h: IncomingMessage["headers"]) => string; read: (b: Json, path: string) => Pick<Asked, "system" | "prompt" | "pdf" | "rules" | "model">; list: () => Json; answer: (text: string, stop?: string) => Json; error: (t: { status: number; message: string; code?: string; type?: string }) => Json }> = {
  claude: {
    key: (h) => String(h["x-api-key"] ?? h.authorization ?? "").replace("Bearer ", ""),
    read: (b) => {
      const content = (b.messages as { content: Json[] }[])[0].content;
      const doc = content.find((c) => c.type === "document") as { source: { data: string; media_type: string } } | undefined;
      return { system: String(b.system), prompt: String(content.find((c) => c.type === "text")!.text), pdf: doc?.source.media_type === "application/pdf" ? doc.source.data : null, rules: (b.output_config as { format: { schema: Json } }).format.schema, model: String(b.model) };
    },
    list: () => ({ data: MODELS.claude.map(([id, display_name]) => ({ id, display_name, type: "model", created_at: "2026-01-01T00:00:00Z", lifecycle: "active", capabilities: { structured_outputs: { supported: true } } })), has_more: false, first_id: null, last_id: null }),
    answer: (text, stop) => ({ id: "msg_1", type: "message", role: "assistant", model: "x", content: stop === "refused" ? [] : [{ type: "text", text }], stop_reason: stop === "refused" ? "refusal" : stop === "cut off" ? "max_tokens" : "end_turn", stop_details: null, usage: { input_tokens: ai.used.input, output_tokens: ai.used.output } }),
    error: (t) => ({ type: "error", error: { type: t.type ?? "invalid_request_error", message: t.message } }),
  },
  openai: {
    key: (h) => String(h.authorization ?? "").replace("Bearer ", ""),
    read: (b) => {
      const content = (b.input as { content: Json[] }[])[0].content;
      const file = content.find((c) => c.type === "input_file") as { file_data: string; filename: string } | undefined;
      return { system: String(b.instructions), prompt: String(content.find((c) => c.type === "input_text")!.text), pdf: file ? file.file_data.replace(/^data:application\/pdf;base64,/, "") : null, rules: (b.text as { format: { schema: Json } }).format.schema, model: String(b.model) };
    },
    list: () => ({ object: "list", data: MODELS.openai.map(([id]) => ({ id, object: "model", created: 1, owned_by: "openai" })) }),
    answer: (text, stop) => ({
      id: "resp_1", object: "response", created_at: 1, model: "x", status: stop === "cut off" ? "incomplete" : "completed", incomplete_details: stop === "cut off" ? { reason: "max_output_tokens" } : null, error: null,
      output: [{ type: "reasoning", id: "rs_1", summary: [] }, { type: "message", id: "msg_1", role: "assistant", status: "completed", content: stop === "refused" ? [{ type: "refusal", refusal: "I can't help with that." }] : [{ type: "output_text", text, annotations: [] }] }],
      usage: { input_tokens: ai.used.input, output_tokens: ai.used.output, total_tokens: ai.used.input + ai.used.output, output_tokens_details: { reasoning_tokens: 50 }, input_tokens_details: { cached_tokens: 0 } },
    }),
    error: (t) => ({ error: { message: t.message, type: t.type ?? "invalid_request_error", code: t.code ?? null, param: null } }),
  },
  gemini: {
    key: (h) => String(h["x-goog-api-key"] ?? ""),
    read: (b, path) => {
      const sent = (b.contents as { parts: { text?: string; inlineData?: { data: string; mimeType: string } }[] }[])[0].parts;
      const pdf = sent.find((p) => p.inlineData)?.inlineData;
      return { system: (b.systemInstruction as { parts: { text: string }[] }).parts[0].text, prompt: sent.find((p) => p.text)!.text!, pdf: pdf?.mimeType === "application/pdf" ? pdf.data : null, rules: (b.generationConfig as { responseJsonSchema: Json }).responseJsonSchema, model: path.match(/models\/([^:]+):/)![1] };
    },
    list: () => ({ models: MODELS.gemini.map(([id, displayName]) => ({ name: `models/${id}`, displayName, supportedGenerationMethods: id.includes("embedding") ? ["embedContent"] : ["generateContent", "countTokens"] })) }),
    answer: (text, stop) => ({ candidates: [{ index: 0, finishReason: stop === "refused" ? "SAFETY" : stop === "cut off" ? "MAX_TOKENS" : "STOP", ...(stop === "refused" ? {} : { content: { role: "model", parts: [{ text: "Let me think…", thought: true }, { text }] } }) }], usageMetadata: { promptTokenCount: ai.used.input, candidatesTokenCount: ai.used.output - 50, thoughtsTokenCount: 50, totalTokenCount: ai.used.input + ai.used.output } }),
    error: (t) => ({ error: { code: t.status, message: t.message, status: t.type ?? "INVALID_ARGUMENT" } }),
  },
};

/** The same mistakes the real ones refuse, in their words. */
function refusal(q: Asked): { status: number; message: string; code?: string; type?: string } | null {
  const said = complaint(q.provider, q.rules);
  if (said) return { status: 400, message: `Invalid schema: ${said}` };
  if (!MODELS[q.provider].some(([id]) => id === q.model)) return { status: 404, message: `model: ${q.model} not found`, type: q.provider === "claude" ? "not_found_error" : undefined };
  const b = q.body as { fallbacks?: unknown; text?: { format: { name: string; strict: boolean } }; store?: boolean; generationConfig?: { responseMimeType?: string }; temperature?: unknown };
  if (q.provider === "claude" && b.fallbacks && /haiku|opus-4/.test(q.model)) return { status: 400, message: "fallbacks: this model doesn't support it" };
  if (q.provider === "openai" && (!/^[\w-]{1,64}$/.test(b.text!.format.name) || !b.text!.format.strict)) return { status: 400, message: "bad format name" };
  if (q.provider === "gemini" && b.generationConfig?.responseMimeType !== "application/json") return { status: 400, message: "responseJsonSchema needs responseMimeType application/json" };
  return null;
}

/** Starts the three and points the packages at them. */
export async function startAiServers(): Promise<() => Promise<unknown>> {
  const server = createServer(async (req, res) => {
    const path = req.url ?? "";
    const provider = path.split("/")[1] as AiProvider;
    const f = FORMATS[provider];
    const send = (status: number, body: Json) => res.writeHead(status, { "content-type": "application/json" }).end(JSON.stringify(body));
    const body = await read(req);
    const trouble = ai.trouble[provider];
    if (f.key(req.headers) !== KEYS[provider]) return send(provider === "gemini" ? 400 : 401, f.error({ status: provider === "gemini" ? 400 : 401, message: provider === "gemini" ? "API key not valid. Please pass a valid API key." : "invalid x-api-key", type: "authentication_error", code: "invalid_api_key" }));
    if (req.method === "GET") return send(200, f.list());
    const q: Asked = { provider, path, key: f.key(req.headers), body, ...f.read(body, path) };
    ai.asked.push(q);
    if (trouble && "dropped" in trouble) return void req.socket.destroy();
    if (trouble && "status" in trouble) {
      if (trouble.times === undefined || trouble.times-- > 0) return send(trouble.status, f.error(trouble));
    }
    const no = refusal(q);
    if (no) return send(no.status, f.error(no));
    const answer = ai.answer?.(q) ?? sample(q.rules);
    send(200, f.answer(typeof answer === "string" ? answer : JSON.stringify(answer), trouble && "stop" in trouble ? trouble.stop : undefined));
  });
  await new Promise<void>((ok) => server.listen(0, "127.0.0.1", ok));
  const at = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  Object.assign(process.env, { ANTHROPIC_BASE_URL: `${at}/claude`, OPENAI_BASE_URL: `${at}/openai/v1`, GOOGLE_GEMINI_BASE_URL: `${at}/gemini` });
  return () => {
    server.closeAllConnections();
    return new Promise((ok) => server.close(ok));
  };
}
