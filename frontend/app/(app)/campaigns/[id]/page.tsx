"use client";

import { Bot, Ellipsis, Pause, Play, RefreshCw, Trash2, UserCheck } from "lucide-react";
import { useRouter } from "next/navigation";
import { use, useEffect, useState } from "react";
import { useSession } from "@/app/(app)/AppShell";
import { LaunchCard } from "@/app/components/campaigns/LaunchCard";
import { MessageList } from "@/app/components/outreach/MessageList";
import { Button, Card, ConfirmDialog, Empty, ErrorNote, Loading, PageHeader, pct, StatusPill } from "@/app/components/common";
import { Button as UIButton } from "@/app/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/app/components/ui/dropdown-menu";
import { Tabs, TabsList, TabsTrigger } from "@/app/components/ui/tabs";
import { useAction } from "@/app/hooks/useAction";
import { useApi } from "@/app/hooks/useApi";
import { cn } from "@/app/lib/utils";
import { del, patch, post } from "@/app/services/api";
import type { Campaign, Message } from "@/app/types/api";

const FILTERS = {
  all: { label: "All", has: () => true },
  pending: { label: "Need approval", has: (m) => ["draft", "pending_approval"].includes(m.status) },
  held: { label: "On hold", has: (m) => ["held", "failed"].includes(m.status) },
  scheduled: { label: "Scheduled", has: (m) => ["scheduled", "sending", "planned"].includes(m.status) },
  sent: { label: "Sent", has: (m) => m.status === "sent" },
  replied: { label: "Replied", has: (m) => Boolean(m.repliedAt) },
} satisfies Record<string, { label: string; has: (m: Message) => boolean }>;
type Filter = keyof typeof FILTERS;

export default function CampaignDetail({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const router = useRouter();
  const { local } = useSession();
  const { busy, run } = useAction({ toastErrors: true });
  const { data, loading, error, reload } = useApi<{ campaign: Campaign; messages: Message[] }>(`/campaigns/${id}`);
  const [filter, setFilter] = useState<Filter>("all");
  const [confirmDelete, setConfirmDelete] = useState(false);

  const running = data?.campaign.launchStatus === "running";
  useEffect(() => {
    if (!running) return;
    const timer = setInterval(() => void reload(), 2000);
    return () => clearInterval(timer);
  }, [running, reload]);

  if (loading && !data) return <Loading />;
  if (!data) return <ErrorNote>{error ?? "Not found"}</ErrorNote>;
  const { campaign, messages } = data;

  const change = (name: string, what: { status?: Campaign["status"]; mode?: Campaign["mode"] }, done: string) =>
    run(
      name,
      async () => {
        await patch(`/campaigns/${id}`, what);
        await reload();
      },
      done,
    );
  const count = (f: Filter) => messages.filter(FILTERS[f].has).length;
  const sent = count("sent");
  const opened = messages.filter((m) => m.openedAt).length;
  const shown = messages.filter(FILTERS[filter].has);
  const stats = [
    { label: "Need approval", value: count("pending") + count("held"), tone: "text-warning" },
    { label: "Scheduled", value: count("scheduled"), tone: "text-brand" },
    { label: "Sent", value: sent, tone: "text-foreground" },
    ...(local ? [] : [{ label: "Opened, roughly", value: sent ? pct(opened / sent) : "–", tone: "text-foreground" }]),
    { label: "Got a reply", value: sent ? pct(count("replied") / sent) : "–", tone: "text-success" },
  ];

  return (
    <>
      <PageHeader
        title={campaign.name}
        subtitle={
          <span className="flex flex-wrap items-center gap-2">
            <StatusPill tone={campaign.status === "active" ? "ok" : campaign.status === "paused" ? "warn" : "neutral"}>{campaign.status}</StatusPill>
            <span>
              {campaign.mode === "autopilot" ? "Autopilot" : "You approve each email"} · {campaign.tone} tone · follow-ups on day {campaign.sequence.slice(1).map((s) => s.dayOffset).join(", ") || "none"}
            </span>
          </span>
        }
        actions={
          <>
            {campaign.status === "paused" ? (
              <Button loading={busy === "status"} onClick={() => change("status", { status: "active" }, "Campaign resumed")}>
                <Play /> Resume
              </Button>
            ) : (
              <Button variant="secondary" loading={busy === "status"} onClick={() => change("status", { status: "paused" }, "Campaign paused")}>
                <Pause /> Pause
              </Button>
            )}
            {campaign.status !== "paused" && (
              <Button variant="secondary" loading={busy === "launch"} disabled={running} onClick={() => run("launch", async () => { await post(`/campaigns/${id}/launch`); await reload(); })}>
                <RefreshCw /> {campaign.launchStatus === "idle" ? "Launch" : "Add new matches"}
              </Button>
            )}
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <UIButton variant="outline" size="icon" className="bg-transparent" aria-label="More campaign actions">
                  <Ellipsis />
                </UIButton>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                {campaign.mode === "approval" ? (
                  <DropdownMenuItem onSelect={() => void change("mode", { mode: "autopilot" }, "Switched to autopilot")}>
                    <Bot /> Switch to autopilot
                  </DropdownMenuItem>
                ) : (
                  <DropdownMenuItem onSelect={() => void change("mode", { mode: "approval" }, "Every email waits for your approval again")}>
                    <UserCheck /> Approve emails myself
                  </DropdownMenuItem>
                )}
                <DropdownMenuSeparator />
                <DropdownMenuItem variant="destructive" onSelect={() => setConfirmDelete(true)}>
                  <Trash2 className="text-destructive" /> Delete campaign
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </>
        }
      />

      <LaunchCard campaign={campaign} />

      <div className={cn("mb-4 grid grid-cols-2 overflow-hidden rounded-xl border bg-card sm:divide-x", local ? "sm:grid-cols-4" : "sm:grid-cols-5")}>
        {stats.map((s) => (
          <div key={s.label} className="border-b px-4 py-3 sm:border-b-0">
            <p className="text-xs text-muted-foreground">{s.label}</p>
            <p className={cn("mt-1 text-[22px] font-semibold tracking-tight tabular", s.tone)}>{s.value}</p>
          </div>
        ))}
      </div>

      <Card className="overflow-hidden">
        <Tabs value={filter} onValueChange={(v) => setFilter(v as Filter)} className="gap-0">
          <TabsList className="px-3">
            {(Object.keys(FILTERS) as Filter[])
              .filter((f) => f !== "held" || count("held") > 0 || filter === "held")
              .map((f) => (
                <TabsTrigger key={f} value={f}>
                  {FILTERS[f].label} <span className="text-[11px] tabular text-subtle-foreground">{count(f)}</span>
                </TabsTrigger>
              ))}
          </TabsList>
        </Tabs>
        {shown.length === 0 ? (
          <Empty
            title={messages.length ? "Nothing in this view" : running ? "The first emails are being written" : "No emails in this campaign"}
            body={messages.length || running ? undefined : "No matching company with somebody to write to. Try a lower minimum score, or find people on the company pages first."}
          />
        ) : (
          <MessageList items={shown} onChanged={() => void reload()} />
        )}
      </Card>

      <ConfirmDialog
        open={confirmDelete}
        title={`Delete “${campaign.name}”?`}
        confirm="Delete campaign"
        danger
        busy={busy === "delete"}
        onClose={() => setConfirmDelete(false)}
        onConfirm={() =>
          void run(
            "delete",
            async () => {
              await del(`/campaigns/${id}`);
              router.push("/campaigns");
            },
            "Campaign deleted",
          )
        }
      >
        Unsent emails and follow-ups are cancelled. Sent emails and replies stay in your tracker.
      </ConfirmDialog>
    </>
  );
}
