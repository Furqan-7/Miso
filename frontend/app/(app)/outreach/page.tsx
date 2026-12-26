"use client";

import { CheckCheck, FileText, MessageSquare, PauseCircle, Search, Send, StickyNote } from "lucide-react";
import { useSearchParams } from "next/navigation";
import { Suspense, useState } from "react";
import { MessageEditor, saveUnsaved } from "@/app/components/outreach/MessageEditor";
import { MessageList } from "@/app/components/outreach/MessageList";
import { Button, Card, CardHeader, CopyButton, Empty, ErrorNote, LinkButton, Loading, Note, PageHeader, plural, sentence, Tabs, timeAgo } from "@/app/components/common";
import { useAction } from "@/app/hooks/useAction";
import { useApi } from "@/app/hooks/useApi";
import { post } from "@/app/services/api";
import type { Message, MessageDetail, SendingState } from "@/app/types/api";

const TABS = { attention: ["held", "failed"], pending_approval: ["draft", "pending_approval"], scheduled: ["scheduled", "sending", "planned"], sent: ["sent", "bounced"] } as const;
type Tab = keyof typeof TABS | "generated";
const isTab = (t: string | null): t is Tab => t !== null && (t in TABS || t === "generated");
const tabOf = (m: Message): Tab => (Object.keys(TABS) as (keyof typeof TABS)[]).find((t) => (TABS[t] as readonly string[]).includes(m.status)) ?? "sent";

const KIND = { linkedin_note: { label: "LinkedIn note", icon: StickyNote }, linkedin_dm: { label: "LinkedIn DM", icon: MessageSquare }, cover_letter: { label: "Cover letter", icon: FileText } } as Record<string, { label: string; icon: typeof StickyNote }>;
const EMPTY: Record<Tab, [title: string, body: string]> = {
  attention: ["Nothing on hold", "When a check fails, the email waits here with the reason. Nothing goes out until you've looked at it."],
  pending_approval: ["Nothing waiting for approval", "Pick a job, and Miso writes the email to the person hiring. It waits here until you approve it."],
  scheduled: ["Nothing scheduled", "Approved emails wait here until they leave. You can take them back until then."],
  sent: ["Nothing sent yet", "Pick a job, and Miso writes the email to the person hiring. Once you approve it and it leaves, it shows up here."],
  generated: ["Nothing written yet", "Open a contact and write a LinkedIn note, DM or cover letter. You copy and send these yourself."],
};

function Outreach() {
  const params = useSearchParams();
  const { busy, error, run } = useAction();
  const all = useApi<{ items: Message[] }>("/outreach/messages");
  const generated = useApi<{ items: { id: string; kind: string; content: string; createdAt: string }[] }>("/outreach/generated");
  const sending = useApi<SendingState>("/sending");
  const [needsLook, setNeedsLook] = useState<{ id: string; to: string; reason: string }[]>([]);

  const messages = all.data?.items ?? [];
  const wanted = params.get("message"); // a link from a notification
  const focused = messages.find((m) => m.id === wanted && m.status !== "cancelled");
  const asked = params.get("tab");
  const count = (t: keyof typeof TABS) => messages.filter((m) => tabOf(m) === t && m.status !== "cancelled").length;
  const tab: Tab = isTab(asked) ? asked : focused ? tabOf(focused) : "pending_approval";
  const items = tab === "generated" ? [] : messages.filter((m) => (TABS[tab] as readonly string[]).includes(m.status));
  // What leaves next comes first
  if (tab === "scheduled") items.sort((a, b) => (a.scheduledAt ?? "9").localeCompare(b.scheduledAt ?? "9"));
  const go = (query: string) => window.history.replaceState(null, "", `/outreach?${query}`);

  const approveAll = () =>
    run(
      "all",
      async () => {
        await saveUnsaved(items);
        const r = await post<{ approved: number; needsLook: typeof needsLook }>("/outreach/messages/approve-all");
        setNeedsLook(r.needsLook);
        await all.reload();
        return r;
      },
      (r) => (r.approved ? `${plural(r.approved, "email")} approved. You can take them back under Scheduled` : undefined),
    );

  return (
    <>
      <PageHeader
        title="Emails"
        subtitle="Every email is checked when you approve it and again right before it leaves. If a check fails, it waits for you."
        actions={
          tab === "pending_approval" && items.length > 1 ? (
            <Button loading={busy === "all"} onClick={approveAll}>
              <CheckCheck /> Approve all ({items.length})
            </Button>
          ) : undefined
        }
      />
      {(sending.data?.platformOff || sending.data?.paused) && (
        <div className="mb-4">
          <Note tone="warn" icon={<PauseCircle />} title={sending.data.platformOff ? "Sending is off for everyone right now" : "You paused all sending"} action={sending.data.platformOff ? undefined : <Button size="sm" variant="secondary" loading={busy === "resume"} onClick={() => run("resume", async () => { await post("/sending/resume"); await sending.reload(); }, "Sending is on again")}>Resume</Button>}>
            {sending.data.platformOff ? `${sending.data.platformReason ? `${sentence(sending.data.platformReason)} ` : ""}Approved emails go out when it's back on.` : "Approved emails wait until you resume."}
          </Note>
        </div>
      )}
      <Tabs
        value={tab}
        onChange={(t) => go(`tab=${t}`)}
        tabs={[
          { id: "pending_approval", label: "Needs approval", count: count("pending_approval") },
          { id: "attention", label: "On hold", count: count("attention") },
          { id: "scheduled", label: "Scheduled", count: count("scheduled") },
          { id: "sent", label: "Sent", count: count("sent") },
          { id: "generated", label: "LinkedIn & cover letters", count: generated.data?.items.length },
        ]}
      />
      <div className="mt-4 space-y-4">
        {error && <ErrorNote>{error}</ErrorNote>}
        {all.error && <ErrorNote>{all.error}</ErrorNote>}
        {tab === "pending_approval" && needsLook.length > 0 && (
          <Card className="overflow-hidden">
            <CardHeader title={`${plural(needsLook.length, "email")} need${needsLook.length === 1 ? "s" : ""} a closer look`} subtitle="We didn't approve these with the rest." action={<Button size="sm" variant="ghost" onClick={() => setNeedsLook([])}>Hide</Button>} />
            <ul className="divide-y">
              {needsLook.map((n) => (
                <li key={n.id} className="flex items-start justify-between gap-3 px-4 py-2.5 text-xs">
                  <p className="min-w-0 leading-relaxed text-muted-foreground">
                    <span className="font-medium text-foreground">{n.to}</span> {n.reason}
                  </p>
                  <Button size="sm" variant="secondary" onClick={() => go(`message=${n.id}`)}>
                    Open
                  </Button>
                </li>
              ))}
            </ul>
          </Card>
        )}
        {tab === "generated" ? (
          <Generated items={generated.data?.items} />
        ) : all.loading && !all.data ? (
          <Loading />
        ) : (
          <>
            {wanted && !focused && all.data && <OneMessage id={wanted} onDone={() => go(`tab=${tab}`)} />}
            <Card className="overflow-hidden">
              {items.length === 0 ? (
                <Empty
                  icon={<Send className="size-4" />}
                  title={EMPTY[tab][0]}
                  body={EMPTY[tab][1]}
                  action={
                    tab === "attention" || tab === "scheduled" ? undefined : (
                      <LinkButton href="/jobs" size="sm">
                        <Search /> Find a job to email
                      </LinkButton>
                    )
                  }
                />
              ) : (
                <MessageList key={`${tab}${wanted}`} focus={wanted} items={items} onChanged={() => void all.reload()} />
              )}
            </Card>
          </>
        )}
      </div>
    </>
  );
}

/** An email that isn't in the latest 200, or was cancelled, opened from a link. */
function OneMessage({ id, onDone }: { id: string; onDone: () => void }) {
  const { data, error } = useApi<MessageDetail>(`/outreach/messages/${encodeURIComponent(id)}`);
  if (error) return <ErrorNote>{error}</ErrorNote>;
  if (!data) return <Loading />;
  return (
    <Card>
      <CardHeader title={data.message.subject} subtitle={`To ${data.contact?.name ?? data.message.toEmail}${data.company ? ` at ${data.company.name}` : ""}`} />
      <div className="p-4">
        <MessageEditor message={data.message} onDone={onDone} />
      </div>
    </Card>
  );
}

function Generated({ items = [] }: { items?: { id: string; kind: string; content: string; createdAt: string }[] }) {
  return (
    <Card className="overflow-hidden">
      {items.length === 0 ? (
        <Empty icon={<StickyNote className="size-4" />} title={EMPTY.generated[0]} body={EMPTY.generated[1]} />
      ) : (
        <ul className="divide-y">
          {items.map((g) => {
            const k = KIND[g.kind] ?? { label: g.kind.replace(/_/g, " "), icon: FileText };
            return (
              <li key={g.id} className="flex gap-3 p-4">
                <span className="flex size-8 shrink-0 items-center justify-center rounded-lg border bg-muted text-muted-foreground">
                  <k.icon className="size-4" />
                </span>
                <div className="min-w-0 flex-1">
                  <div className="mb-1.5 flex items-center justify-between gap-2">
                    <p className="text-[13px] font-medium text-foreground">
                      {k.label} <span className="font-normal text-subtle-foreground">· {timeAgo(g.createdAt)} · {g.content.length} chars</span>
                    </p>
                    <CopyButton text={g.content} variant="ghost" />
                  </div>
                  <p className="prose-plain line-clamp-4 text-xs leading-relaxed text-muted-foreground">{g.content}</p>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </Card>
  );
}

export default function OutreachPage() {
  return (
    <Suspense fallback={<Loading />}>
      <Outreach />
    </Suspense>
  );
}
