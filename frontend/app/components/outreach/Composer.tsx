"use client";

import { FileText, Mail, MessageSquare, StickyNote } from "lucide-react";
import { TONES, type Tone } from "shared";
import { useState } from "react";
import { Button, CopyButton, ErrorNote, Select } from "@/app/components/common";
import { useAction } from "@/app/hooks/useAction";
import { post } from "@/app/services/api";
import type { Contact, Message } from "@/app/types/api";
import { MessageEditor, TONE_LABEL } from "./MessageEditor";

type Kind = "linkedin_note" | "linkedin_dm" | "cover_letter";
const KIND_LABEL: Record<Kind, string> = { linkedin_note: "LinkedIn note", linkedin_dm: "LinkedIn DM", cover_letter: "Cover letter" };

/** Write an email, LinkedIn note, DM or cover letter to one contact, about one job or none. */
export function ContactActions({ contact, jobId }: { contact: Contact; jobId?: string }) {
  const { busy, error, run } = useAction();
  const [tone, setTone] = useState<Tone>("casual");
  const [draft, setDraft] = useState<Message | null>(null);
  const [text, setText] = useState<{ kind: Kind; content: string } | null>(null);

  const email = () =>
    run("email", async () => {
      const r = await post<{ message: Message }>("/outreach/drafts", { contactId: contact.id, jobId, tone });
      setText(null);
      setDraft(r.message);
    });
  const generate = (kind: Kind) =>
    run(kind, async () => {
      const r = await post<{ draft: { content: string } }>("/outreach/generate", { kind, contactId: contact.id, jobId, tone });
      setText({ kind, content: r.draft.content });
    });

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <Select aria-label="Tone" value={tone} onChange={(e) => setTone(e.target.value as Tone)} className="w-auto min-w-[150px]">
          {TONES.map((t) => (
            <option key={t} value={t}>
              {TONE_LABEL[t]}
            </option>
          ))}
        </Select>
        <Button size="sm" loading={busy === "email"} disabled={!contact.email || contact.emailStatus === "invalid"} onClick={email}>
          <Mail /> Draft email
        </Button>
        <Button size="sm" variant="secondary" loading={busy === "linkedin_note"} onClick={() => generate("linkedin_note")}>
          <StickyNote /> LinkedIn note
        </Button>
        <Button size="sm" variant="secondary" loading={busy === "linkedin_dm"} onClick={() => generate("linkedin_dm")}>
          <MessageSquare /> LinkedIn DM
        </Button>
        {jobId && (
          <Button size="sm" variant="secondary" loading={busy === "cover_letter"} onClick={() => generate("cover_letter")}>
            <FileText /> Cover letter
          </Button>
        )}
      </div>
      {error && <ErrorNote>{error}</ErrorNote>}
      {draft && <MessageEditor key={draft.id} message={draft} onDone={() => setDraft(null)} />}
      {text && (
        <div className="rounded-lg border bg-muted/40 p-3.5">
          <div className="mb-2 flex items-center justify-between gap-2">
            <span className="text-xs font-medium text-muted-foreground">
              {KIND_LABEL[text.kind]} · <span className="tabular">{text.content.length} chars{text.kind === "linkedin_note" ? " / 300" : ""}</span>
            </span>
            <CopyButton text={text.content} copied={text.kind === "cover_letter" ? "Copied" : "Copied. Paste it into LinkedIn"} />
          </div>
          <p className="prose-plain text-[13px] leading-relaxed text-secondary-foreground">{text.content}</p>
        </div>
      )}
    </div>
  );
}
