import OpenAI from "openai";
import { jsonRules } from "./schema";
import { AiError, troubleOf, type Provider } from "./types";

const client = (key: string) => new OpenAI({ apiKey: key, maxRetries: 2, timeout: 120_000 });

function failed(e: unknown): never {
  if (e instanceof OpenAI.APIError) throw new AiError("openai", troubleOf(e.status as number | undefined, `${e.code ?? ""} ${e.message}`), e.message);
  throw e;
}

export const openai: Provider = {
  async ask({ key, model }, q) {
    const r = await client(key)
      .responses.create({
        model,
        instructions: q.system,
        input: [
          {
            role: "user",
            content: [...(q.pdf ? [{ type: "input_file" as const, filename: "file.pdf", file_data: `data:application/pdf;base64,${q.pdf.toString("base64")}` }] : []), { type: "input_text" as const, text: q.prompt }],
          },
        ],
        // In their strict mode every field has to be there: the ones that may be left out come back as null
        text: { format: { type: "json_schema", name: q.task, schema: jsonRules(q.schema, true), strict: true } },
        reasoning: { effort: q.effort },
        max_output_tokens: q.maxTokens,
        store: false, // or they'd keep resumes and emails for a month to look at in their dashboard
      })
      .catch(failed);
    const tokens = { input: r.usage?.input_tokens ?? 0, output: r.usage?.output_tokens ?? 0 };
    if (r.status !== "completed") return { text: null, why: `stopped early: ${r.incomplete_details?.reason ?? r.error?.message ?? r.status}`, tokens };
    const parts = r.output.flatMap((o) => (o.type === "message" ? o.content : []));
    if (parts.some((p) => p.type === "refusal")) return { text: null, why: "declined", tokens };
    return { text: parts.map((p) => (p.type === "output_text" ? p.text : "")).join("") || null, tokens };
  },

  async models(key) {
    const out = [];
    try {
      for await (const m of client(key).models.list()) out.push({ id: m.id, name: m.id });
    } catch (e) {
      failed(e);
    }
    return out;
  },
};
