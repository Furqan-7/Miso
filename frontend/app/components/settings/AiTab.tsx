"use client";

import { useState } from "react";
import { emailCost, priceOf } from "shared";
import { useAction } from "@/app/hooks/useAction";
import { useApi } from "@/app/hooks/useApi";
import { put } from "@/app/services/api";
import type { AiState } from "@/app/types/api";
import { Button, Card, ErrorNote, Input, Loading, Note, plural } from "../common";
import { Progress } from "../ui/progress";
import { AiKey } from "./AiKey";
import { Row } from "./Row";

const usd = (n: number) => `$${n.toFixed(2)}`;

function DailyLimit({ ai, onChange }: { ai: AiState; onChange: (now: AiState) => void }) {
  const { busy, error, run } = useAction();
  const [limit, setLimit] = useState(String(ai.dailyLimitUsd));
  const wanted = Number(limit);
  const left = Math.max(0, ai.dailyLimitUsd - ai.spentTodayUsd);
  const each = ai.provider && ai.model ? emailCost(priceOf(ai.provider, ai.model)) : 0;
  return (
    <form
      className="space-y-3"
      onSubmit={(e) => {
        e.preventDefault();
        void run("limit", async () => onChange(await put<AiState>("/ai/limit", { dailyLimitUsd: wanted })), "Daily limit saved");
      }}
    >
      <div className="flex items-end gap-2">
        <Input label="Dollars a day" type="number" required min={0.1} max={1000} step={0.1} className="w-32" value={limit} onChange={(e) => setLimit(e.target.value)} />
        {wanted !== ai.dailyLimitUsd && (
          <Button type="submit" variant="secondary" loading={busy === "limit"}>
            Save
          </Button>
        )}
      </div>
      {error && <ErrorNote>{error}</ErrorNote>}
      <Progress value={Math.min(100, (ai.spentTodayUsd / ai.dailyLimitUsd) * 100)} aria-label={`${usd(ai.spentTodayUsd)} of ${usd(ai.dailyLimitUsd)} spent today`} />
      <p className="text-xs text-muted-foreground">
        About {usd(ai.spentTodayUsd)} of {usd(ai.dailyLimitUsd)} spent today.
        {each > 0 && ` The rest is enough for about ${plural(Math.floor(left / each), "email")}.`}
      </p>
    </form>
  );
}

/** Only on a laptop: online, the AI comes with Miso. */
export function AiTab() {
  const { data: ai, error, setData } = useApi<AiState>("/ai", { live: true });
  if (!ai) return <Card>{error ? <div className="p-5"><ErrorNote>{error}</ErrorNote></div> : <Loading />}</Card>;
  return (
    <div className="space-y-3">
      {ai.trouble && (
        <Note tone="bad" title="The AI isn't working">
          {ai.trouble.advice} Until then, emails come from templates and wait for your approval.
        </Note>
      )}
      {!ai.model && !ai.trouble && (
        <Note tone="warn" title="No AI yet">
          Miso works without one, but then it reads your resume by simple rules and writes emails from templates.
        </Note>
      )}
      <Card className="divide-y">
        <Row title="Your AI" description="It reads your resume, looks at jobs and writes your emails. You use your own key and pay the company directly. The key stays on this computer, encrypted, and only goes to the company it belongs to.">
          <AiKey ai={ai} onChange={setData} />
        </Row>
        <Row title="Daily limit" description="When it's used up, Miso stops asking the AI until tomorrow. New emails then come from templates and wait for you.">
          <DailyLimit key={ai.dailyLimitUsd} ai={ai} onChange={setData} />
        </Row>
      </Card>
    </div>
  );
}
