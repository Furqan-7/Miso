"use client";

import { Bookmark, BookmarkCheck, CircleCheck, Ellipsis, EyeOff, ExternalLink, Globe, Plus, Search } from "lucide-react";
import { useState } from "react";
import { Badge, Button, Card, Empty, ErrorNote, Input, Loading, PageHeader, plural, Select, SwitchField, Textarea } from "@/app/components/common";
import { JobCard, SOURCE_LABEL } from "@/app/components/jobs/JobCard";
import { Button as UIButton } from "@/app/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/app/components/ui/dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/app/components/ui/dropdown-menu";
import { Input as UIInput } from "@/app/components/ui/input";
import { useAction } from "@/app/hooks/useAction";
import { useApi } from "@/app/hooks/useApi";
import { useDebounced } from "@/app/hooks/useDebounced";
import { post } from "@/app/services/api";
import type { HiddenJobs, Job, Match } from "@/app/types/api";

const PAGE = 50;
const HIDDEN: { key: keyof HiddenJobs; param: string; text: (n: number) => string }[] = [
  { key: "ineligible", param: "includeIneligible", text: (n) => `${n.toLocaleString("en-US")} you can't apply for` },
  { key: "scams", param: "includeScams", text: (n) => (n === 1 ? "1 that looks like a scam" : `${n.toLocaleString("en-US")} that look like scams`) },
  { key: "closed", param: "includeClosed", text: (n) => `${n.toLocaleString("en-US")} already closed` },
];
const EMPTY_JOB = { title: "", company: "", url: "", description: "", location: "" };

export default function JobsPage() {
  const [q, setQ] = useState("");
  const [filters, setFilters] = useState({ minScore: "", source: "", remote: "" });
  const [shown, setShown] = useState<string[]>([]);
  const [page, setPage] = useState(1);
  const search = useDebounced(q);
  const params = new URLSearchParams(Object.entries({ q: search.trim(), ...filters, page: page > 1 ? String(page) : "" }).filter(([, v]) => v));
  for (const p of shown) params.set(p, "true");
  const jobs = useApi<{ items: Job[]; hidden: HiddenJobs }>(`/jobs?${params}`);
  const act = useAction({ toastErrors: true });
  const form = useAction();
  const [panel, setPanel] = useState<"none" | "add" | "track">("none");
  const [draft, setDraft] = useState(EMPTY_JOB);
  const [careers, setCareers] = useState({ url: "", companyName: "" });

  const filter = (patch: Partial<typeof filters>) => {
    setFilters({ ...filters, ...patch });
    setPage(1);
  };
  const open = (p: typeof panel) => {
    form.setError(null);
    setPanel(p);
  };
  const setStatus = (job: Job, status: Match["status"]) =>
    act.run(job.id, () => post(`/jobs/${job.id}/status`, { status }), { new: "Not saved any more. It's still in your tracker", dismissed: "Hidden from your list", saved: "Saved to your tracker", applied: "Logged as applied" }[status]).then(jobs.reload);

  const addJob = async (e: React.FormEvent) => {
    e.preventDefault();
    const done = await form.run("add", () => post("/jobs/import", { ...draft, source: "manual", location: draft.location || undefined }), "Job added and scored");
    if (!done) return;
    setDraft(EMPTY_JOB);
    setPanel("none");
    void jobs.reload();
  };
  const track = async (e: React.FormEvent) => {
    e.preventDefault();
    const done = await form.run(
      "track",
      () => post<{ company: { name: string }; ats: { type: string } | null; imported: number; error?: string }>("/jobs/track-careers-page", { url: careers.url, companyName: careers.companyName || undefined }),
      (r) => (r.ats ? `Watching ${r.company.name} on ${SOURCE_LABEL[r.ats.type] ?? r.ats.type}. ${r.error ? "Their page didn't answer just now; we'll try again." : `${plural(r.imported, "new job")} so far.`}` : `Saved for ${r.company.name}. This isn't a hiring page we can read jobs from, so look at it yourself now and then.`),
    );
    if (!done) return;
    setCareers({ url: "", companyName: "" });
    setPanel("none");
    void jobs.reload();
  };

  const items = jobs.data?.items ?? [];
  const hidden = HIDDEN.filter((h) => jobs.data?.hidden[h.key] && !shown.includes(h.param));
  return (
    <>
      <PageHeader
        title="Jobs"
        subtitle="Every role we found, scored against your profile. The same job on several boards is merged into one."
        actions={
          <>
            <Button variant="secondary" onClick={() => open("track")}>
              <Globe /> Track a careers page
            </Button>
            <Button onClick={() => open("add")}>
              <Plus /> Add a job
            </Button>
          </>
        }
      />

      <Card className="overflow-hidden">
        <div className="flex flex-col gap-2 border-b p-3 md:flex-row md:items-center">
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-subtle-foreground" />
            <UIInput
              placeholder="Search title, company, place, skill…"
              value={q}
              onChange={(e) => {
                setQ(e.target.value);
                setPage(1);
              }}
              aria-label="Search jobs"
              className="pl-8"
            />
          </div>
          <div className="grid grid-cols-2 gap-2 md:flex md:w-auto">
            <Select value={filters.minScore} onChange={(e) => filter({ minScore: e.target.value })} aria-label="Minimum score" className="md:w-36">
              <option value="">Any score</option>
              <option value="50">Score 50+</option>
              <option value="70">Score 70+</option>
              <option value="85">Score 85+</option>
            </Select>
            <Select value={filters.source} onChange={(e) => filter({ source: e.target.value })} aria-label="Source" className="md:w-44">
              <option value="">All sources</option>
              {Object.entries(SOURCE_LABEL).map(([k, v]) => (
                <option key={k} value={k}>
                  {v}
                </option>
              ))}
            </Select>
          </div>
          <div className="md:pl-2">
            <SwitchField label="Remote only" checked={Boolean(filters.remote)} onChange={(on) => filter({ remote: on ? "true" : "" })} />
          </div>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 border-b px-4 py-2 text-[11px] text-subtle-foreground">
          <span>
            {jobs.data ? (items.length === PAGE || page > 1 ? `Page ${page}` : plural(items.length, "job")) : "Loading…"}
            {hidden.map((h) => (
              <span key={h.key}>
                {" "}
                · Hiding {h.text(jobs.data!.hidden[h.key])}.{" "}
                <button className="text-secondary-foreground underline-offset-2 hover:underline" onClick={() => setShown([...shown, h.param])}>
                  Show them
                </button>
              </span>
            ))}
            {shown.length > 0 && (
              <>
                {" "}
                ·{" "}
                <button className="text-secondary-foreground underline-offset-2 hover:underline" onClick={() => setShown([])}>
                  Hide them again
                </button>
              </>
            )}
          </span>
          <span>Best match first</span>
        </div>
        {jobs.error && !jobs.data ? (
          <div className="p-4">
            <ErrorNote>{jobs.error}</ErrorNote>
          </div>
        ) : !jobs.data ? (
          <Loading />
        ) : items.length ? (
          <div className="divide-y">
            {items.map((j) => {
              const saved = j.match?.status === "saved";
              const applied = j.match?.status === "applied";
              return (
                <JobCard
                  key={j.id}
                  job={j}
                  actions={
                    <>
                      {applied ? (
                        <Badge tone="ok" className="my-1.5">
                          Applied
                        </Badge>
                      ) : (
                        <UIButton size="sm" variant={saved ? "secondary" : "outline"} className="bg-transparent" disabled={act.busy !== null} onClick={() => setStatus(j, saved ? "new" : "saved")}>
                          {saved ? <BookmarkCheck /> : <Bookmark />}
                          {saved ? "Saved" : "Save"}
                        </UIButton>
                      )}
                      <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                          <UIButton size="icon-sm" variant="ghost" aria-label={`More actions for ${j.title}`}>
                            <Ellipsis />
                          </UIButton>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end">
                          {!applied && (
                            <DropdownMenuItem onSelect={() => setStatus(j, "applied")}>
                              <CircleCheck /> I applied
                            </DropdownMenuItem>
                          )}
                          <DropdownMenuItem asChild>
                            <a href={j.url} target="_blank" rel="noreferrer">
                              <ExternalLink /> Open posting
                            </a>
                          </DropdownMenuItem>
                          <DropdownMenuSeparator />
                          <DropdownMenuItem onSelect={() => setStatus(j, "dismissed")}>
                            <EyeOff /> Hide
                          </DropdownMenuItem>
                        </DropdownMenuContent>
                      </DropdownMenu>
                    </>
                  }
                />
              );
            })}
          </div>
        ) : (
          <Empty icon={<Search className="size-4" />} title={page > 1 ? "That's all of them" : "No jobs match these filters"} body={page > 1 ? undefined : "Try a lower score or fewer filters. Miso looks for new jobs every 6 hours."} />
        )}
        {(page > 1 || items.length === PAGE) && (
          <div className="flex items-center justify-between border-t px-4 py-2.5">
            <Button size="sm" variant="ghost" disabled={page === 1} onClick={() => setPage(page - 1)}>
              Previous
            </Button>
            <Button size="sm" variant="ghost" disabled={items.length < PAGE} onClick={() => setPage(page + 1)}>
              Next
            </Button>
          </div>
        )}
      </Card>

      <Dialog open={panel === "add"} onOpenChange={(o) => open(o ? "add" : "none")}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Add a job you found</DialogTitle>
            <DialogDescription>From LinkedIn, Wellfound, a referral… We&apos;ll score it and track it.</DialogDescription>
          </DialogHeader>
          <form onSubmit={addJob} className="grid gap-3 sm:grid-cols-2">
            <Input label="Job title" required value={draft.title} onChange={(e) => setDraft({ ...draft, title: e.target.value })} />
            <Input label="Company" required value={draft.company} onChange={(e) => setDraft({ ...draft, company: e.target.value })} />
            <Input label="Link" inputMode="url" required value={draft.url} onChange={(e) => setDraft({ ...draft, url: e.target.value })} />
            <Input label="Location" value={draft.location} onChange={(e) => setDraft({ ...draft, location: e.target.value })} />
            <div className="sm:col-span-2">
              <Textarea label="Description" hint="Paste the whole post: the score, your tailored resume and your emails rest on it." rows={4} value={draft.description} onChange={(e) => setDraft({ ...draft, description: e.target.value })} />
            </div>
            {form.error && (
              <div className="sm:col-span-2">
                <ErrorNote>{form.error}</ErrorNote>
              </div>
            )}
            <DialogFooter className="sm:col-span-2">
              <Button type="submit" loading={form.busy === "add"}>
                Add job
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <Dialog open={panel === "track"} onOpenChange={(o) => open(o ? "track" : "none")}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Track a company&apos;s careers page</DialogTitle>
            <DialogDescription>We read Greenhouse, Lever, Ashby and Workable pages, and look again every time Miso searches for jobs.</DialogDescription>
          </DialogHeader>
          <form onSubmit={track} className="grid gap-3">
            <Input label="Careers page URL" inputMode="url" required placeholder="jobs.ashbyhq.com/company" value={careers.url} onChange={(e) => setCareers({ ...careers, url: e.target.value })} />
            <Input label="Company name" value={careers.companyName} onChange={(e) => setCareers({ ...careers, companyName: e.target.value })} />
            {form.error && <ErrorNote>{form.error}</ErrorNote>}
            <DialogFooter>
              <Button type="submit" loading={form.busy === "track"}>
                Track
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </>
  );
}
