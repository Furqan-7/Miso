import Anthropic from "@anthropic-ai/sdk";
import { betaZodOutputFormat } from "@anthropic-ai/sdk/helpers/beta/zod";
import { AiError, troubleOf, type Provider } from "./types";

const client = (key: string) => new Anthropic({ apiKey: key, maxRetries: 2, timeout: 120_000 });

/** When one of these declines, Anthropic lets another model of theirs try. The rest don't know the setting. */
const HAS_SUBSTITUTE = /^claude-(?:fable-5-[12]|opus-5(?:-\d)?|sonnet-5-[5-9])$/;
/** Older models think as much as they like. */
const NO_EFFORT = /^claude-(?:haiku-4|sonnet-4-5)/;

function failed(e: unknown): never {
  if (e instanceof Anthropic.APIError) throw new AiError("claude", troubleOf(e.status as number | undefined, e.message), e.message);
  throw e;
}

/** Everything the call used, also what a first model wrote before a second one took over. */
export function tokensOf(usage: Anthropic.Beta.BetaUsage): { input: number; output: number } {
  let [input, output] = [0, 0];
  for (const p of usage.iterations?.length ? usage.iterations : [usage]) {
    input += p.input_tokens + (p.cache_creation_input_tokens ?? 0) + (p.cache_read_input_tokens ?? 0);
    output += p.output_tokens;
  }
  return { input, output };
}

export const claude: Provider = {
  async ask({ key, model }, q) {
    const r = await client(key)
      .beta.messages.create({
        model,
        max_tokens: q.maxTokens,
        system: q.system,
        messages: [
          {
            role: "user",
            content: [...(q.pdf ? [{ type: "document" as const, source: { type: "base64" as const, media_type: "application/pdf" as const, data: q.pdf.toString("base64") } }] : []), { type: "text" as const, text: q.prompt }],
          },
        ],
        output_config: { ...(NO_EFFORT.test(model) ? {} : { effort: q.effort }), format: betaZodOutputFormat(q.schema) },
        ...(HAS_SUBSTITUTE.test(model) ? { betas: ["server-side-fallback-2026-07-01"], fallbacks: "default" as const } : {}),
      })
      .catch(failed);
    const tokens = tokensOf(r.usage);
    if (r.stop_reason !== "end_turn") return { text: null, why: r.stop_reason === "refusal" ? `declined (${r.stop_details?.category ?? "no reason given"})` : `stopped early: ${r.stop_reason}`, tokens };
    return { text: r.content.map((b) => (b.type === "text" ? b.text : "")).join("") || null, tokens };
  },

  async models(key) {
    const out = [];
    try {
      for await (const m of client(key).models.list({ limit: 100 })) if (m.lifecycle !== "retired" && m.capabilities?.structured_outputs.supported !== false) out.push({ id: m.id, name: m.display_name });
    } catch (e) {
      failed(e);
    }
    return out;
  },
};
