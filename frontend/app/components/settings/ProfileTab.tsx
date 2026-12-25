"use client";

import { ExternalLink, FileText, Plus, Trash2, Upload } from "lucide-react";
import { useState, type ReactNode } from "react";
import { fromTo } from "shared";
import { useSession } from "@/app/(app)/AppShell";
import { useAction } from "@/app/hooks/useAction";
import { useEdits } from "@/app/hooks/useEdits";
import { cn } from "@/app/lib/utils";
import { api, API_BASE, del, errorMessage, post, put } from "@/app/services/api";
import type { Profile } from "@/app/types/api";
import { Button, Card, CheckField, ConfirmDialog, ErrorNote, Input, plural, SwitchField, TagInput, Textarea, useToast } from "../common";
import { buttonVariants } from "../ui/button";
import { Row } from "./Row";

const LINKS = ["github", "portfolio", "linkedin"] as const;

/** Jobs, projects or degrees: each opens for editing, and the user can add and remove them. */
function Items<T extends object>({ items, blank, title, sub, noun, onChange, children }: { items: T[]; blank: T; title: (x: T) => string; sub: (x: T) => string; noun: string; onChange: (items: T[]) => void; children: (x: T, set: (change: Partial<T>) => void) => ReactNode }) {
  const [open, setOpen] = useState<number | null>(null);
  return (
    <div className="space-y-2">
      {items.map((x, i) => (
        <div key={i} className="rounded-lg border bg-background/40">
          <div className="flex items-center gap-2 px-3 py-2">
            <button type="button" aria-expanded={open === i} onClick={() => setOpen(open === i ? null : i)} className="min-w-0 flex-1 text-left">
              <span className="block truncate text-[13px] font-medium text-foreground">{title(x) || `New ${noun}`}</span>
              <span className="block truncate text-[11px] text-subtle-foreground">{sub(x)}</span>
            </button>
            <Button
              type="button"
              size="sm"
              variant="ghost"
              aria-label={`Remove ${title(x) || noun}`}
              onClick={() => {
                setOpen(null);
                onChange(items.filter((_, j) => j !== i));
              }}
            >
              <Trash2 />
            </Button>
          </div>
          {open === i && <div className="grid gap-3 border-t p-3">{children(x, (change) => onChange(items.map((y, j) => (j === i ? { ...y, ...change } : y))))}</div>}
        </div>
      ))}
      <Button
        type="button"
        size="sm"
        variant="secondary"
        onClick={() => {
          onChange([...items, blank]);
          setOpen(items.length);
        }}
      >
        <Plus /> Add {noun}
      </Button>
    </div>
  );
}

const span = (x: { start?: string; end?: string }) => fromTo(x.start, x.end);

export function ProfileTab() {
  const toast = useToast();
  const { user, profile, local, reload } = useSession();
  const { busy, error, run } = useAction();
  const { value: p, changed, set, clear } = useEdits(`profile:${user.id}`, { ...profile, name: user.name, email: user.email, weeklyGoal: String(user.weeklyGoal) });
  const [fresh, setFresh] = useState(false);
  const [removing, setRemoving] = useState(false);

  const saveAll = async () => {
    const links = Object.fromEntries(LINKS.filter((k) => (p.links[k] ?? "") !== (profile.links[k] ?? "")).map((k) => [k, p.links[k] ?? ""]));
    const text = (v: string | null) => v ?? "";
    await put("/profile", {
      name: p.name,
      ...(local ? { email: p.email } : {}), // online it's what they sign in with
      weeklyGoal: Math.min(500, Math.max(1, Math.round(Number(p.weeklyGoal)) || 1)),
      college: text(p.college),
      headline: text(p.headline),
      summary: text(p.summary),
      skills: p.skills,
      projects: p.projects.filter((x) => x.name.trim()),
      experience: p.experience.filter((x) => x.company.trim() || x.title.trim()),
      education: p.education.filter((x) => x.institution.trim()),
      links,
      resumeUrl: text(p.resumeUrl),
      writingSample: text(p.writingSample),
      publicVisible: p.publicVisible,
    });
    // Everything is saved by now; reading the new pages can still go wrong
    if (Object.keys(links).length) {
      const { errors } = await post<{ errors: string[] }>("/profile/enrich", links).catch((err) => ({ errors: [`We couldn't read your links: ${errorMessage(err)}`] }));
      errors.forEach((x) => toast(x, "bad"));
    }
    if (await reload()) clear(p);
  };
  const save = (e: React.FormEvent) => {
    e.preventDefault();
    void run("save", saveAll, "Profile saved");
  };

  const upload = (file: File) =>
    run(
      "resume",
      async () => {
        // The answer fills this page again, so what was typed so far has to be in it
        if (changed) await saveAll();
        const form = new FormData();
        form.append("file", file);
        const r = await api<{ profile: Profile }>(`/profile/resume${fresh ? "?mode=replace" : ""}`, { method: "POST", body: form });
        await reload();
        return r.profile;
      },
      (r) => `We read ${plural(r.skills.length, "skill")}, ${plural(r.projects.length, "project")} and ${plural(r.experience.length, "job")}. Check them below.`,
    );

  return (
    <Card>
      {/* While the file is read, its skills, projects and jobs are on their way into these boxes */}
      <form onSubmit={save} inert={busy === "resume"} className={cn("divide-y", busy === "resume" && "opacity-60")}>
        <Row title="Resume" description="A PDF. We read your skills, projects and experience from it, and attach it when somebody asks for it.">
          <div className="flex flex-wrap items-center gap-2">
            <label className={cn(buttonVariants({ variant: "outline" }), "cursor-pointer bg-transparent focus-within:ring-[3px] focus-within:ring-ring/25", busy && "pointer-events-none opacity-60")}>
              <Upload /> {busy === "resume" ? "Reading it…" : profile.resumeFileName ? "Upload a new one" : "Upload resume"}
              <input
                type="file"
                accept=".pdf,application/pdf"
                className="sr-only"
                disabled={busy !== null}
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  e.target.value = ""; // so the same file can be picked again
                  if (file) void upload(file);
                }}
              />
            </label>
            {profile.resumeFileName && (
              <>
                <a href={`${API_BASE}/profile/resume.pdf`} target="_blank" rel="noreferrer" className={cn(buttonVariants({ variant: "ghost" }), "max-w-60")}>
                  <FileText /> <span className="truncate">{profile.resumeFileName}</span>
                </a>
                <Button type="button" variant="ghost" onClick={() => setRemoving(true)}>
                  <Trash2 /> Remove
                </Button>
              </>
            )}
          </div>
          {(p.projects.length > 0 || p.experience.length > 0) && <CheckField label="Replace the skills, projects and jobs below with what's in the new file" checked={fresh} onChange={setFresh} />}
        </Row>
        <Row title="About you" description="Every claim in your emails comes from this page. If something here is wrong, it ends up in an email.">
          <div className="grid gap-3 sm:grid-cols-2">
            <Input label="Name" required maxLength={80} value={p.name} onChange={(e) => set({ name: e.target.value })} />
            <Input label="College" value={p.college ?? ""} onChange={(e) => set({ college: e.target.value })} />
            {local && <Input label="Email" type="email" required value={p.email} onChange={(e) => set({ email: e.target.value })} hint="For application forms and tailored resumes" />}
          </div>
          <Input label="Headline" placeholder="Full-stack developer (Next.js, Node.js)" value={p.headline ?? ""} onChange={(e) => set({ headline: e.target.value })} />
          <Textarea label="Summary" rows={3} value={p.summary ?? ""} onChange={(e) => set({ summary: e.target.value })} />
        </Row>
        <Row title="Skills" description="Jobs are scored against these again when you save. Press Enter or comma to add one.">
          <TagInput value={p.skills} onChange={(skills) => set({ skills })} placeholder="Add a skill" />
        </Row>
        <Row title="Experience" description="Newest first.">
          <Items items={p.experience} blank={{ company: "", title: "" }} noun="job" title={(x) => [x.title, x.company].filter(Boolean).join(", ")} sub={span} onChange={(experience) => set({ experience })}>
            {(x, edit) => (
              <>
                <div className="grid gap-3 sm:grid-cols-2">
                  <Input label="Title" value={x.title} onChange={(e) => edit({ title: e.target.value })} />
                  <Input label="Company" value={x.company} onChange={(e) => edit({ company: e.target.value })} />
                  <Input label="From" placeholder="Jan 2024" value={x.start ?? ""} onChange={(e) => edit({ start: e.target.value })} />
                  <Input label="To" placeholder="Present" value={x.end ?? ""} onChange={(e) => edit({ end: e.target.value })} />
                </div>
                <Textarea label="What you did" rows={4} value={x.description ?? ""} onChange={(e) => edit({ description: e.target.value })} />
              </>
            )}
          </Items>
        </Row>
        <Row title="Projects" description="Drafts pick the one that fits the job best.">
          <Items items={p.projects} blank={{ name: "", description: "", technologies: [] }} noun="project" title={(x) => x.name} sub={(x) => x.technologies.slice(0, 6).join(" · ")} onChange={(projects) => set({ projects })}>
            {(x, edit) => (
              <>
                <div className="grid gap-3 sm:grid-cols-2">
                  <Input label="Name" value={x.name} onChange={(e) => edit({ name: e.target.value })} />
                  <Input label="Link" placeholder="https://…" value={x.url ?? ""} onChange={(e) => edit({ url: e.target.value })} />
                </div>
                <Textarea label="What it is" rows={3} value={x.description} onChange={(e) => edit({ description: e.target.value })} />
                <TagInput value={x.technologies} onChange={(technologies) => edit({ technologies })} placeholder="Built with…" />
              </>
            )}
          </Items>
        </Row>
        <Row title="Education">
          <Items items={p.education} blank={{ institution: "" }} noun="degree" title={(x) => x.institution} sub={(x) => [[x.degree, x.field].filter(Boolean).join(", "), span(x)].filter(Boolean).join(" · ")} onChange={(education) => set({ education })}>
            {(x, edit) => (
              <div className="grid gap-3 sm:grid-cols-2">
                <Input label="College or school" value={x.institution} onChange={(e) => edit({ institution: e.target.value })} />
                <Input label="Degree" value={x.degree ?? ""} onChange={(e) => edit({ degree: e.target.value })} />
                <Input label="Field" value={x.field ?? ""} onChange={(e) => edit({ field: e.target.value })} />
                <Input label="Grade" value={x.grade ?? ""} onChange={(e) => edit({ grade: e.target.value })} />
                <Input label="From" value={x.start ?? ""} onChange={(e) => edit({ start: e.target.value })} />
                <Input label="To" value={x.end ?? ""} onChange={(e) => edit({ end: e.target.value })} />
              </div>
            )}
          </Items>
        </Row>
        <Row title="Links" description="When you change one, we read your public GitHub repos or your portfolio for projects worth mentioning.">
          <div className="grid gap-3 sm:grid-cols-3">
            {LINKS.map((k) => (
              <Input key={k} label={{ github: "GitHub", portfolio: "Portfolio", linkedin: "LinkedIn" }[k]} value={p.links[k] ?? ""} onChange={(e) => set({ links: { ...p.links, [k]: e.target.value } })} />
            ))}
          </div>
          <Input label="Resume link for your emails" placeholder="https://…" value={p.resumeUrl ?? ""} onChange={(e) => set({ resumeUrl: e.target.value })} hint={local ? "Where people can see your resume, on Google Drive for example. Left empty, your emails carry no link." : "Left empty, we use your public profile or the uploaded file."} />
        </Row>
        <Row title="Writing sample" description="An email or message you wrote. Drafts copy its tone and sentence length.">
          <Textarea aria-label="Writing sample" rows={5} value={p.writingSample ?? ""} onChange={(e) => set({ writingSample: e.target.value })} />
        </Row>
        <Row title="Weekly goal" description="How many emails you aim to send each week. You see it on your dashboard.">
          <Input type="number" min={1} max={500} aria-label="Weekly goal" value={p.weeklyGoal} onChange={(e) => set({ weeklyGoal: e.target.value })} className="w-24" />
        </Row>
        {!local && <Row title="Public profile" description="A page recruiters can open from your emails. It shows your name, summary, skills, projects, experience, education, links and your resume file, with the contact details that are in it.">
          <SwitchField
            label="Anyone with the link can see it"
            description={
              user.publicSlug &&
              profile.publicVisible && (
                <a className="inline-flex items-center gap-1 text-brand hover:underline" href={`/p/${user.publicSlug}`} target="_blank" rel="noreferrer">
                  /p/{user.publicSlug} <ExternalLink className="size-3" />
                </a>
              )
            }
            checked={p.publicVisible}
            onChange={(publicVisible) => set({ publicVisible })}
          />
        </Row>}
        <div className="sticky bottom-0 flex flex-wrap items-center justify-end gap-3 rounded-b-xl bg-card px-5 py-3">
          {error && (
            <div className="min-w-0 flex-1">
              <ErrorNote>{error}</ErrorNote>
            </div>
          )}
          {changed && busy === null && <p className="text-xs text-warning">Changes not saved</p>}
          <Button type="submit" loading={busy === "save"} disabled={busy !== null}>
            Save profile
          </Button>
        </div>
      </form>
      <ConfirmDialog
        open={removing}
        title="Remove your resume file?"
        confirm="Remove it"
        danger
        busy={busy === "remove"}
        onClose={() => setRemoving(false)}
        onConfirm={() =>
          run(
            "remove",
            async () => {
              await del("/profile/resume");
              await reload();
              setRemoving(false);
            },
            "Resume file removed",
          )
        }
      >
        We can&apos;t attach it to emails or show it on your public profile any more. What we read from it stays on this page.
      </ConfirmDialog>
    </Card>
  );
}
