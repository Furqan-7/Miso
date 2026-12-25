"use client";

import { STAGE_LABEL, type Stage } from "shared";
import { useAction } from "@/app/hooks/useAction";
import { cn } from "@/app/lib/utils";
import { del } from "@/app/services/api";
import { ConfirmDialog, ErrorNote, plural } from "../common";

export const STAGE_TONE = { found: "neutral", emailed: "brand", replied: "ok", interview: "warn", offer: "violet", rejected: "bad" } as const satisfies Record<Stage, string>;
const COLOR: Record<Stage, string> = { found: "text-muted-foreground", emailed: "text-brand", replied: "text-success", interview: "text-warning", offer: "text-violet", rejected: "text-destructive" };

export function StageIcon({ stage }: { stage: Stage }) {
  const closed = stage === "rejected";
  return (
    <svg viewBox="0 0 16 16" className={cn("size-4", COLOR[stage])} aria-hidden>
      <circle cx="8" cy="8" r="6" fill="none" stroke="currentColor" strokeWidth="1.6" strokeDasharray={stage === "found" ? "2.4 1.6" : undefined} />
      {stage !== "found" && <path d={closed ? "M5.8 5.8l4.4 4.4M10.2 5.8l-4.4 4.4" : "M8 4a4 4 0 0 1 0 8z"} fill={closed ? "none" : "currentColor"} stroke={closed ? "currentColor" : "none"} strokeWidth="1.6" strokeLinecap="round" />}
    </svg>
  );
}

/** What the API says after a move: how many waiting emails it stopped, and whether there's a prep pack now. */
export interface Move {
  stopped: number;
  prepReady: boolean;
}

/** What a move did, in one line. */
export function moved(stage: Stage, { stopped, prepReady }: Move) {
  const first = stage === "interview" && prepReady ? "Interview prep pack is ready" : stage === "offer" ? "Moved to Offer. Congratulations!" : `Moved to ${STAGE_LABEL[stage]}`;
  return stopped ? `${first.replace(/[.!]?$/, (end) => end || ".")} ${plural(stopped, "waiting email")} won't go out` : first;
}

/** Asks before an application leaves the tracker, and says what stays. */
export function RemoveDialog({ id, company, onClose, onRemoved }: { id: string; company: string; onClose: () => void; onRemoved: () => void }) {
  const { busy, error, run } = useAction();
  const remove = () =>
    run(
      "remove",
      async () => {
        await del(`/crm/applications/${id}`);
        onRemoved();
      },
      "Removed from your tracker",
    );
  return (
    <ConfirmDialog open title={`Remove ${company}?`} confirm="Remove" danger busy={busy !== null} onClose={onClose} onConfirm={() => void remove()}>
      <p>Its notes, reminders and prep pack go too, and emails that are still waiting won&apos;t be sent. What was already sent and answered stays in Outreach and your inbox.</p>
      {error && (
        <div className="mt-3">
          <ErrorNote>{error}</ErrorNote>
        </div>
      )}
    </ConfirmDialog>
  );
}
