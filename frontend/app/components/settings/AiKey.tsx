"use client";

import { ExternalLink, KeyRound, Sparkles, Trash2 } from "lucide-react";
import { useState } from "react";
import { AI_COMPANIES, AI_PROVIDERS, type AiProvider } from "shared";
import { useAction } from "@/app/hooks/useAction";
import { useApi } from "@/app/hooks/useApi";
import { del, put } from "@/app/services/api";
import type { AiModelChoice, AiState } from "@/app/types/api";
import { Badge, Button, CheckField, ChoiceCard, ErrorNote, Input, Note, Select } from "../common";
import { buttonVariants } from "../ui/button";

const ABOUT: Record<AiProvider, { body: string; how: string }> = {
  claude: { body: "By Anthropic. Miso's own pick for writing emails.", how: "Make a key on Anthropic's website and put some credit on the account. A Claude Pro or Max subscription doesn't cover this." },
  openai: { body: "By OpenAI, the company behind ChatGPT and Codex.", how: "Make a key on OpenAI's website and put some credit on the account. A ChatGPT or Codex subscription doesn't cover this." },
  gemini: { body: "By Google. The cheapest way to start.", how: "Make a key in Google AI Studio, and turn on billing for its project." },
};

/** What one first email costs, in words. */
export function about(usd: number) {
  if (usd < 0.01) return "less than 1 cent";
  const cents = Math.round(usd * 100);
  return cents < 100 ? `about ${cents} ${cents === 1 ? "cent" : "cents"}` : `about $${usd.toFixed(2)}`;
}

/** Pick an AI, paste a key, and it's tested with a real question before it's kept. */
export function AiKey({ ai, onChange }: { ai: AiState; onChange: (now: AiState) => void }) {
  const { busy, error, setError, run } = useAction();
  const [chosen, setChosen] = useState<AiProvider>(ai.provider ?? "claude");
  const [key, setKey] = useState("");
  const [understood, setUnderstood] = useState(false);
  const [replacing, setReplacing] = useState(false);
  const { maker, keysUrl, keyLooks } = AI_COMPANIES[chosen];
  const saved = ai.keys[chosen];
  const inUse = ai.provider === chosen && ai.model !== null;

  const pick = (p: AiProvider) => {
    setChosen(p);
    setKey("");
    setUnderstood(false);
    setReplacing(false);
    setError(null);
  };
  const use = (body: { key?: string; model?: string; understood?: boolean }, name: string) =>
    run(
      name,
      async () => {
        const r = await put<{ model: string; ms: number; overview: AiState }>("/ai", { provider: chosen, ...body });
        onChange(r.overview);
        setKey("");
        setReplacing(false);
        return r;
      },
      (r) => (body.key ? `It works. ${maker} answered in ${(r.ms / 1000).toFixed(1)} seconds.` : "Saved"),
    );

  return (
    <div className="space-y-4">
      <div role="radiogroup" aria-label="Which AI" className="grid gap-2.5 sm:grid-cols-3">
        {AI_PROVIDERS.map((p) => (
          <ChoiceCard key={p} active={p === chosen} onClick={() => pick(p)} icon={<Sparkles />} title={AI_COMPANIES[p].label} body={ABOUT[p].body} badge={ai.provider === p && ai.model ? <Badge tone="ok">In use</Badge> : undefined} />
        ))}
      </div>

      {saved && !replacing ? (
        <div className="flex flex-wrap items-center gap-2 text-[13px] text-secondary-foreground">
          <KeyRound className="size-4 text-muted-foreground" />
          <span className="mr-auto">
            Your {maker} key <span className="font-mono text-foreground">{saved}</span>
          </span>
          {!inUse && (
            <Button size="sm" loading={busy === "use"} onClick={() => use({}, "use")}>
              Use {AI_COMPANIES[chosen].label}
            </Button>
          )}
          <Button size="sm" variant="secondary" onClick={() => setReplacing(true)}>
            Change key
          </Button>
          <Button size="sm" variant="ghost" loading={busy === "forget"} onClick={() => run("forget", async () => onChange(await del<AiState>(`/ai/keys/${chosen}`)), "Key removed from this computer")}>
            <Trash2 /> Remove
          </Button>
        </div>
      ) : (
        <form
          className="space-y-3"
          onSubmit={(e) => {
            e.preventDefault();
            void use({ key, understood }, "save");
          }}
        >
          {inUse && ai.fromFile && <Note>The key in use comes from the settings file Miso was started with. A key you save here is used instead.</Note>}
          {chosen === "gemini" && (
            <Note tone="warn" title="Free Gemini keys aren't private">
              Google&apos;s{" "}
              <a href="https://ai.google.dev/gemini-api/terms" target="_blank" rel="noreferrer" className="underline underline-offset-4">
                terms
              </a>{" "}
              say that people may read what a free key sends, and ask you not to send personal information. Miso sends your resume and your emails. Turn on billing for the key&apos;s project first, or pick another AI. In the EU, Switzerland and the UK, Google applies its stricter rules to free keys too.
            </Note>
          )}
          <p className="text-xs leading-relaxed text-muted-foreground">{ABOUT[chosen].how}</p>
          <Input label={`Your ${maker} key`} type="password" required autoComplete="off" spellCheck={false} placeholder={keyLooks} value={key} onChange={(e) => setKey(e.target.value)} />
          {chosen === "gemini" && <CheckField label="I've read the note and want to use this key" checked={understood} onChange={setUnderstood} />}
          {error && <ErrorNote>{error}</ErrorNote>}
          <div className="flex flex-wrap gap-2">
            <Button type="submit" loading={busy === "save"} disabled={!key.trim() || (chosen === "gemini" && !understood)}>
              Test and save
            </Button>
            <a href={keysUrl} target="_blank" rel="noreferrer" className={buttonVariants({ variant: "outline" })}>
              Get a key from {maker} <ExternalLink />
            </a>
            {replacing && (
              <Button variant="ghost" type="button" onClick={() => setReplacing(false)}>
                Keep the old one
              </Button>
            )}
          </div>
        </form>
      )}
      {saved && !replacing && error && <ErrorNote>{error}</ErrorNote>}
      {inUse && !replacing && <Models ai={ai} provider={chosen} busy={busy === "model"} onPick={(model) => use({ model }, "model")} />}
    </div>
  );
}

function Models({ ai, provider, busy, onPick }: { ai: AiState; provider: AiProvider; busy: boolean; onPick: (id: string) => void }) {
  const { data } = useApi<{ models: AiModelChoice[] }>(`/ai/models/${provider}`);
  const models = data?.models ?? [];
  const now = models.find((m) => m.id === ai.model);
  if (!data) return null;
  return (
    <Select label="Model" value={ai.model ?? ""} disabled={busy} onChange={(e) => onPick(e.target.value)} hint={now && !now.priceKnown ? "Its price isn't in Miso's list, so the amounts here are a careful guess." : "A better model writes better emails and costs more. You pay the company directly."}>
      {(now ? models : [{ id: ai.model ?? "", name: ai.model ?? "", about: "", emailUsd: 0, priceKnown: false }, ...models]).map((m) => (
        <option key={m.id} value={m.id}>
          {[m.name, m.about, m.emailUsd ? `${about(m.emailUsd)} an email` : ""].filter(Boolean).join(" · ")}
        </option>
      ))}
    </Select>
  );
}
