"use client";

import { useState } from "react";
import { toast } from "sonner";
import { Button, dateTime } from "../components/common";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "../components/ui/dialog";
import { ApiError, errorMessage, post } from "../services/api";
import type { Approved, Doubt } from "../types/api";

const doubtsIn = (e: unknown): Doubt[] | null => {
  const list = e instanceof ApiError ? (e.details as { needsConfirmation?: Doubt[] } | undefined)?.needsConfirmation : undefined;
  return list?.length ? list : null;
};

/**
 * Approving an email can raise doubts ("we couldn't confirm this address"). `send` shows them, and
 * tries again with the user's yes. It answers null when the user would rather look at it first.
 */
export function useSend() {
  const [asking, setAsking] = useState<{ doubts: Doubt[]; answer: (yes: boolean) => void } | null>(null);
  const ask = (doubts: Doubt[]) =>
    new Promise<boolean>((resolve) =>
      setAsking({
        doubts,
        answer: (yes) => {
          setAsking(null);
          resolve(yes);
        },
      }),
    );

  const send = async <T,>(request: (confirm: string[]) => Promise<T>): Promise<T | null> => {
    const confirm = new Set<string>();
    for (;;) {
      try {
        return await request([...confirm]);
      } catch (e) {
        const doubts = doubtsIn(e);
        if (!doubts || doubts.every((d) => confirm.has(d.code))) throw e;
        if (!(await ask(doubts))) return null;
        for (const d of doubts) confirm.add(d.code);
      }
    }
  };

  const dialog = (
    <Dialog open={asking !== null} onOpenChange={(open) => !open && asking?.answer(false)}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Check this before it goes out</DialogTitle>
          <DialogDescription>The email is on hold until you decide.</DialogDescription>
        </DialogHeader>
        <ul className="grid gap-2">
          {asking?.doubts.map((d) => (
            <li key={d.code} className="rounded-lg border border-warning/30 bg-warning/10 px-3 py-2.5 text-[13px] leading-relaxed text-secondary-foreground">
              {d.message}
            </li>
          ))}
        </ul>
        <DialogFooter>
          <Button variant="secondary" onClick={() => asking?.answer(true)}>
            Send anyway
          </Button>
          <Button autoFocus onClick={() => asking?.answer(false)}>
            Go back and fix it
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
  return { send, dialog };
}

/** "Approved", with an Undo that stays until the email may leave. */
export function undoToast(r: Approved, onUndone?: () => void) {
  const until = r.undoUntil ? new Date(r.undoUntil).getTime() : 0;
  const answer = r.message.kind === "reply";
  toast.success(r.message.sendNow ? `${answer ? "Your answer" : "The email"} leaves in five minutes` : `Approved. Goes out ${dateTime(r.message.scheduledAt)}`, {
    id: "undo", // one at a time; older ones can still be taken back under Scheduled
    description: r.note ?? "Changed your mind? You can take it back until then.",
    duration: Math.max(6000, until - Date.now()),
    closeButton: true,
    action: {
      label: "Undo",
      onClick: () =>
        void post(`/outreach/messages/${r.message.id}/undo`).then(
          () => {
            toast.success(answer ? "Taken back. Edit it and send it when you're ready." : "Taken back. It's waiting for your approval again.");
            onUndone?.();
          },
          (e) => toast.error(errorMessage(e)),
        ),
    },
  });
}
