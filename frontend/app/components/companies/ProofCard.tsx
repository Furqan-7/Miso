"use client";

import { ExternalLink, Globe, Lightbulb, Paperclip, PenLine, Save, Trash2 } from "lucide-react";
import { useState } from "react";
import { useSession } from "@/app/(app)/AppShell";
import { Button, Card, CardHeader, ConfirmDialog, CopyButton, ErrorNote, Input, Note, plural, Select, StatusPill, SwitchField, Textarea, useToast } from "@/app/components/common";
import { buttonVariants } from "@/app/components/ui/button";
import { useAction } from "@/app/hooks/useAction";
import { forgetEdits, useEdits } from "@/app/hooks/useEdits";
import { cn } from "@/app/lib/utils";
import { API_BASE, del, patch, post } from "@/app/services/api";
import type { ProofPage } from "@/app/types/api";

const KIND = {
  idea: { label: "An idea for their product", notes: "What do you have in mind? (optional)", hint: "Leave it empty and we suggest something based on their site and job post." },
  fix: { label: "A bug or problem I found", notes: "What did you find?", hint: "The page, what happened, and what you expected." },
  demo: { label: "A small demo I built for them", notes: "What does it show?", hint: "One or two sentences are enough." },
} as const;

const editsKey = (page: ProofPage) => `proof:${page.id}`;

function NewPage({ company, jobId, old, onChanged }: { company: { id: string; name: string }; jobId?: string; old: ProofPage | null; onChanged: () => void }) {
  const { busy, error, run } = useAction();
  const [kind, setKind] = useState<ProofPage["kind"]>(old?.kind ?? "idea");
  const [notes, setNotes] = useState("");
  const [demoUrl, setDemoUrl] = useState(old?.content.demoUrl ?? "");
  const write = () =>
    run(
      "write",
      () => post<{ source: "ai" | "fallback" }>("/proof", { companyId: company.id, jobId, kind, notes: notes || undefined, demoUrl: kind === "demo" ? demoUrl : undefined }),
      (r) => (r.source === "ai" ? "Here's a first draft. Make it yours" : "We filled in what we know. The idea is yours to write"),
    ).then((r) => {
      if (!r) return;
      if (old) forgetEdits(editsKey(old));
      onChanged();
    });

  return (
    <form
      className="grid gap-3 p-4"
      onSubmit={(e) => {
        e.preventDefault();
        void write();
      }}
    >
      <Select label="What will you show them?" value={kind} onChange={(e) => setKind(e.target.value as ProofPage["kind"])}>
        {Object.entries(KIND).map(([k, v]) => (
          <option key={k} value={k}>
            {v.label}
          </option>
        ))}
      </Select>
      {kind === "demo" && <Input label="Link to the demo" inputMode="url" required placeholder="demo.example.com" value={demoUrl} onChange={(e) => setDemoUrl(e.target.value)} />}
      <Textarea label={KIND[kind].notes} hint={KIND[kind].hint} rows={3} maxLength={4000} required={kind === "fix"} value={notes} onChange={(e) => setNotes(e.target.value)} />
      {error && <ErrorNote>{error}</ErrorNote>}
      <div>
        <Button type="submit" loading={busy === "write"}>
          <PenLine /> Write a first draft
        </Button>
      </div>
    </form>
  );
}

function Editor({ page, company, onChanged }: { page: ProofPage; company: { id: string; name: string }; onChanged: () => Promise<boolean> }) {
  const toast = useToast();
  const { busy, error, run } = useAction();
  const c = page.content;
  const { url } = page; // none on a laptop: the page goes along as a file there
  const { value: form, changed, set, clear } = useEdits(editsKey(page), { headline: c.headline, noticed: c.noticed, idea: c.idea, steps: c.steps.join("\n"), demoUrl: c.demoUrl ?? "" });
  const [deleting, setDeleting] = useState(false);
  const field = (k: keyof typeof form) => ({ value: form[k], onChange: (e: { target: { value: string } }) => set({ [k]: e.target.value }) });

  const save = (name: string, extra: { published?: boolean; showProject?: false } = {}) =>
    run(name, async () => {
      const steps = form.steps.split("\n").map((s) => s.trim()).filter(Boolean).slice(0, 8);
      const r = await patch<{ page: ProofPage; sentWith: number }>(`/proof/${page.id}`, { ...form, steps, ...extra });
      if (await onChanged()) clear(form);
      if (extra.published) toast(url ? `The page is live. New emails to ${company.name} can link to it` : `New emails to ${company.name} take it along`);
      else if (extra.published === false) toast(!url ? "New emails go out without it" : r.sentWith ? `Taken down. ${plural(r.sentWith, "email")} you sent ${r.sentWith === 1 ? "links" : "link"} to it` : "Taken down");
      else toast("Saved");
    });

  return (
    <div className="grid gap-3 p-4">
      <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
        <StatusPill tone={page.published ? "ok" : "neutral"}>{!page.published ? "Only you can see it" : url ? "Live" : "Goes along with your emails"}</StatusPill>
        {!url && (
          <a href={`${API_BASE}/proof/${page.id}/page.pdf`} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-secondary-foreground hover:text-foreground">
            See the PDF <ExternalLink className="size-3" />
          </a>
        )}
        {url && page.published && (
          <>
            <a href={url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-secondary-foreground hover:text-foreground">
              See the page <ExternalLink className="size-3" />
            </a>
            <span title="Your own visits count too">Opened {plural(page.views, "time")}</span>
          </>
        )}
      </div>
      <Input label="Headline" maxLength={120} {...field("headline")} />
      <Textarea label="What you noticed" rows={2} maxLength={1000} {...field("noticed")} />
      <Textarea label="Your idea" hint="Read it as if you worked there. Is it true, and is it useful?" rows={6} maxLength={4000} {...field("idea")} />
      <Textarea label="First steps, one per line" rows={4} {...field("steps")} />
      <Input label={page.kind === "demo" ? "Link to the demo" : "Link to a demo (optional)"} inputMode="url" placeholder="demo.example.com" {...field("demoUrl")} />
      {c.project && <SwitchField label={`Show my project ${c.project.name}`} description="We picked the one closest to this." checked onChange={() => save("project", { showProject: false })} disabled={busy !== null} />}
      {error && <ErrorNote>{error}</ErrorNote>}
      <div className="flex flex-wrap items-center gap-2">
        {page.published ? (
          <>
            {url && <CopyButton text={url} label="Copy the link" />}
            <Button size="sm" loading={busy === "save"} onClick={() => save("save")}>
              <Save /> Save
            </Button>
            <Button size="sm" variant="ghost" loading={busy === "publish"} onClick={() => save("publish", { published: false })}>
              {url ? "Take it down" : "Don't attach it"}
            </Button>
          </>
        ) : (
          <>
            <Button size="sm" loading={busy === "publish"} onClick={() => save("publish", { published: true })}>
              {url ? <Globe /> : <Paperclip />} {url ? "Publish" : "Attach to my emails"}
            </Button>
            <Button size="sm" variant="secondary" loading={busy === "save"} onClick={() => save("save")}>
              <Save /> Save for later
            </Button>
          </>
        )}
        <Button size="sm" variant="ghost" onClick={() => setDeleting(true)}>
          <Trash2 /> Delete
        </Button>
        {changed && busy === null && <p className="text-xs text-warning">Changes not saved</p>}
      </div>
      <ConfirmDialog
        open={deleting}
        title="Delete this page?"
        confirm="Delete the page"
        danger
        busy={busy === "delete"}
        onClose={() => setDeleting(false)}
        onConfirm={() => run("delete", () => del<{ sentWith: number }>(`/proof/${page.id}`), (r) => (r.sentWith ? `Deleted. ${plural(r.sentWith, "email")} you sent ${r.sentWith === 1 ? "links" : "link"} to it` : "Deleted")).then((r) => { setDeleting(false); if (r) onChanged(); })}
      >
        {url ? "Anyone who has the link sees that it's gone." : "People who already got it keep their copy."} This can&apos;t be undone.
      </ConfirmDialog>
    </div>
  );
}

/** A page made for one company: an idea, a fix or a demo, to link in the email or to send along with it. */
export function ProofCard({ company, jobId, page, onChanged }: { company: { id: string; name: string }; jobId?: string; page: ProofPage | null; onChanged: () => Promise<boolean> }) {
  const { local } = useSession();
  const [again, setAgain] = useState(false);
  const refresh = () => {
    setAgain(false);
    return onChanged();
  };
  return (
    <Card className="overflow-hidden">
      <CardHeader
        title={<span className="flex items-center gap-2"><Lightbulb className="size-3.5 text-muted-foreground" /> A page made for {company.name}</span>}
        subtitle={`Show what you'd do for them. ${local ? "It goes along with your email as a PDF, once you say so." : "The link goes into your email once you publish it."}`}
        action={page && !page.published && <button className={cn(buttonVariants({ variant: "ghost", size: "sm" }), "shrink-0")} onClick={() => setAgain(!again)}>{again ? "Keep this draft" : "Start over"}</button>}
      />
      {page && !again ? (
        <Editor key={page.id} page={page} company={company} onChanged={refresh} />
      ) : (
        <>
          {page && <div className="p-4 pb-0"><Note tone="warn">A new draft replaces the one you have.</Note></div>}
          <NewPage company={company} jobId={jobId} old={page} onChanged={refresh} />
        </>
      )}
    </Card>
  );
}
