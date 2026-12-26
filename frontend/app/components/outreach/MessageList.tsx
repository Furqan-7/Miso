"use client";

import { ChevronDown, Undo2 } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { useState } from "react";
import { useAction } from "@/app/hooks/useAction";
import { cn } from "@/app/lib/utils";
import { post } from "@/app/services/api";
import type { Message } from "@/app/types/api";
import { Badge, Button, dateOf, initials, StatusPill, timeAgo } from "../common";
import { hasUnsaved, MessageEditor } from "./MessageEditor";

const TONE = { draft: "neutral", planned: "neutral", pending_approval: "warn", held: "bad", scheduled: "brand", sending: "brand", sent: "ok", bounced: "bad", failed: "bad", cancelled: "neutral" } as const;
const LABEL: Record<Message["status"], string> = {
  draft: "Draft",
  planned: "Planned",
  pending_approval: "Needs approval",
  held: "On hold",
  scheduled: "Scheduled",
  sending: "Sending",
  sent: "Sent",
  bounced: "Came back",
  failed: "Failed",
  cancelled: "Cancelled",
};

export function MessageStatus({ status }: { status: Message["status"] }) {
  return <StatusPill tone={TONE[status]}>{LABEL[status]}</StatusPill>;
}

/** "sent 3h ago", "leaves in 4m", "for Mar 9". */
export function whenSent(m: Message) {
  if (m.sentAt) return `sent ${timeAgo(m.sentAt)}`;
  if (!m.scheduledAt) return "";
  if (m.status === "scheduled") return `leaves ${new Date(m.scheduledAt) > new Date() ? timeAgo(m.scheduledAt) : "any minute"}`;
  if (m.status === "planned" || m.status === "pending_approval") return `for ${dateOf(m.scheduledAt)}`;
  return "";
}

/** Expandable email rows: recipient, subject, status; opens the editor inline. `focus` opens one of them. */
export function MessageList({ items, onChanged, focus }: { items: Message[]; onChanged: () => void; focus?: string | null }) {
  const [open, setOpen] = useState<string | null>(focus ?? null);
  // What was saved in the one that closes shows up in its row
  const toggle = (id: string) => {
    setOpen(open === id ? null : id);
    if (open) onChanged();
  };
  const { busy, run } = useAction({ toastErrors: true });
  return (
    <ul className="divide-y">
      {items.map((m) => {
        const isOpen = open === m.id;
        return (
          <li key={m.id}>
            <div className={cn("flex items-center transition-colors hover:bg-accent/40", isOpen && "bg-accent/40")}>
              <button className="flex min-w-0 flex-1 items-center gap-3 px-4 py-3 text-left" aria-expanded={isOpen} onClick={() => toggle(m.id)}>
                <span className="flex size-8 shrink-0 items-center justify-center rounded-full border bg-muted text-[11px] font-semibold text-secondary-foreground">{initials(m.contact?.name ?? m.toEmail)}</span>
                <div className="min-w-0 flex-1">
                  <p className="flex items-center gap-2 text-[13px]">
                    <span className="truncate font-medium text-foreground">{m.subject || "Not written yet"}</span>
                    {m.sample && m.status === "pending_approval" && <Badge tone="violet">Autopilot check</Badge>}
                    {!isOpen && hasUnsaved(m) && <Badge tone="warn">Changes not saved</Badge>}
                  </p>
                  <p className="truncate text-xs text-subtle-foreground">
                    To <span className="text-muted-foreground">{m.contact?.name ?? m.toEmail}</span>
                    {m.company ? ` at ${m.company.name}` : ""} · {m.kind === "reply" ? "your answer" : m.step === 0 ? "first email" : `follow-up ${m.step}`}
                    {m.variant ? ` · variant ${m.variant}` : ""}
                  </p>
                  {(m.holdReasons[0] || m.error) && <p className={cn("mt-0.5 line-clamp-2 text-xs", m.status === "cancelled" ? "text-subtle-foreground" : "text-destructive")}>{m.holdReasons[0]?.message ?? m.error}</p>}
                </div>
                <div className="hidden shrink-0 flex-col items-end gap-1 sm:flex">
                  <MessageStatus status={m.status} />
                  <span className="text-[11px] text-subtle-foreground">
                    {whenSent(m)}
                    {m.repliedAt ? " · replied" : m.openedAt ? " · opened" : ""}
                  </span>
                </div>
                <ChevronDown className={cn("size-4 shrink-0 text-subtle-foreground transition-transform", isOpen && "rotate-180")} />
              </button>
              {m.status === "scheduled" && !isOpen && (
                <Button
                  size="sm"
                  variant="secondary"
                  className="mr-4"
                  loading={busy === m.id}
                  onClick={() =>
                    run(
                      m.id,
                      async () => {
                        await post(`/outreach/messages/${m.id}/undo`);
                        onChanged();
                      },
                      "Taken back. It's waiting for your approval again.",
                    )
                  }
                >
                  <Undo2 /> Undo
                </Button>
              )}
            </div>
            <AnimatePresence initial={false}>
              {isOpen && (
                <motion.div initial={{ height: 0, opacity: 0 }} animate={{ height: "auto", opacity: 1 }} exit={{ height: 0, opacity: 0 }} transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }} className="overflow-hidden">
                  <div className="border-t bg-background/40 p-4">
                    <MessageEditor
                      message={m}
                      onDone={() => {
                        setOpen(null);
                        onChanged();
                      }}
                    />
                  </div>
                </motion.div>
              )}
            </AnimatePresence>
          </li>
        );
      })}
    </ul>
  );
}
