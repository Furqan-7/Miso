"use client";

import { Paperclip, PenLine, Save, Send, Trash2, Undo2, WandSparkles, X } from "lucide-react";
import { checkSpam, removeSentences, TONES, type Tone } from "shared";
import { useMemo } from "react";
import { Button, dateTime, ErrorNote, Input, Note, Select, StatusPill, Textarea, useToast } from "@/app/components/common";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuTrigger } from "@/app/components/ui/dropdown-menu";
import { Button as UIButton } from "@/app/components/ui/button";
import { useAction } from "@/app/hooks/useAction";
import { useApi } from "@/app/hooks/useApi";
import { editsOf, forgetEdits, useEdits } from "@/app/hooks/useEdits";
import { undoToast, useSend } from "@/app/hooks/useSend";
import { API_BASE, patch, post } from "@/app/services/api";
import type { Approved, Message, MessageDetail } from "@/app/types/api";
import { CheckList, HoldReasons, Sources } from "./Checks";
import { EmailText } from "./EmailText";

export const TONE_LABEL: Record<Tone, string> = { formal: "Formal", casual: "Casual", founder: "Founder-to-founder" };

/** Live spam check, run in the browser on every keystroke. */
function SpamMeter({ subject, body }: { subject: string; body: string }) {
  const r = useMemo(() => checkSpam(subject, body), [subject, body]);
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 text-xs">
      <StatusPill tone={r.level === "good" ? "ok" : r.level === "ok" ? "warn" : "bad"}>Spam risk: {r.level}</StatusPill>
      {r.hits.map((h) => (
        <span key={h.phrase} className="text-muted-foreground">
          “{h.phrase}”{h.suggestion ? <> → try <span className="text-secondary-foreground">“{h.suggestion}”</span></> : ""}
        </span>
      ))}
      {r.issues.map((i) => (
        <span key={i} className="text-muted-foreground">
          {i}
        </span>
      ))}
    </div>
  );
}

const REVIEWABLE = ["draft", "pending_approval", "held", "failed"];
const canEdit = (status: Message["status"]) => status === "scheduled" || REVIEWABLE.includes(status);

/** Whether text was typed in this email that won't go out, because it was never saved. */
export const hasUnsaved = (m: Message) => canEdit(m.status) && editsOf(m.id) !== undefined;

/** Saves what was typed in these emails, also in the ones that are closed by now. */
export async function saveUnsaved(messages: Message[]): Promise<void> {
  for (const { id } of messages.filter(hasUnsaved)) {
    await patch(`/outreach/messages/${id}`, editsOf(id));
    forgetEdits(id);
  }
}

/**
 * One email: what it says, what every sentence rests on, and what can still be done with it. Before it
 * leaves you can change, approve, take back or discard it; afterwards you see why it was sent.
 */
export function MessageEditor({ message, onDone }: { message: Message; onDone?: () => void }) {
  const toast = useToast();
  const { busy, error, run } = useAction();
  const { send, dialog } = useSend();
  const detail = useApi<MessageDetail>(`/outreach/messages/${message.id}`, { live: true });
  const m = detail.data?.message ?? message;
  const reviewable = REVIEWABLE.includes(m.status);
  const scheduled = m.status === "scheduled";
  const editable = canEdit(m.status);
  const edits = useEdits(message.id, { subject: m.subject, body: m.body });
  // Once it's gone, only what went out counts
  const { subject, body } = editable ? edits.value : m;
  const dirty = editable && edits.changed;
  const first = m.kind === "cold";
  const words = body.trim() ? body.trim().split(/\s+/).length : 0;
  const url = `/outreach/messages/${m.id}`;

  const refresh = async (sent?: { subject: string; body: string }) => {
    if (await detail.reload()) edits.clear(sent);
  };
  const approve = (name: string, sendNow?: boolean) =>
    run(name, async () => {
      if (scheduled) await post(`${url}/undo`); // approved already: start again with "now"
      const r = await send((confirm) => post<Approved>(`${url}/approve`, { subject, body, sendNow, confirm })).catch(async (e) => {
        await detail.reload();
        throw e;
      });
      if (!r) return detail.reload();
      edits.clear({ subject, body });
      undoToast(r, onDone);
      onDone?.();
    });
  const save = () =>
    run("save", async () => {
      const r = await patch<{ message: Message }>(url, { subject, body });
      await refresh({ subject, body });
      if (scheduled && r.message.status !== "scheduled") {
        toast("Saved. The new text needs your approval again", "bad");
        onDone?.();
      } else toast(scheduled ? `Saved. Goes out ${dateTime(r.message.scheduledAt)}` : "Saved");
    });
  const rewrite = (tone: Tone) =>
    run(
      "tone",
      async () => {
        await post(`${url}/regenerate`, { tone });
        await refresh();
      },
      `Rewritten in a ${TONE_LABEL[tone].toLowerCase()} tone`,
    );
  const leaveOut = () =>
    run(
      "page",
      async () => {
        await patch(url, { attachProof: false });
        await detail.reload();
      },
      "It stays here. Check that your text doesn't mention it any more",
    );
  const discard = () =>
    run(
      "cancel",
      async () => {
        await post(`${url}/cancel`);
        edits.clear();
        onDone?.();
      },
      scheduled || m.status === "planned" ? "Cancelled. It won't go out" : "Discarded",
    );

  if (m.status === "planned") {
    return (
      <div className="space-y-3">
        <p className="max-w-prose text-[13px] leading-relaxed text-secondary-foreground">
          Follow-up {m.step} is planned for {dateTime(m.scheduledAt)}. Miso writes it the day before, so it fits what has happened by then, and asks you to approve it. It&apos;s dropped if they reply first.
        </p>
        {error && <ErrorNote>{error}</ErrorNote>}
        <div className="flex flex-wrap gap-2 border-t pt-3">
          <Button variant="secondary" loading={busy === "write"} onClick={() => run("write", async () => { await post(`${url}/write`); await refresh(); }, "Written. Read it and approve it")}>
            <PenLine /> Write it now
          </Button>
          <Button variant="ghost" loading={busy === "cancel"} onClick={discard}>
            <Trash2 /> Skip this follow-up
          </Button>
        </div>
      </div>
    );
  }

  const earlier = detail.data?.earlier ?? [];
  const page = detail.data?.page;
  // Whether it's approved is what the user is deciding right now
  const checks = (detail.data?.checks ?? m.checks).filter((c) => !reviewable || c.label !== "Approved");

  return (
    <div className="@container">
      <div className="grid gap-5 @4xl:grid-cols-[minmax(0,1fr)_300px]">
        <div className="min-w-0 space-y-3">
          {reviewable && <HoldReasons reasons={m.holdReasons} />}
          {m.sample && reviewable && (
            <Note title="A quick check from autopilot">Autopilot sends most emails on its own and shows you the first and every tenth. Approve this one if it reads like you.</Note>
          )}
          {m.textBy === "template" && reviewable && <Note tone="warn">The AI writer wasn&apos;t available, so this is backup text. Edit it, or use “Rewrite as…” to try again.</Note>}
          {m.kind !== "reply" && (
            <div className="flex flex-wrap items-end gap-3">
              <div className="min-w-0 flex-1">
                <Input
                  label="Subject"
                  value={subject}
                  onChange={(e) => edits.set({ subject: e.target.value })}
                  disabled={!editable || !first}
                  hint={editable && !first ? "Follow-ups stay in the same conversation, so the subject can't change." : undefined}
                />
              </div>
              {first && editable && m.subjectVariants.length > 1 && (
                <Select label="Other subject ideas" value="" onChange={(e) => e.target.value && edits.set({ subject: e.target.value })} className="sm:w-64">
                  <option value="">Pick one…</option>
                  {m.subjectVariants.map((s) => (
                    <option key={s} value={s}>
                      {s}
                    </option>
                  ))}
                </Select>
              )}
            </div>
          )}
          {editable ? (
            <Textarea label="Email" rows={10} value={body} onChange={(e) => edits.set({ body: e.target.value })} className="leading-relaxed" />
          ) : (
            <div className="rounded-lg border bg-card p-3.5">{detail.error && !m.body ? <ErrorNote>{detail.error}</ErrorNote> : <EmailText email={detail.data?.message ?? (m.body ? m : null)} className="text-[13px] leading-relaxed text-secondary-foreground" />}</div>
          )}
          {editable && (
            <div className="flex flex-wrap items-center justify-between gap-2">
              {m.kind === "reply" ? <span /> : <SpamMeter subject={subject} body={body} />}
              <span className="flex items-center gap-3 text-[11px] tabular text-subtle-foreground">
                {m.attachResume && (
                  <span className="inline-flex items-center gap-1">
                    <Paperclip className="size-3" /> Resume attached
                  </span>
                )}
                {page && (
                  <span className="inline-flex items-center gap-1">
                    <Paperclip className="size-3" />
                    <a href={`${API_BASE}/proof/${page.id}/page.pdf`} target="_blank" rel="noreferrer" title={page.headline} className="text-muted-foreground underline underline-offset-4 hover:text-foreground">
                      Your page
                    </a>
                    attached
                    <button type="button" aria-label="Leave the page out of this email" disabled={busy !== null} onClick={leaveOut} className="rounded p-0.5 hover:bg-accent hover:text-foreground">
                      <X className="size-3" />
                    </button>
                  </span>
                )}
                {words} words
              </span>
            </div>
          )}
          {error && <ErrorNote>{error}</ErrorNote>}
          {reviewable && (
            <div className="flex flex-wrap items-center gap-2 border-t pt-3">
              {m.kind !== "reply" && (
                <Button loading={busy === "approve"} disabled={busy !== null} onClick={() => approve("approve")}>
                  Approve &amp; schedule
                </Button>
              )}
              <Button variant={m.kind === "reply" ? "primary" : "secondary"} loading={busy === "now"} disabled={busy !== null} onClick={() => approve("now", true)}>
                <Send /> {m.kind === "reply" ? "Send" : "Send now"}
              </Button>
              {m.kind !== "reply" && <Rewrite busy={busy === "tone"} onPick={(t) => void rewrite(t)} />}
              <div className="ml-auto flex gap-1">
                <Button variant="ghost" size="sm" loading={busy === "save"} disabled={!dirty} onClick={save}>
                  <Save /> Save
                </Button>
                <Button variant="ghost" size="sm" loading={busy === "cancel"} onClick={discard}>
                  <Trash2 /> Discard
                </Button>
              </div>
            </div>
          )}
          {scheduled && (
            <div className="flex flex-wrap items-center gap-2 border-t pt-3">
              <Button variant={dirty ? "primary" : "secondary"} loading={busy === "save"} disabled={!dirty} onClick={save}>
                <Save /> Save changes
              </Button>
              <Button variant="secondary" loading={busy === "undo"} onClick={() => run("undo", async () => { await post(`${url}/undo`); onDone?.(); }, "Taken back. It's waiting for your approval again.")}>
                <Undo2 /> Undo approval
              </Button>
              {!m.sendNow && (
                <Button variant="ghost" loading={busy === "now"} onClick={() => approve("now", true)}>
                  <Send /> Send now instead
                </Button>
              )}
              <Button variant="ghost" className="ml-auto" loading={busy === "cancel"} onClick={discard}>
                <Trash2 /> Cancel this email
              </Button>
            </div>
          )}
          {earlier.length > 0 && (
            <details className="rounded-lg border bg-card">
              <summary className="cursor-pointer px-3.5 py-2.5 text-xs text-muted-foreground hover:text-foreground">Earlier in this conversation ({earlier.length})</summary>
              <ol className="divide-y border-t">
                {earlier.map((e) => (
                  <li key={e.id} className="px-3.5 py-3">
                    <p className="text-[11px] text-subtle-foreground">
                      {e.subject} · {dateTime(e.sentAt)}
                    </p>
                    <EmailText email={e} className="mt-1 text-xs leading-relaxed text-muted-foreground" />
                  </li>
                ))}
              </ol>
            </details>
          )}
        </div>
        <aside aria-label="Checks" className="min-w-0 space-y-4 rounded-lg border bg-card p-3.5 @4xl:self-start">
          <section>
            <h3 className="mb-2 text-xs font-medium text-foreground">{m.sentAt ? "Why this went out" : "Checks"}</h3>
            {m.approvedAt && (
              <p className="mb-2 text-xs text-muted-foreground">
                {m.approvedBy === "autopilot" ? "Approved by autopilot" : "Approved by you"} {dateTime(m.approvedAt)}
                {detail.data?.mailbox ? `, ${m.sentAt ? "sent" : "leaves"} from ${detail.data.mailbox.email}` : ""}.
              </p>
            )}
            {dirty ? (
              <p className="text-xs text-muted-foreground">You changed the text. It&apos;s checked again when you save or approve it.</p>
            ) : checks.length > 0 ? (
              <CheckList checks={checks} />
            ) : (
              <p className="text-xs text-subtle-foreground">{detail.loading ? "Checking…" : (detail.error ?? "Nothing was checked for this one.")}</p>
            )}
          </section>
          {m.kind !== "reply" && !dirty && !m.textGoneAt && (
            <section className="border-t pt-3">
              <h3 className="mb-2 text-xs font-medium text-foreground">Where each claim comes from</h3>
              <Sources evidence={m.evidence} onRemove={editable ? (s) => edits.set({ body: removeSentences(body, [s]) }) : undefined} />
            </section>
          )}
        </aside>
      </div>
      {dialog}
    </div>
  );
}

function Rewrite({ busy, onPick }: { busy: boolean; onPick: (t: Tone) => void }) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <UIButton variant="ghost" disabled={busy}>
          <WandSparkles /> {busy ? "Rewriting…" : "Rewrite as…"}
        </UIButton>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start">
        <DropdownMenuLabel>Tone</DropdownMenuLabel>
        {TONES.map((t) => (
          <DropdownMenuItem key={t} onSelect={() => onPick(t)}>
            {TONE_LABEL[t]}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
