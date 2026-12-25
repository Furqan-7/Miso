import { ApiError, GoogleGenAI, ThinkingLevel } from "@google/genai";
import { jsonRules } from "./schema";
import { AiError, troubleOf, type Effort, type Provider } from "./types";

const client = (key: string) => new GoogleGenAI({ apiKey: key, vertexai: false, httpOptions: { timeout: 120_000, retryOptions: { attempts: 3 } } });

const LEVEL: Record<Effort, ThinkingLevel> = { low: ThinkingLevel.LOW, medium: ThinkingLevel.MEDIUM, high: ThinkingLevel.HIGH };
/** The second generation counts its thinking in tokens instead of levels. */
const NO_LEVELS = /^gemini-[12]\b/;

/** Their errors carry the whole answer as text. Any other error means that nobody answered. */
function failed(e: unknown): never {
  if (!(e instanceof ApiError)) throw new AiError("gemini", "network", e instanceof Error ? e.message : String(e));
  let said = e.message;
  try {
    said = (JSON.parse(e.message) as { error: { message: string } }).error.message;
  } catch {
    /* already plain text */
  }
  throw new AiError("gemini", troubleOf(e.status, said), said);
}

export const gemini: Provider = {
  async ask({ key, model }, q) {
    const r = await client(key)
      .models.generateContent({
        model,
        contents: [{ role: "user", parts: [...(q.pdf ? [{ inlineData: { mimeType: "application/pdf", data: q.pdf.toString("base64") } }] : []), { text: q.prompt }] }],
        config: {
          systemInstruction: q.system,
          responseMimeType: "application/json",
          responseJsonSchema: jsonRules(q.schema),
          maxOutputTokens: q.maxTokens,
          ...(NO_LEVELS.test(model) ? {} : { thinkingConfig: { thinkingLevel: LEVEL[q.effort] } }),
        },
      })
      .catch(failed);
    const u = r.usageMetadata;
    const tokens = { input: u?.promptTokenCount ?? 0, output: (u?.candidatesTokenCount ?? 0) + (u?.thoughtsTokenCount ?? 0) };
    const [first] = r.candidates ?? [];
    if (first?.finishReason !== "STOP") return { text: null, why: r.promptFeedback?.blockReason ? `declined (${r.promptFeedback.blockReason})` : `stopped early: ${first?.finishReason ?? "no answer"}`, tokens };
    return { text: (first.content?.parts ?? []).map((p) => (p.thought ? "" : (p.text ?? ""))).join("") || null, tokens };
  },

  async models(key) {
    const out = [];
    try {
      for await (const m of await client(key).models.list({ config: { pageSize: 100 } })) {
        const id = m.name?.replace(/^models\//, "");
        if (id && m.supportedActions?.includes("generateContent")) out.push({ id, name: m.displayName ?? id });
      }
    } catch (e) {
      failed(e);
    }
    return out;
  },
};
