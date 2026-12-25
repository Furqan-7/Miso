"use client";

import { ArrowLeft, ArrowRightLeft, BellRing, Building2, CalendarClock, CircleCheck, CircleSlash, Clock, ExternalLink, FileText, Hammer, Inbox, Mail, MailX, MessageSquare, NotebookPen, Plane, Plus, RefreshCw, Send, Sparkles, StickyNote, Trash2, Trophy } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { STAGE_LABEL, STAGES, type ReplyCategory, type Stage } from "shared";
import { use, useState, type ReactNode } from "react";
import { CATEGORY, CategoryBadge } from "@/app/components/inbox/CategoryBadge";
import { Badge, Button, Card, CardHeader, CheckField, dateTime, ErrorNote, initials, Loading, sentence, StatusPill, Tabs, timeAgo } from "@/app/components/common";
import { EmailText } from "@/app/components/outreach/EmailText";
import { MessageStatus, whenSent } from "@/app/components/outreach/MessageList";
import { moved, RemoveDialog, STAGE_TONE, type Move } from "@/app/components/tracker/stage";
import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from "@/app/components/ui/accordion";
import { buttonVariants } from "@/app/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuLabel, DropdownMenuRadioGroup, DropdownMenuRadioItem, DropdownMenuTrigger } from "@/app/components/ui/dropdown-menu";
import { Input as UIInput } from "@/app/components/ui/input";
import { Button as UIButton } from "@/app/components/ui/button";
import { useAction } from "@/app/hooks/useAction";
import { useApi } from "@/app/hooks/useApi";
import { cn } from "@/app/lib/utils";
import { patch, post } from "@/app/services/api";
import type { EmailBody, Message } from "@/app/types/api";

interface Detail {
  application: { id: string; stage: Stage; roleTitle: string | null; source: string; appliedVia: string | null; createdAt: string };
  company: { id: string; name: string; domain: string | null };
  job: { id: string; title: string; url: string } | null;
  contact: { id: string; name: string; title: string | null; email: string | null } | null;
  events: { id: string; type: string; payload: Record<string, unknown>; createdAt: string }[];
  messages: (Message & EmailBody)[];
  replies: (EmailBody & { id: string; category: ReplyCategory; receivedAt: string; suggestedReply: string | null; handled: boolean })[];
  reminders: { id: string; text: string; dueAt: string; done: boolean }[];
  prep: { content: { companyBrief: string; likelyQuestions: { question: string; why: string; category: string }[]; yourStories: { prompt: string; story: string; project?: string }[]; questionsToAsk: string[]; negotiation: string[]; checklist: string[] }; createdAt: string } | null;
}

const isLink = (u: unknown): u is string => typeof u === "string" && /^https?:/i.test(u);
const stage = (s: unknown) => STAGE_LABEL[s as Stage] ?? String(s);

const EVENT: Record<string, { icon: typeof Mail; tone: string; text: (p: Record<string, unknown>) => string }> = {
  created: { icon: Plus, tone: "text-muted-foreground", text: () => "Added to your tracker" },
  stage_changed: { icon: ArrowRightLeft, tone: "text-violet", text: (p) => `Moved ${stage(p.from)} → ${stage(p.to)}${p.reason ? ` (${p.reason})` : ""}` },
  email_sent: { icon: Send, tone: "text-brand", text: (p) => `${p.kind === "reply" ? "You answered" : Number(p.step) > 0 ? `Follow-up ${p.step} sent` : "Email sent"}: “${p.subject}”` },
  draft_created: { icon: NotebookPen, tone: "text-muted-foreground", text: () => "Draft written" },
  reply: { icon: Inbox, tone: "text-success", text: (p) => `They replied (${(CATEGORY[p.category as ReplyCategory] ?? CATEGORY.other).label.toLowerCase()})${p.summary ? `: ${p.summary}` : ""}` },
  note: { icon: StickyNote, tone: "text-warning", text: (p) => String(p.text) },
  reminder: { icon: BellRing, tone: "text-warning", text: (p) => `Reminder set for ${dateTime(p.dueAt as string)}: ${p.text}` },
  sequence_stopped: { icon: CircleSlash, tone: "text-muted-foreground", text: (p) => `Waiting emails stopped. ${sentence(p.reason)}` },
  bounced: { icon: MailX, tone: "text-destructive", text: (p) => (p.kind === "blocked" ? `Their mail server refused the email to ${p.to}` : `The email to ${p.to} came back`) },
  delivery_delayed: { icon: Clock, tone: "text-muted-foreground", text: (p) => `The email to ${p.to} is delayed. Their mail server keeps trying` },
  out_of_office: { icon: Plane, tone: "text-muted-foreground", text: () => "Out-of-office reply. Follow-ups wait until they're back" },
  manual_apply: { icon: CircleCheck, tone: "text-success", text: (p) => `You applied${p.via ? ` via ${p.via}` : ""}` },
  job_link: { icon: ExternalLink, tone: "text-muted-foreground", text: () => "You saved the link to the job" },
  interview_scheduled: { icon: CalendarClock, tone: "text-warning", text: (p) => (p.at ? `Interview on ${dateTime(p.at as string)}` : "Interview booked") },
  linkedin_note_generated: { icon: StickyNote, tone: "text-brand", text: () => "LinkedIn note written" },
  linkedin_dm_generated: { icon: MessageSquare, tone: "text-brand", text: () => "LinkedIn message written" },
  cover_letter_generated: { icon: FileText, tone: "text-brand", text: () => "Cover letter written" },
};

/** Local "YYYY-MM-DDTHH:mm" for <input type="datetime-local">. */
const localInput = (d: Date) => new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
const preset = (days: number, hour = 9) => {
  const d = new Date();
  d.setDate(d.getDate() + days);
  d.setHours(hour, 0, 0, 0);
  return localInput(d);
};

/** What's ticked off on the checklist, kept in this browser. */
function useTicks(key: string) {
  const [ticks, setTicks] = useState<string[]>(() => {
    try {
      return JSON.parse(localStorage.getItem(key) ?? "[]") as string[];
    } catch {
      return []; // storage blocked, or not in a browser yet
    }
  });
  const tick = (item: string, on: boolean) => {
    const next = on ? [...ticks, item] : ticks.filter((t) => t !== item);
    setTicks(next);
    try {
      localStorage.setItem(key, JSON.stringify(next));
    } catch {
      /* storage blocked */
    }
  };
  return { ticks, tick };
}

const OPEN_STATUSES = ["draft", "planned", "pending_approval", "held", "failed", "scheduled"];

function Section({ title, children, className }: { title: string; children: ReactNode; className?: string }) {
  return (
    <Card className={cn("p-4", className)}>
      <p className="text-[13px] font-semibold text-foreground">{title}</p>
      <div className="mt-2.5">{children}</div>
    </Card>
  );
}

export default function ApplicationDetail({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const router = useRouter();
  const { data, error, reload } = useApi<Detail>(`/crm/applications/${id}`);
  const [tab, setTab] = useState<"timeline" | "emails" | "prep">("timeline");
  const [note, setNote] = useState("");
  const [rem, setRem] = useState({ text: "", dueAt: "" });
  const [removing, setRemoving] = useState(false);
  const { ticks, tick } = useTicks(`miso:prep:${id}`);
  const { busy, run } = useAction({ toastErrors: true });
  if (!data) return error ? <ErrorNote>{error}</ErrorNote> : <Loading />;
  const { application: app, company, job, contact, events, messages, replies, reminders, prep } = data;

  const act = <T,>(what: string, fn: () => Promise<T>, ok: string | ((r: T) => string)) =>
    run(
      what,
      async () => {
        const r = await fn();
        await reload();
        return r;
      },
      ok,
    );
  const moveTo = (to: Stage) => act("stage", () => patch<Move>(`/crm/applications/${id}`, { stage: to }), (r) => moved(to, r));

  const thread = [...messages.map((m) => ({ kind: "out" as const, at: m.sentAt ?? m.scheduledAt ?? m.createdAt, m })), ...replies.map((r) => ({ kind: "in" as const, at: r.receivedAt, r }))].sort((a, b) => new Date(a.at).getTime() - new Date(b.at).getTime());
  const outline = cn(buttonVariants({ variant: "outline" }), "bg-transparent");
  // The link typed in with an application the user logged themselves, when it's not a job we know
  const posting = job?.url ?? events.map((e) => e.payload.url).find(isLink);

  return (
    <>
      <Link href="/tracker" className="mb-3 inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground">
        <ArrowLeft className="size-3.5" /> Tracker
      </Link>
      <div className="mb-5 flex flex-col gap-4 md:flex-row md:items-end md:justify-between">
        <div className="flex items-center gap-3.5">
          <span className="flex size-12 shrink-0 items-center justify-center rounded-xl border bg-gradient-to-br from-muted to-card text-sm font-semibold text-foreground">{initials(company.name)}</span>
          <div className="min-w-0">
            <h1 className="display flex flex-wrap items-center gap-2.5 text-[22px] text-foreground">
              {company.name}
              <StatusPill tone={STAGE_TONE[app.stage]}>{STAGE_LABEL[app.stage]}</StatusPill>
            </h1>
            <p className="mt-0.5 truncate text-[13px] text-muted-foreground">
              {job ? (
                <Link className="text-secondary-foreground hover:underline" href={`/jobs/${job.id}`}>
                  {job.title}
                </Link>
              ) : (
                (app.roleTitle ?? "General outreach")
              )}
              {contact ? ` · ${contact.name}${contact.title ? `, ${contact.title}` : ""}` : ""} · added {timeAgo(app.createdAt)}
            </p>
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <UIButton variant="outline" className="bg-transparent" disabled={busy === "stage"}>
                <ArrowRightLeft /> Move to
              </UIButton>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-44">
              <DropdownMenuLabel>Stage</DropdownMenuLabel>
              <DropdownMenuRadioGroup value={app.stage} onValueChange={(v) => void moveTo(v as Stage)}>
                {STAGES.map((s) => (
                  <DropdownMenuRadioItem key={s} value={s}>
                    {STAGE_LABEL[s]}
                  </DropdownMenuRadioItem>
                ))}
              </DropdownMenuRadioGroup>
            </DropdownMenuContent>
          </DropdownMenu>
          {posting && (
            <a href={posting} target="_blank" rel="noreferrer" className={outline}>
              <ExternalLink /> Job posting
            </a>
          )}
          <Link href={`/companies/${company.id}`} className={outline}>
            <Building2 /> Company
          </Link>
          {app.stage !== "offer" && (
            <Button loading={busy === "stage"} onClick={() => moveTo("offer")}>
              <Trophy /> Got an offer
            </Button>
          )}
          <Button variant="ghost" aria-label="Remove from tracker" title="Remove from tracker" onClick={() => setRemoving(true)}>
            <Trash2 />
          </Button>
        </div>
      </div>

      <Tabs
        value={tab}
        onChange={setTab}
        tabs={[
          { id: "timeline", label: "Timeline", count: events.length },
          { id: "emails", label: "Emails & replies", count: messages.length + replies.length },
          { id: "prep", label: "Interview prep" },
        ]}
      />
      <div className="mt-4 grid gap-4 lg:grid-cols-[1fr_320px]">
        <div className="min-w-0">
          {tab === "timeline" && (
            <Card className="overflow-hidden">
              <form
                className="flex gap-2 border-b p-3"
                onSubmit={(e) => {
                  e.preventDefault();
                  if (note.trim()) void act("note", async () => { await post(`/crm/applications/${id}/notes`, { text: note }); setNote(""); }, "Note added");
                }}
              >
                <UIInput aria-label="Add a note" placeholder="Add a note…" value={note} onChange={(e) => setNote(e.target.value)} />
                <Button type="submit" loading={busy === "note"} disabled={!note.trim()}>
                  Add
                </Button>
              </form>
              <ol className="px-4 py-3">
                {events.map((e, i) => {
                  const ev = EVENT[e.type] ?? { icon: Sparkles, tone: "text-muted-foreground", text: () => e.type.replace(/_/g, " ") };
                  return (
                    <li key={e.id} className="relative flex gap-3 pb-4 last:pb-1">
                      {i < events.length - 1 && <span className="absolute bottom-0 left-[13px] top-7 w-px bg-border" aria-hidden />}
                      <span className="relative flex size-7 shrink-0 items-center justify-center rounded-full border bg-card">
                        <ev.icon className={cn("size-3.5", ev.tone)} />
                      </span>
                      <div className="min-w-0 flex-1 pt-1">
                        <p className={cn("text-[13px]", e.type === "note" ? "prose-plain rounded-lg border bg-muted/40 px-3 py-2 text-foreground" : "text-secondary-foreground")}>{ev.text(e.payload)}</p>
                        {isLink(e.payload.link) && (
                          <a href={e.payload.link} target="_blank" rel="noreferrer" className="mt-0.5 inline-flex items-center gap-1 text-xs text-foreground hover:underline">
                            Open the meeting link <ExternalLink className="size-3" />
                          </a>
                        )}
                        <p className="mt-0.5 text-[11px] text-subtle-foreground" title={new Date(e.createdAt).toLocaleString()}>
                          {new Date(e.createdAt).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })}
                        </p>
                      </div>
                    </li>
                  );
                })}
              </ol>
            </Card>
          )}

          {tab === "emails" && (
            <div className="space-y-3">
              {thread.map((x) =>
                x.kind === "out" ? (
                  <Card key={x.m.id} className="mr-6 p-4 sm:mr-16">
                    <div className="flex items-center justify-between gap-2">
                      <p className="flex min-w-0 items-center gap-2 text-[13px] font-medium text-foreground">
                        <Mail className="size-3.5 shrink-0 text-brand" /> <span className="truncate">{x.m.subject || "Not written yet"}</span>
                      </p>
                      <MessageStatus status={x.m.status} />
                    </div>
                    <p className="mt-0.5 text-[11px] text-subtle-foreground">
                      You → {x.m.toEmail} · {x.m.kind === "reply" ? "your answer" : x.m.step === 0 ? "first email" : `follow-up ${x.m.step}`}
                      {whenSent(x.m) && ` · ${whenSent(x.m)}`}
                      {x.m.openedAt && !x.m.repliedAt ? " · opened" : ""}
                    </p>
                    {(x.m.holdReasons[0] || x.m.error) && <p className={cn("mt-2 text-xs", x.m.status === "cancelled" ? "text-subtle-foreground" : "text-destructive")}>{x.m.holdReasons[0]?.message ?? x.m.error}</p>}
                    {(x.m.body || x.m.textNote) && <EmailText email={x.m} className="mt-2.5 text-[13px] leading-relaxed text-secondary-foreground" />}
                    {OPEN_STATUSES.includes(x.m.status) && (
                      <Link href={`/outreach?message=${x.m.id}`} className="mt-3 inline-block text-xs text-foreground underline-offset-4 hover:underline">
                        {x.m.status === "planned" || x.m.status === "scheduled" ? "Open in Outreach" : "Review it in Outreach"}
                      </Link>
                    )}
                  </Card>
                ) : (
                  <Card key={x.r.id} className="ml-6 border-success/25 bg-success/[0.04] p-4 sm:ml-16">
                    <div className="flex items-center justify-between gap-2">
                      <p className="flex items-center gap-2 text-[13px] font-medium text-foreground">
                        <Inbox className="size-3.5 text-success" /> Reply{contact ? ` from ${contact.name}` : ""}
                      </p>
                      <CategoryBadge category={x.r.category} />
                    </div>
                    <p className="mt-0.5 text-[11px] text-subtle-foreground">{timeAgo(x.at)}</p>
                    <EmailText email={x.r} className="mt-2.5 text-[13px] leading-relaxed text-secondary-foreground" />
                  </Card>
                ),
              )}
              {thread.length === 0 && <Card className="p-8 text-center text-xs text-muted-foreground">No emails yet.</Card>}
            </div>
          )}

          {tab === "prep" &&
            (prep ? (
              <div className="space-y-3">
                <Section title="Company brief">
                  <p className="text-[13px] leading-relaxed text-secondary-foreground">{prep.content.companyBrief}</p>
                </Section>
                <Card className="overflow-hidden">
                  <CardHeader title="Likely questions" subtitle="Open one to see why they'll probably ask it" />
                  <Accordion type="multiple" className="px-4">
                    {prep.content.likelyQuestions.map((q) => (
                      <AccordionItem key={q.question} value={q.question}>
                        <AccordionTrigger className="py-3 text-[13px]">
                          <span className="flex items-start gap-2">
                            <Badge className="mt-px shrink-0">{q.category}</Badge>
                            {q.question}
                          </span>
                        </AccordionTrigger>
                        <AccordionContent className="pb-3 text-xs">{q.why}</AccordionContent>
                      </AccordionItem>
                    ))}
                  </Accordion>
                </Card>
                <Card className="overflow-hidden">
                  <CardHeader title="Your stories" subtitle="STAR answers from your real projects" />
                  <ul className="divide-y">
                    {prep.content.yourStories.map((s) => (
                      <li key={s.prompt} className="px-4 py-3">
                        <p className="text-[13px] font-medium text-foreground">
                          {s.prompt}
                          {s.project && <span className="font-normal text-subtle-foreground"> · {s.project}</span>}
                        </p>
                        <p className="mt-1 text-xs leading-relaxed text-muted-foreground">{s.story}</p>
                      </li>
                    ))}
                  </ul>
                </Card>
                <div className="grid gap-3 md:grid-cols-2">
                  <Section title="Questions to ask them">
                    <ul className="space-y-1.5 text-xs text-secondary-foreground">
                      {prep.content.questionsToAsk.map((q) => (
                        <li key={q} className="flex gap-2">
                          <MessageSquare className="mt-px size-3 shrink-0 text-subtle-foreground" />
                          {q}
                        </li>
                      ))}
                    </ul>
                  </Section>
                  <Section title="Negotiation">
                    <ul className="space-y-1.5 text-xs text-secondary-foreground">
                      {prep.content.negotiation.map((q) => (
                        <li key={q} className="flex gap-2">
                          <Hammer className="mt-px size-3 shrink-0 text-subtle-foreground" />
                          {q}
                        </li>
                      ))}
                    </ul>
                  </Section>
                </div>
                <Section title={`Checklist · ${prep.content.checklist.filter((q) => ticks.includes(q)).length}/${prep.content.checklist.length}`}>
                  <div className="space-y-2">
                    {prep.content.checklist.map((q) => (
                      <CheckField key={q} label={<span className={cn(ticks.includes(q) && "text-subtle-foreground line-through")}>{q}</span>} checked={ticks.includes(q)} onChange={(v) => tick(q, v)} />
                    ))}
                  </div>
                </Section>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-[11px] text-subtle-foreground">Want to rehearse out loud? Use these questions in a mock-interview tool.</p>
                  <Button variant="secondary" size="sm" loading={busy === "prep"} onClick={() => act("prep", () => post(`/crm/applications/${id}/prep`), "Prep pack rebuilt")}>
                    <RefreshCw /> Rebuild prep pack
                  </Button>
                </div>
              </div>
            ) : (
              <Card className="flex flex-col items-center p-8 text-center">
                <span className="flex size-10 items-center justify-center rounded-full border bg-muted">
                  <Sparkles className="size-4 text-violet" />
                </span>
                <p className="mt-3 text-[13px] font-medium text-foreground">No prep pack yet</p>
                <p className="mt-1 max-w-sm text-xs text-muted-foreground">It&apos;s built automatically when this moves to Interview, or you can build one now.</p>
                <Button className="mt-4" loading={busy === "prep"} onClick={() => act("prep", () => post(`/crm/applications/${id}/prep`), "Prep pack ready")}>
                  Build prep pack
                </Button>
              </Card>
            ))}
        </div>

        <aside className="space-y-4">
          <Card className="overflow-hidden">
            <CardHeader title="Reminders" subtitle={reminders.filter((r) => !r.done).length ? `${reminders.filter((r) => !r.done).length} open` : undefined} />
            {reminders.length > 0 && (
              <ul className="divide-y">
                {reminders.map((r) => (
                  <li key={r.id} className="flex items-center gap-2 px-4 py-2.5">
                    <CheckField label={<span className={cn("text-xs", r.done && "text-subtle-foreground line-through")}>{r.text}</span>} checked={r.done} onChange={(v) => act("rem", () => patch(`/crm/reminders/${r.id}`, { done: v }), v ? "Done" : "Reopened")} />
                    <span className={cn("ml-auto shrink-0 text-[11px]", !r.done && new Date(r.dueAt) < new Date() ? "text-warning" : "text-subtle-foreground")}>{timeAgo(r.dueAt)}</span>
                  </li>
                ))}
              </ul>
            )}
            <form
              className="space-y-2.5 border-t p-4"
              onSubmit={(e) => {
                e.preventDefault();
                void act("addrem", async () => { await post("/crm/reminders", { text: rem.text, dueAt: new Date(rem.dueAt).toISOString(), applicationId: id }); setRem({ text: "", dueAt: "" }); }, "Reminder set");
              }}
            >
              <UIInput aria-label="Reminder" placeholder="Follow up with recruiter" required value={rem.text} onChange={(e) => setRem({ ...rem, text: e.target.value })} />
              <div className="flex flex-wrap gap-1.5">
                {(
                  [
                    ["Tomorrow", preset(1)],
                    ["In 3 days", preset(3)],
                    ["Next week", preset(7)],
                  ] as const
                ).map(([l, v]) => (
                  <button key={l} type="button" onClick={() => setRem({ ...rem, dueAt: v })} className={cn("rounded-md border px-2 py-1 text-[11px] text-muted-foreground transition-colors hover:border-border-strong hover:text-foreground", rem.dueAt === v && "border-foreground/40 bg-accent text-foreground")}>
                    {l}
                  </button>
                ))}
              </div>
              <UIInput aria-label="When" type="datetime-local" required value={rem.dueAt} onChange={(e) => setRem({ ...rem, dueAt: e.target.value })} className="[color-scheme:dark]" />
              <Button type="submit" size="sm" className="w-full" loading={busy === "addrem"}>
                <BellRing /> Add reminder
              </Button>
            </form>
          </Card>
          {replies[0]?.suggestedReply && !replies[0].handled && (
            <Card className="p-4">
              <p className="text-[13px] font-semibold text-foreground">Suggested next reply</p>
              <p className="prose-plain mt-2 line-clamp-6 rounded-lg border bg-muted/40 p-3 text-xs leading-relaxed text-secondary-foreground">{replies[0].suggestedReply}</p>
              <Link href={`/inbox?reply=${replies[0].id}`} className={cn(outline, "mt-3 w-full")}>
                <Inbox /> Reply from inbox
              </Link>
            </Card>
          )}
        </aside>
      </div>
      {removing && <RemoveDialog id={id} company={company.name} onClose={() => setRemoving(false)} onRemoved={() => router.push("/tracker")} />}
    </>
  );
}
