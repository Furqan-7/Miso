"use client";

import { ArrowRightLeft, Ellipsis, ExternalLink, Plus, SquareArrowOutUpRight, Trash2 } from "lucide-react";
import { LayoutGroup, motion } from "motion/react";
import Link from "next/link";
import { useState } from "react";
import { STAGE_LABEL, type Stage } from "shared";
import { Button, ErrorNote, initials, Input, Loading, PageHeader, Select, timeAgo, useToast } from "@/app/components/common";
import { moved, RemoveDialog, StageIcon, type Move } from "@/app/components/tracker/stage";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/app/components/ui/dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuRadioGroup, DropdownMenuRadioItem, DropdownMenuSeparator, DropdownMenuSub, DropdownMenuSubContent, DropdownMenuSubTrigger, DropdownMenuTrigger } from "@/app/components/ui/dropdown-menu";
import { useAction } from "@/app/hooks/useAction";
import { useApi } from "@/app/hooks/useApi";
import { cn } from "@/app/lib/utils";
import { errorMessage, patch, post } from "@/app/services/api";
import type { Application } from "@/app/types/api";

const EMPTY = { company: "", website: "", roleTitle: "", url: "", appliedVia: "" };

export default function TrackerPage() {
  const toast = useToast();
  const { data, error, reload, setData } = useApi<{ stages: Stage[]; columns: Record<Stage, Application[]> }>("/crm/board");
  const [dragging, setDragging] = useState<string | null>(null);
  const [over, setOver] = useState<Stage | null>(null);
  const [addTo, setAddTo] = useState<Stage | null>(null);
  const [form, setForm] = useState(EMPTY);
  const [removing, setRemoving] = useState<Application | null>(null);
  const adding = useAction();

  // Not one at a time: a prep pack takes a while to write, and other cards can move meanwhile
  const move = async (id: string, to: Stage) => {
    if (!data) return;
    const from = data.stages.find((s) => data.columns[s].some((a) => a.id === id));
    if (!from || from === to) return;
    const card = data.columns[from].find((a) => a.id === id)!;
    setData({ ...data, columns: { ...data.columns, [from]: data.columns[from].filter((a) => a.id !== id), [to]: [{ ...card, stage: to }, ...data.columns[to]] } });
    try {
      const done = await patch<Move>(`/crm/applications/${id}`, { stage: to });
      if (to === "interview" || to === "offer" || done.stopped) toast(moved(to, done));
    } catch (e) {
      toast(errorMessage(e), "bad");
    }
    void reload();
  };

  const add = (e: React.FormEvent) => {
    e.preventDefault();
    void adding.run(
      "add",
      async () => {
        const { application } = await post<{ application: Application }>("/crm/applications", { ...form, stage: addTo, website: form.website || undefined, appliedVia: form.appliedVia || undefined });
        setAddTo(null);
        setForm(EMPTY);
        void reload();
        return application.stage;
      },
      (stage) => (stage === addTo ? "Added to your tracker" : `You already track this one. It's under ${STAGE_LABEL[stage]}`),
    );
  };
  const box = (key: keyof typeof EMPTY) => ({ value: form[key], onChange: (e: React.ChangeEvent<HTMLInputElement>) => setForm({ ...form, [key]: e.target.value }) });

  return (
    <>
      <PageHeader
        title="Tracker"
        subtitle="Drag cards between stages, or use a card's menu. Emails and replies move cards on their own."
        actions={
          <Button onClick={() => setAddTo("emailed")}>
            <Plus /> Log an application
          </Button>
        }
      />
      {error && <ErrorNote>{error}</ErrorNote>}
      {!data && !error && <Loading />}
      {data && (
        <div className="-mx-4 overflow-x-auto px-4 pb-4 md:-mx-8 md:px-8">
          <LayoutGroup>
            <div className="flex min-w-max gap-3">
              {data.stages.map((stage) => (
                <section
                  key={stage}
                  aria-label={STAGE_LABEL[stage]}
                  onDragOver={(e) => {
                    e.preventDefault();
                    setOver(stage);
                  }}
                  onDragLeave={() => setOver(null)}
                  onDrop={(e) => {
                    e.preventDefault();
                    setOver(null);
                    if (dragging) void move(dragging, stage);
                    setDragging(null);
                  }}
                  className={cn("flex w-[272px] shrink-0 flex-col rounded-xl border bg-sidebar transition-colors", over === stage ? "border-brand/60 bg-brand/5" : "border-border")}
                >
                  <header className="flex items-center gap-2 px-3 py-2.5">
                    <StageIcon stage={stage} />
                    <span className="text-[13px] font-medium text-foreground">{STAGE_LABEL[stage]}</span>
                    <span className="text-xs tabular text-subtle-foreground">{data.columns[stage].length}</span>
                    <button onClick={() => setAddTo(stage)} aria-label={`Add to ${STAGE_LABEL[stage]}`} className="ml-auto rounded-md p-1 text-subtle-foreground hover:bg-accent hover:text-foreground">
                      <Plus className="size-3.5" />
                    </button>
                  </header>
                  <div className="flex min-h-28 flex-1 flex-col gap-2 px-2 pb-2">
                    {data.columns[stage].map((a) => (
                      <motion.article
                        key={a.id}
                        layout
                        layoutId={a.id}
                        transition={{ type: "spring", stiffness: 500, damping: 40 }}
                        draggable
                        // Some browsers only start a drag that carries something
                        onDragStartCapture={(e) => e.dataTransfer.setData("text/plain", a.company.name)}
                        onDragStart={() => setDragging(a.id)}
                        onDragEnd={() => setDragging(null)}
                        className={cn("group cursor-grab rounded-lg border bg-card p-3 shadow-sm shadow-black/20 transition-colors hover:border-border-strong active:cursor-grabbing", dragging === a.id && "opacity-40")}
                      >
                        <div className="flex items-start gap-2.5">
                          <span className="flex size-7 shrink-0 items-center justify-center rounded-md border bg-muted text-[10px] font-semibold text-secondary-foreground">{initials(a.company.name)}</span>
                          <Link href={`/tracker/${a.id}`} className="min-w-0 flex-1" draggable={false}>
                            <p className="truncate text-[13px] font-medium text-foreground">{a.company.name}</p>
                            <p className="truncate text-xs text-muted-foreground">{a.job?.title ?? a.roleTitle ?? "General outreach"}</p>
                          </Link>
                          <DropdownMenu>
                            <DropdownMenuTrigger aria-label={`Actions for ${a.company.name}`} className="rounded-md p-0.5 text-subtle-foreground opacity-70 outline-none hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring group-hover:opacity-100">
                              <Ellipsis className="size-4" />
                            </DropdownMenuTrigger>
                            <DropdownMenuContent align="end" className="w-48">
                              <DropdownMenuItem asChild>
                                <Link href={`/tracker/${a.id}`}>
                                  <SquareArrowOutUpRight /> Open
                                </Link>
                              </DropdownMenuItem>
                              {a.job && (
                                <DropdownMenuItem asChild>
                                  <a href={a.job.url} target="_blank" rel="noreferrer">
                                    <ExternalLink /> Job posting
                                  </a>
                                </DropdownMenuItem>
                              )}
                              <DropdownMenuSub>
                                <DropdownMenuSubTrigger>
                                  <ArrowRightLeft className="size-3.5 text-muted-foreground" /> Move to
                                </DropdownMenuSubTrigger>
                                <DropdownMenuSubContent>
                                  <DropdownMenuLabel>Stage</DropdownMenuLabel>
                                  <DropdownMenuRadioGroup value={stage} onValueChange={(v) => void move(a.id, v as Stage)}>
                                    {data.stages.map((s) => (
                                      <DropdownMenuRadioItem key={s} value={s}>
                                        {STAGE_LABEL[s]}
                                      </DropdownMenuRadioItem>
                                    ))}
                                  </DropdownMenuRadioGroup>
                                </DropdownMenuSubContent>
                              </DropdownMenuSub>
                              <DropdownMenuSeparator />
                              <DropdownMenuItem onSelect={() => setRemoving(a)}>
                                <Trash2 /> Remove
                              </DropdownMenuItem>
                            </DropdownMenuContent>
                          </DropdownMenu>
                        </div>
                        <div className="mt-3 flex items-center justify-between gap-2 text-[11px] text-subtle-foreground">
                          <span className="truncate">{a.job?.closedAt ? <span className="text-warning">Job closed</span> : a.contact ? a.contact.name : a.appliedAt ? "Applied by you" : "No contact yet"}</span>
                          <span className="shrink-0">{timeAgo(a.updatedAt)}</span>
                        </div>
                      </motion.article>
                    ))}
                    {data.columns[stage].length === 0 && <p className="rounded-lg border border-dashed px-3 py-6 text-center text-[11px] text-subtle-foreground">Drop a card here</p>}
                  </div>
                </section>
              ))}
            </div>
          </LayoutGroup>
        </div>
      )}

      {removing && (
        <RemoveDialog
          id={removing.id}
          company={removing.company.name}
          onClose={() => setRemoving(null)}
          onRemoved={() => {
            setRemoving(null);
            void reload();
          }}
        />
      )}

      <Dialog open={addTo !== null} onOpenChange={(o) => !o && setAddTo(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Log an application</DialogTitle>
            <DialogDescription>For jobs you applied to yourself: company site, LinkedIn Easy Apply, a referral…</DialogDescription>
          </DialogHeader>
          <form onSubmit={add} className="grid gap-3 sm:grid-cols-2">
            <Input label="Company" required {...box("company")} />
            <Input label="Role" {...box("roleTitle")} />
            <Input label="Company website" placeholder="acme.com" {...box("website")} />
            <Input label="Job link" inputMode="url" {...box("url")} />
            <Input label="Applied via" placeholder="LinkedIn Easy Apply, referral…" {...box("appliedVia")} />
            <Select label="Stage" value={addTo ?? "emailed"} onChange={(e) => setAddTo(e.target.value as Stage)}>
              {Object.entries(STAGE_LABEL).map(([k, v]) => (
                <option key={k} value={k}>
                  {v}
                </option>
              ))}
            </Select>
            {adding.error && (
              <div className="sm:col-span-2">
                <ErrorNote>{adding.error}</ErrorNote>
              </div>
            )}
            <DialogFooter className="sm:col-span-2">
              <Button type="submit" loading={adding.busy !== null}>
                Add
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </>
  );
}
