"use client";

import { Check, ClipboardList, Download, ExternalLink, FileText, Mail, PenLine, Send, Undo2 } from "lucide-react";
import Link from "next/link";
import { useState, type ReactNode } from "react";
import { Button, Card, CardHeader, CopyButton, dateOf, dateTime, ErrorNote, Loading, Note, plural } from "@/app/components/common";
import { MessageEditor } from "@/app/components/outreach/MessageEditor";
import { buttonVariants } from "@/app/components/ui/button";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/app/components/ui/collapsible";
import { useAction } from "@/app/hooks/useAction";
import { useApi } from "@/app/hooks/useApi";
import { cn } from "@/app/lib/utils";
import { download, post } from "@/app/services/api";
import type { ApplyKit, Message } from "@/app/types/api";
import { refusedNote, TailoredResumeDialog } from "./TailoredResume";

const FIELD: Record<string, string> = {
  fullName: "Full name",
  firstName: "First name",
  lastName: "Last name",
  email: "Email",
  phone: "Phone",
  linkedin: "LinkedIn",
  github: "GitHub",
  portfolio: "Portfolio",
  currentCompany: "Current company",
  currentTitle: "Current title",
  school: "School",
  degree: "Degree",
  yearsExperience: "Years of experience",
};

function Step({ n, done, title, children, actions }: { n: number; done: boolean; title: string; children?: ReactNode; actions?: ReactNode }) {
  return (
    <li className="flex gap-3 px-4 py-3.5">
      <span className={cn("mt-0.5 flex size-5 shrink-0 items-center justify-center rounded-full border text-[11px] font-semibold tabular", done ? "border-success/40 bg-success/15 text-success" : "text-muted-foreground")}>{done ? <Check className="size-3" aria-label="Done" /> : n}</span>
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div className="min-w-0 flex-1 basis-52">
            <p className="text-[13px] font-medium text-foreground">{title}</p>
            <div className="mt-0.5 text-xs leading-relaxed text-muted-foreground">{children}</div>
          </div>
          <div className="flex shrink-0 flex-wrap gap-1.5">{actions}</div>
        </div>
      </div>
    </li>
  );
}

/** Apply, then write to the person who's hiring, in one go: resume, letter, form, email. */
export function ApplyCard({ jobId, onChanged }: { jobId: string; onChanged: () => void }) {
  const { data: kit, error, loading, reload } = useApi<ApplyKit>(`/jobs/${jobId}/kit`, { live: true });
  const act = useAction();
  const [resumeOpen, setResumeOpen] = useState(false);
  const [draft, setDraft] = useState<Message | null>(null);

  if (loading && !kit) return <Card><Loading /></Card>;
  if (!kit) return <ErrorNote>{error}</ErrorNote>;
  const { tailored, application, contact, message, coverLetter } = kit;
  const applied = Boolean(application?.appliedAt);
  const sent = message?.status === "sent";
  const answers = Object.entries(kit.fields).filter(([k, v]) => v && FIELD[k]);

  const tailor = () => act.run("tailor", () => post<{ refused: number }>(`/jobs/${jobId}/resume`), (r) => refusedNote(r.refused) ?? "Your resume is ready for this job").then((r) => r && setResumeOpen(true));
  const setApplied = (yes: boolean) => act.run("applied", () => post(`/jobs/${jobId}/applied`, { applied: yes }), yes ? "Logged. Your email can now say you applied." : "Taken back").then(onChanged);
  const write = () =>
    act.run("write", async () => {
      const r = await post<{ message: Message }>("/outreach/drafts", { contactId: contact!.id, jobId });
      setDraft(r.message);
    });

  return (
    <Card className="overflow-hidden">
      <CardHeader title="Apply, then email the person hiring" subtitle="Both on the same day. An email that says “I applied this morning” gives them a reason to look." />
      {kit.job.closedAt && (
        <div className="p-4 pb-0">
          <Note tone="warn">This job was closed on {dateOf(kit.job.closedAt)}. Applying now probably won&apos;t reach anyone.</Note>
        </div>
      )}
      <ol className="divide-y">
        <Step
          n={1}
          done={Boolean(tailored && !tailored.stale)}
          title="Resume"
          actions={
            <>
              {tailored && (
                <Button size="sm" variant="secondary" onClick={() => setResumeOpen(true)}>
                  <FileText /> See the changes
                </Button>
              )}
              {(!tailored || tailored.stale) && (
                <Button size="sm" loading={act.busy === "tailor"} onClick={tailor}>
                  <PenLine /> {tailored ? "Tailor it again" : "Tailor it to this job"}
                </Button>
              )}
            </>
          }
        >
          {tailored
            ? tailored.stale
              ? "Your profile changed after this was made."
              : `Tailored: ${tailored.changes ? plural(tailored.changes, "change") : "nothing had to change"}. Only your own experience, reordered and reworded.`
            : kit.resumeFile
              ? `Right now: ${kit.resumeFile}. Tailoring puts what they ask for first. It never invents anything.`
              : "Tailoring puts what they ask for first. It never invents anything."}
        </Step>

        <Step
          n={2}
          done={Boolean(coverLetter)}
          title="Cover letter, if they ask for one"
          actions={
            coverLetter ? (
              <CopyButton text={coverLetter.text} copied="Cover letter copied" />
            ) : (
              <Button size="sm" variant="secondary" loading={act.busy === "letter"} onClick={() => act.run("letter", () => post(`/jobs/${jobId}/cover-letter`))}>
                <PenLine /> Write one
              </Button>
            )
          }
        >
          {coverLetter ? (
            <Collapsible>
              <CollapsibleTrigger className="text-secondary-foreground underline-offset-2 hover:underline">Read it</CollapsibleTrigger>
              <CollapsibleContent>
                <p className="prose-plain mt-2 rounded-lg border bg-muted/40 p-3 text-[13px] leading-relaxed text-secondary-foreground">{coverLetter.text}</p>
              </CollapsibleContent>
            </Collapsible>
          ) : (
            "Skip it when the form doesn't have a box for it."
          )}
        </Step>

        <Step
          n={3}
          done={applied}
          title="Application form"
          actions={
            applied ? (
              <Button size="sm" variant="ghost" loading={act.busy === "applied"} onClick={() => setApplied(false)}>
                <Undo2 /> I didn&apos;t apply
              </Button>
            ) : (
              <>
                <a href={kit.job.url} target="_blank" rel="noreferrer" className={cn(buttonVariants({ variant: "outline", size: "sm" }), "bg-transparent")}>
                  <ExternalLink /> Open the form
                </a>
                <Button size="sm" loading={act.busy === "applied"} onClick={() => setApplied(true)}>
                  <Check /> I applied
                </Button>
              </>
            )
          }
        >
          {applied ? (
            `You applied on ${dateOf(application!.appliedAt!)}.`
          ) : (
            <>
              The Miso extension fills in the form and attaches your resume. You check it and press submit yourself.
              {answers.length > 0 && (
                <Collapsible className="mt-1.5">
                  <CollapsibleTrigger className="inline-flex items-center gap-1 text-secondary-foreground underline-offset-2 hover:underline">
                    <ClipboardList className="size-3" /> No extension? Copy your answers from here
                  </CollapsibleTrigger>
                  <CollapsibleContent>
                    <dl className="mt-2 divide-y rounded-lg border">
                      {answers.map(([k, v]) => (
                        <div key={k} className="flex items-center justify-between gap-3 px-3 py-1.5">
                          <dt className="w-28 shrink-0 text-[11px] text-subtle-foreground">{FIELD[k]}</dt>
                          <dd className="min-w-0 flex-1 truncate text-secondary-foreground">{v}</dd>
                          <CopyButton text={v} variant="ghost" />
                        </div>
                      ))}
                    </dl>
                  </CollapsibleContent>
                </Collapsible>
              )}
            </>
          )}
        </Step>

        <Step
          n={4}
          done={sent}
          title={contact ? `Email to ${contact.name}` : "Email to the person hiring"}
          actions={
            draft ? null : message ? (
              <Link href={`/outreach?message=${message.id}`} className={cn(buttonVariants({ variant: "outline", size: "sm" }), "bg-transparent")}>
                <Mail /> {sent ? "See the email" : "Review it"}
              </Link>
            ) : contact ? (
              <Button size="sm" loading={act.busy === "write"} onClick={write}>
                <Send /> Write the email
              </Button>
            ) : (
              kit.job.companyId && (
                <Link href={`/companies/${kit.job.companyId}`} className={cn(buttonVariants({ variant: "outline", size: "sm" }), "bg-transparent")}>
                  Find people
                </Link>
              )
            )
          }
        >
          {message
            ? message.sentAt
              ? `Sent to ${message.toEmail} on ${dateTime(message.sentAt)}.`
              : message.status === "scheduled"
                ? `Approved. Goes out ${dateTime(message.scheduledAt)}.`
                : message.status === "sending"
                  ? `On its way to ${message.toEmail}.`
                  : `“${message.subject || "Not written yet"}” is waiting for you.`
            : contact
              ? [contact.title, applied ? "The email will mention that you applied." : "Apply first and the email can say so."].filter(Boolean).join(". ")
              : "We don't have an address here yet."}
        </Step>
      </ol>
      {draft && (
        <div className="border-t p-4">
          <MessageEditor
            key={draft.id}
            message={draft}
            onDone={() => {
              setDraft(null);
              onChanged();
            }}
          />
        </div>
      )}
      {act.error && (
        <div className="p-4 pt-0">
          <ErrorNote>{act.error}</ErrorNote>
        </div>
      )}
      {resumeOpen && (
        <TailoredResumeDialog
          jobId={jobId}
          company={kit.job.company}
          onClose={() => {
            setResumeOpen(false);
            void reload();
          }}
        />
      )}
      {!tailored && kit.resumeFile && (
        <div className="flex justify-end border-t px-4 py-2.5">
          <Button size="sm" variant="ghost" loading={act.busy === "own"} onClick={() => act.run("own", () => download("/profile/resume.pdf", kit.resumeFile!))}>
            <Download /> Download my own resume
          </Button>
        </div>
      )}
    </Card>
  );
}
