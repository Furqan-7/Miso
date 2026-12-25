"use client";

import { ArrowDown, Download, FileText, RefreshCw, Undo2 } from "lucide-react";
import { Badge, Button, Empty, ErrorNote, Loading, Note } from "@/app/components/common";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/app/components/ui/dialog";
import { useAction } from "@/app/hooks/useAction";
import { useApi } from "@/app/hooks/useApi";
import { download, patch, post } from "@/app/services/api";
import type { JobTailoredResume } from "@/app/types/api";

export const refusedNote = (n: number) => (n ? `${n} suggested ${n === 1 ? "line" : "lines"} said more than your resume does, so ${n === 1 ? "it was" : "they were"} left out.` : null);

/** Every change made for this job, next to the line it came from. The user can put any of them back. */
export function TailoredResumeDialog({ jobId, company, onClose }: { jobId: string; company: string; onClose: () => void }) {
  const { data, loading, error, reload } = useApi<{ resume: JobTailoredResume | null }>(`/jobs/${jobId}/resume`);
  const act = useAction();
  const resume = data?.resume;
  const changes = resume?.content.changes ?? [];
  const reworded = changes.filter((c) => c.kind === "reworded");

  const again = () => act.run("again", () => post<{ refused: number }>(`/jobs/${jobId}/resume`), (r) => refusedNote(r.refused) ?? "Tailored again").then(reload);
  const undo = (ids: string[], done: string) => act.run(ids[0], () => patch(`/jobs/${jobId}/resume`, { undo: ids }), done).then(reload);

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>Your resume for {company}</DialogTitle>
          <DialogDescription>Only your own experience, in the order and words that fit this job. Nothing is added.</DialogDescription>
        </DialogHeader>
        {loading && !data ? (
          <Loading />
        ) : !resume ? (
          <Empty icon={<FileText className="size-4" />} title="No tailored resume yet" action={<Button loading={act.busy === "again"} onClick={again}>Tailor my resume</Button>} />
        ) : (
          <>
            {resume.stale && <Note tone="warn">Your profile changed after this was made. Tailor it again so nothing is missing.</Note>}
            {resume.source === "fallback" && <Note>The AI wasn&apos;t available, so we only moved things around. The wording is all yours.</Note>}
            {changes.length ? (
              <ul className="grid gap-2">
                {changes.map((c, i) => (
                  <li key={c.id ?? `${c.where}-${i}`} className="rounded-lg border bg-muted/30 p-3 text-[13px]">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <p className="flex min-w-0 items-center gap-2 text-xs text-muted-foreground">
                        <Badge tone={c.kind === "moved" ? "neutral" : "brand"}>{c.kind === "moved" ? "Moved up" : "Reworded"}</Badge>
                        <span className="truncate">{c.where}</span>
                      </p>
                      {c.kind === "reworded" && c.id && (
                        <Button size="sm" variant="ghost" loading={act.busy === c.id} onClick={() => undo([c.id!], "Back to your own words")}>
                          <Undo2 /> Use my words
                        </Button>
                      )}
                    </div>
                    <p className="mt-2 leading-relaxed text-subtle-foreground">{c.before}</p>
                    <ArrowDown className="my-1 size-3.5 text-subtle-foreground" aria-label="became" />
                    <p className="leading-relaxed text-foreground">{c.after}</p>
                    <p className="mt-1.5 text-xs text-muted-foreground">{c.why}</p>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-[13px] text-muted-foreground">Your resume already leads with what this job asks for. Nothing had to change.</p>
            )}
            {resume.content.missing.length > 0 && (
              <Note tone="neutral" title="They ask for this, and your resume doesn't show it">
                <span className="mt-1.5 flex flex-wrap gap-1.5">
                  {resume.content.missing.map((s) => (
                    <Badge key={s} tone="warn">
                      {s}
                    </Badge>
                  ))}
                </span>
                <span className="mt-2 block">We never add a skill you haven&apos;t listed. If you&apos;ve used one of these, add it to your profile first.</span>
              </Note>
            )}
            <div className="flex flex-wrap justify-end gap-2">
              {reworded.length > 1 && (
                <Button variant="ghost" onClick={() => undo(reworded.flatMap((c) => (c.id ? [c.id] : [])), "All lines are back in your own words")}>
                  <Undo2 /> Undo all rewording
                </Button>
              )}
              <Button variant="secondary" loading={act.busy === "again"} onClick={again}>
                <RefreshCw /> Tailor again
              </Button>
              <Button loading={act.busy === "pdf"} onClick={() => act.run("pdf", () => download(`/jobs/${jobId}/resume.pdf`, "resume.pdf"))}>
                <Download /> Download PDF
              </Button>
            </div>
          </>
        )}
        {(error ?? act.error) && <ErrorNote>{act.error ?? error}</ErrorNote>}
      </DialogContent>
    </Dialog>
  );
}
