"use client";

import { CalendarPlus, Check, ChevronDown, Clock, CornerUpLeft, ExternalLink, HeartCrack, ShieldOff, SquareKanban, Undo2, Video } from "lucide-react";
import Link from "next/link";
import { REPLY_CATEGORIES, type ReplyCategory } from "shared";
import { useState } from "react";
import { useAction } from "@/app/hooks/useAction";
import { useApi } from "@/app/hooks/useApi";
import { useEdits } from "@/app/hooks/useEdits";
import { undoToast, useSend } from "@/app/hooks/useSend";
import { cn } from "@/app/lib/utils";
import { post } from "@/app/services/api";
import type { Approved, OpenedReply, Reply } from "@/app/types/api";
import { Button, Card, CheckField, dateTime, ErrorNote, initials, Input, Note, Textarea, timeAgo } from "../common";
import { HoldReasons } from "../outreach/Checks";
import { EmailText } from "../outreach/EmailText";
import { buttonVariants } from "../ui/button";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "../ui/collapsible";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "../ui/dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuTrigger } from "../ui/dropdown-menu";
import { Separator } from "../ui/separator";
import { CATEGORY, CategoryBadge } from "./CategoryBadge";

/** One reply: their message, your email, and an editable answer. Keyed by reply id. */
export function ReplyDetail({ reply, onChanged }: { reply: Reply; onChanged: () => Promise<boolean> }) {
  const { busy, error, run } = useAction();
  const { send, dialog } = useSend();
  const opened = useApi<OpenedReply>(`/inbox/${reply.id}`);
  const links = useApi<{ calCom: string | null; googleCalendar: string }>(`/inbox/${reply.id}/booking-links`);
  const waiting = reply.answer; // what the user wrote back and that hasn't left yet
  const leaving = waiting?.status === "scheduled" || waiting?.status === "sending";
  // Until the user types, a better suggestion can still take its place
  const text = useEdits(`answer:${reply.id}`, { body: waiting?.body ?? reply.suggestedReply ?? "" });
  const draft = text.value.body;
  const [attach, setAttach] = useState(reply.category === "asked_for_resume");
  const [booking, setBooking] = useState(false);
  const linkBtn = cn(buttonVariants({ variant: "outline", size: "sm" }), "bg-transparent");
  const optedOut = reply.category === "opted_out";

  const respond = () =>
    run("send", async () => {
      const r = await send((confirm) => post<Approved>(`/inbox/${reply.id}/respond`, { body: draft, attachResume: attach, confirm })).finally(onChanged);
      if (!r) return;
      text.clear({ body: draft });
      undoToast(r, () => void onChanged());
    });
  const correct = (category: ReplyCategory) =>
    run(
      "category",
      async () => {
        await post(`/inbox/${reply.id}/category`, { category });
        await onChanged();
      },
      `Changed to “${CATEGORY[category].label}”`,
    );

  return (
    <Card className="flex min-w-0 flex-col">
      <div className="flex flex-wrap items-start gap-3 border-b p-4">
        <span className="flex size-9 shrink-0 items-center justify-center rounded-full border bg-muted text-xs font-semibold text-secondary-foreground">{initials(reply.contact?.name ?? reply.fromEmail)}</span>
        <div className="min-w-0 flex-1 basis-56">
          <p className="truncate text-[15px] font-semibold text-foreground">{reply.subject}</p>
          <p className="mt-0.5 truncate text-xs text-muted-foreground">
            <span className="text-secondary-foreground">{reply.contact?.name ?? reply.fromEmail}</span>
            {reply.contact?.name && <> &lt;{reply.fromEmail}&gt;</>}
            {reply.company && <> · {reply.company.name}</>} · {timeAgo(reply.receivedAt)}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <DropdownMenu>
            <DropdownMenuTrigger disabled={busy !== null} aria-label={`Read as: ${CATEGORY[reply.category].label}. Change it`} className="flex items-center gap-1 rounded-md outline-none focus-visible:ring-2 focus-visible:ring-ring">
              <CategoryBadge category={reply.category} />
              <ChevronDown className="size-3.5 text-subtle-foreground" />
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuLabel>Did we read it wrong?</DropdownMenuLabel>
              {REPLY_CATEGORIES.filter((c) => c !== reply.category).map((c) => (
                <DropdownMenuItem key={c} onSelect={() => void correct(c)}>
                  {CATEGORY[c].label}
                </DropdownMenuItem>
              ))}
            </DropdownMenuContent>
          </DropdownMenu>
          {reply.applicationId && (
            <Link href={`/tracker/${reply.applicationId}`} className={linkBtn}>
              <SquareKanban /> Tracker
            </Link>
          )}
        </div>
      </div>

      <div className="space-y-3 p-4">
        <div className="rounded-lg border bg-muted/40 p-4">{opened.error ? <ErrorNote>{opened.error}</ErrorNote> : <EmailText email={opened.data} className="text-[13px] leading-relaxed text-secondary-foreground" />}</div>
        {reply.original && (
          <Collapsible>
            <CollapsibleTrigger className="group flex items-center gap-1.5 text-xs text-muted-foreground hover:text-foreground">
              <ChevronDown className="size-3.5 transition-transform group-data-[state=open]:rotate-180" />
              Your email: <span className="text-secondary-foreground">{reply.original.subject}</span>
            </CollapsibleTrigger>
            <CollapsibleContent>
              <EmailText email={opened.data?.original} className="mt-2 rounded-lg border border-dashed p-3 text-xs leading-relaxed text-muted-foreground" />
            </CollapsibleContent>
          </Collapsible>
        )}
        {optedOut ? (
          <Note tone="warn" icon={<ShieldOff />} title="They don't want more emails">
            We stopped everything to {reply.fromEmail} and Miso won&apos;t write to this address for you again. If we read it wrong, change the label above.
          </Note>
        ) : reply.angry ? (
          <Note tone="warn" icon={<HeartCrack />} title="They sound upset">
            A short apology is fine, or no answer at all. Don&apos;t make your case again.
          </Note>
        ) : reply.category === "out_of_office" ? (
          <Note icon={<Clock />}>An automatic answer. Your follow-ups wait until they&apos;re back.</Note>
        ) : null}
        {error && <ErrorNote>{error}</ErrorNote>}
      </div>

      {(!optedOut || leaving) && reply.category !== "out_of_office" && (
        <>
          <Separator />
          <div className="space-y-3 p-4">
            {leaving ? (
              <>
                <Note
                  tone="ok"
                  icon={<Clock />}
                  title={waiting.status === "sending" ? "Your answer is on its way" : `Your answer leaves ${dateTime(waiting.scheduledAt)}`}
                  action={
                    waiting.status === "scheduled" ? (
                      <Button size="sm" variant="secondary" loading={busy === "undo"} onClick={() => run("undo", async () => { await post(`/outreach/messages/${waiting.id}/undo`); await onChanged(); }, "Taken back. Edit it and send it when you're ready.")}>
                        <Undo2 /> Undo
                      </Button>
                    ) : undefined
                  }
                />
                <p className="prose-plain rounded-lg border border-dashed p-3 text-[13px] leading-relaxed text-muted-foreground">{waiting.body}</p>
              </>
            ) : (
              <>
                {waiting && <HoldReasons reasons={waiting.holdReasons} />}
                <Textarea
                  label="Your reply"
                  rows={7}
                  value={draft}
                  onChange={(e) => text.set({ body: e.target.value })}
                  hint={waiting || text.changed ? "You haven't sent this yet." : reply.suggestedReply ? "Suggested from their message. Edit freely." : undefined}
                />
                {text.changed && reply.suggestedReply && (
                  <button className="text-[11px] text-secondary-foreground underline-offset-2 hover:underline" onClick={() => text.set({ body: reply.suggestedReply! })}>
                    Start again from our suggestion
                  </button>
                )}
                <CheckField label="Attach my resume (PDF)" checked={attach} onChange={setAttach} />
              </>
            )}
            <div className="flex flex-wrap items-center gap-2">
              {!leaving && (
                <Button loading={busy === "send"} disabled={!draft.trim() || busy !== null} onClick={respond}>
                  <CornerUpLeft /> Send reply
                </Button>
              )}
              {reply.applicationId && (
                <Button variant="secondary" onClick={() => setBooking(true)}>
                  <Video /> Interview booked
                </Button>
              )}
              {links.data?.calCom && (
                <a className={linkBtn} href={links.data.calCom} target="_blank" rel="noreferrer">
                  <ExternalLink /> My booking page
                </a>
              )}
              {links.data && (
                <a className={linkBtn} href={links.data.googleCalendar} target="_blank" rel="noreferrer">
                  <CalendarPlus /> Add to Google Calendar
                </a>
              )}
              {!reply.handled && <Handled busy={busy === "done"} onClick={() => run("done", async () => { await post(`/inbox/${reply.id}/handled`); await onChanged(); }, "Marked as handled")} />}
            </div>
          </div>
        </>
      )}
      {(optedOut || reply.category === "out_of_office") && !leaving && !reply.handled && (
        <div className="flex border-t p-4">
          <Handled busy={busy === "done"} onClick={() => run("done", async () => { await post(`/inbox/${reply.id}/handled`); await onChanged(); }, "Marked as handled")} />
        </div>
      )}
      {booking && (
        <InterviewDialog
          busy={busy === "interview"}
          error={error}
          onClose={() => setBooking(false)}
          onSave={(when) =>
            void run(
              "interview",
              async () => {
                await post(`/inbox/${reply.id}/interview`, when);
                setBooking(false);
                await onChanged();
              },
              when.at ? "Moved to Interview. We'll remind you the day and the hour before" : "Moved to Interview. The prep pack is in the tracker",
            )
          }
        />
      )}
      {dialog}
    </Card>
  );
}

function Handled({ busy, onClick }: { busy: boolean; onClick: () => void }) {
  return (
    <Button variant="ghost" className="sm:ml-auto" loading={busy} onClick={onClick}>
      <Check /> Mark handled
    </Button>
  );
}

function InterviewDialog({ busy, error, onSave, onClose }: { busy: boolean; error: string | null; onSave: (when: { at?: string; link?: string }) => void; onClose: () => void }) {
  const [at, setAt] = useState("");
  const [link, setLink] = useState("");
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Interview booked</DialogTitle>
          <DialogDescription>Moves the card to Interview and gets your prep pack ready. Add the time if you want reminders.</DialogDescription>
        </DialogHeader>
        <form
          className="grid gap-4"
          onSubmit={(e) => {
            e.preventDefault();
            onSave({ at: at ? new Date(at).toISOString() : undefined, link: link.trim() || undefined });
          }}
        >
          <Input label="When (your time)" type="datetime-local" value={at} onChange={(e) => setAt(e.target.value)} />
          <Input label="Meeting link" inputMode="url" placeholder="meet.google.com/…" value={link} onChange={(e) => setLink(e.target.value)} />
          {error && <ErrorNote>{error}</ErrorNote>}
          <DialogFooter>
            <Button type="button" variant="ghost" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" loading={busy}>
              Save
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
