"use client";

import { Check, Ghost, RefreshCw, X } from "lucide-react";
import type { GhostCheck, ReplyScore } from "shared";
import { Badge, Button, Card } from "@/app/components/common";
import { useAction } from "@/app/hooks/useAction";
import { post } from "@/app/services/api";

export const GHOST: Record<GhostCheck["level"], { label: string; tone: "ok" | "warn" | "bad" | "neutral" }> = {
  real: { label: "Looks real", tone: "ok" },
  unsure: { label: "Can't tell", tone: "neutral" },
  ghost: { label: "May be a ghost job", tone: "warn" },
  closed: { label: "Closed", tone: "bad" },
};

const FOUND = { open: "Still open on their page", closed: "It's gone from their page", unknown: "Their page didn't give us a clear answer" } as const;

/** Is somebody really hiring for this? The verdict, and what it rests on. */
export function GhostCard({ jobId, ghost, replyScore, onChecked }: { jobId: string; ghost: GhostCheck; replyScore: ReplyScore | null; onChecked: () => void }) {
  const { busy, run } = useAction({ toastErrors: true });
  const look = GHOST[ghost.level];
  return (
    <Card className="p-4">
      <div className="flex items-center justify-between gap-2">
        <p className="flex items-center gap-2 text-[13px] font-semibold text-foreground">
          <Ghost className="size-4 text-muted-foreground" /> Real or ghost?
        </p>
        <Badge tone={look.tone}>{look.label}</Badge>
      </div>
      <p className="mt-2 text-xs leading-relaxed text-muted-foreground">{ghost.summary}</p>
      <ul className="mt-3 space-y-1.5 text-xs text-secondary-foreground">
        {ghost.signals.map((s) => (
          <li key={s.label} className="flex gap-2">
            {s.good ? <Check className="mt-px size-3.5 shrink-0 text-success" /> : <X className="mt-px size-3.5 shrink-0 text-warning" />} {s.label}
          </li>
        ))}
      </ul>
      <Button size="sm" variant="secondary" className="mt-3 w-full" loading={busy === "check"} onClick={() => run("check", () => post<{ state: keyof typeof FOUND }>(`/jobs/${jobId}/check`), (r) => FOUND[r.state]).then(onChecked)}>
        <RefreshCw /> Check their page now
      </Button>
      {replyScore && (
        <div className="mt-4 border-t pt-3">
          <p className="text-[11px] font-medium uppercase tracking-wide text-subtle-foreground">Do they answer cold emails?</p>
          <p className="mt-1 text-xs leading-relaxed text-secondary-foreground">{replyScore.text}</p>
          {replyScore.known && <p className="mt-0.5 text-[11px] text-subtle-foreground">Counted over everyone on Miso. Nobody&apos;s name or email is shown.</p>}
        </div>
      )}
    </Card>
  );
}
