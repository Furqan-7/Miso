"use client";

import { Building, CircleCheck, CircleX, MailWarning, OctagonX, Play } from "lucide-react";
import { useState } from "react";
import { Badge, Button, Card, CardHeader, ConfirmDialog, dateOf, dateTime, ErrorNote, Loading, Note, PageHeader, plural, sentence, Stat, StatusPill, Textarea, timeAgo } from "@/app/components/common";
import { useAction } from "@/app/hooks/useAction";
import { useApi } from "@/app/hooks/useApi";
import { cn } from "@/app/lib/utils";
import { post } from "@/app/services/api";

interface Request {
  id: string;
  name: string;
  seats: number;
  createdAt: string;
  by: string | null;
}
interface Overview {
  sending: { off?: boolean; reason?: string; by?: string; at?: string };
  ai: { budget: number; today: number; days: { day: string; dollars: number; calls: number }[]; byUser: { scope: string; email: string | null; dollars: number; calls: number }[] };
  worker: { ok: boolean; lastRun: string | null; tasks: Record<string, { at: string; ok: boolean; note?: string }> };
  organizations: Request[];
  last24h: Partial<Record<"sent" | "bounced" | "failed" | "held", number>>;
  users: { total: number; week: number };
  mail: boolean;
}

const TASK: Record<string, string> = {
  dispatch: "Sends what's due",
  sync: "Reads replies",
  followups: "Writes follow-ups",
  launches: "Starts campaigns",
  reminders: "Reminders",
  discovery: "Looks for jobs",
  jobChecks: "Checks jobs are still open",
  renewSubscriptions: "Keeps mailbox alerts alive",
  health: "Inbox health",
  dailyDigest: "Morning summaries",
  weeklyReports: "Weekly reports",
  tidy: "Cleans up",
  texts: "Removes old email texts",
};
const usd = (n: number) => `$${n.toFixed(2)}`;

export default function AdminPage() {
  const { data, error, reload } = useApi<Overview>("/admin/overview", { live: true });
  const { busy, error: failed, run } = useAction();
  const [stopping, setStopping] = useState(false);
  const [reason, setReason] = useState("");
  const [declining, setDeclining] = useState<Request | null>(null);
  if (!data) return error ? <ErrorNote>{error}</ErrorNote> : <Loading />;
  const { sending, ai, worker, last24h } = data;
  const act = (what: string, path: string, body: object | undefined, done: string) =>
    run(
      what,
      async () => {
        await post(path, body);
        setStopping(false);
        setDeclining(null);
        await reload();
      },
      done,
    );
  const most = Math.max(...ai.days.map((d) => d.dollars), 0.01);
  const problem = failed && (
    <div className="mt-3">
      <ErrorNote>{failed}</ErrorNote>
    </div>
  );

  return (
    <>
      <PageHeader
        title="Server"
        subtitle="Only the people listed in ADMIN_EMAILS see this page."
        actions={
          sending.off ? (
            <Button loading={busy === "on"} onClick={() => void act("on", "/admin/sending", { off: false }, "Sending is on again")}>
              <Play /> Turn sending back on
            </Button>
          ) : (
            <Button variant="danger" onClick={() => setStopping(true)}>
              <OctagonX /> Stop all sending
            </Button>
          )
        }
      />
      <div className="mb-4 space-y-3">
        {error && <ErrorNote>{error}</ErrorNote>}
        {!stopping && !declining && failed && <ErrorNote>{failed}</ErrorNote>}
        {sending.off && (
          <Note tone="bad" icon={<OctagonX />} title="No email leaves this Miso">
            {sentence(sending.reason)} Switched off by {sending.by}, {timeAgo(sending.at)}. Emails stay in the queue.
          </Note>
        )}
        {!worker.ok && (
          <Note tone="bad" icon={<CircleX />} title="The worker isn't running">
            Nothing is sent, no replies are read and no jobs are found until it does. {worker.lastRun ? `Last sign of life ${timeAgo(worker.lastRun)}.` : "It has never run here."} Start it with <code>node backend/dist/worker.js</code>.
          </Note>
        )}
        {!data.mail && (
          <Note tone="warn" icon={<MailWarning />} title="Miso can't send its own emails">
            Password resets, confirmations and alerts need a mail service. Set RESEND_API_KEY and MAIL_FROM.
          </Note>
        )}
      </div>

      <div className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="Sent, last 24 hours" value={last24h.sent ?? 0} hint={`${last24h.bounced ?? 0} came back, ${last24h.failed ?? 0} failed`} />
        <Stat label="Held back, last 24 hours" value={last24h.held ?? 0} hint="Waiting for their sender to look" />
        <Stat label="AI today" value={usd(ai.today)} hint={ai.budget ? `of ${usd(ai.budget)}, from midnight UTC` : "No daily budget set"} />
        <Stat label="People" value={data.users.total} hint={`${data.users.week} new this week`} />
      </div>

      <div className="grid items-start gap-4 lg:grid-cols-2">
        <Card className="overflow-hidden lg:col-span-2">
          <CardHeader title="Colleges waiting for approval" subtitle="Approving gives everyone in it the college plan" />
          {data.organizations.length === 0 ? (
            <p className="px-4 py-5 text-[13px] text-muted-foreground">Nobody is waiting.</p>
          ) : (
            <ul className="divide-y">
              {data.organizations.map((o) => (
                <li key={o.id} className="flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3">
                  <Building className="size-4 text-muted-foreground" />
                  <div className="min-w-0 flex-1 basis-56">
                    <p className="text-[13px] font-medium text-foreground">{o.name}</p>
                    <p className="text-xs text-muted-foreground">
                      {plural(o.seats, "seat")} · {o.by ?? "account closed"} · {dateOf(o.createdAt)}
                    </p>
                  </div>
                  <Button size="sm" loading={busy === o.id} onClick={() => void act(o.id, `/admin/orgs/${o.id}/approve`, undefined, `${o.name} is approved`)}>
                    Approve
                  </Button>
                  <Button size="sm" variant="secondary" onClick={() => setDeclining(o)}>
                    Decline
                  </Button>
                </li>
              ))}
            </ul>
          )}
        </Card>

        <Card className="overflow-hidden">
          <CardHeader title="AI spending" subtitle="Last 14 days, estimated from the tokens used" />
          {ai.days.length === 0 ? (
            <p className="px-4 py-5 text-[13px] text-muted-foreground">No AI calls yet.</p>
          ) : (
            <ul className="space-y-1.5 px-4 py-3.5">
              {ai.days.map((d) => (
                <li key={d.day} className="flex items-center gap-3 text-xs">
                  <span className="w-14 shrink-0 text-muted-foreground">{dateOf(`${d.day}T12:00:00`)}</span>
                  <span className="h-1.5 flex-1 overflow-hidden rounded-full bg-muted">
                    <span className="block h-full rounded-full bg-brand" style={{ width: `${(d.dollars / most) * 100}%` }} />
                  </span>
                  <span className="w-28 shrink-0 text-right tabular text-secondary-foreground">
                    {usd(d.dollars)} <span className="text-subtle-foreground">· {plural(d.calls, "call")}</span>
                  </span>
                </li>
              ))}
            </ul>
          )}
          {ai.byUser.length > 0 && (
            <div className="border-t px-4 py-3.5">
              <p className="mb-2 text-xs font-medium text-foreground">Most today</p>
              <ul className="space-y-1.5 text-xs">
                {ai.byUser.map((u) => (
                  <li key={u.scope} className="flex justify-between gap-3">
                    <span className="truncate text-secondary-foreground">{u.email ?? (u.scope === "system" ? "Miso's own work" : "A closed account")}</span>
                    <span className="shrink-0 tabular text-muted-foreground">
                      {usd(u.dollars)} · {plural(u.calls, "call")}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </Card>

        <Card className="overflow-hidden">
          <CardHeader title="Background work" subtitle="When each part last ran" action={<Badge tone={worker.ok ? "ok" : "bad"}>{worker.ok ? "Running" : "Stopped"}</Badge>} />
          {Object.keys(worker.tasks).length === 0 ? (
            <p className="px-4 py-5 text-[13px] text-muted-foreground">Nothing has run yet.</p>
          ) : (
            <ul className="divide-y">
              {Object.entries(worker.tasks).map(([name, t]) => (
                <li key={name} className="flex items-start gap-3 px-4 py-2.5 text-xs">
                  {t.ok ? <CircleCheck className="mt-0.5 size-3.5 text-success" /> : <CircleX className="mt-0.5 size-3.5 text-destructive" />}
                  <div className="min-w-0 flex-1">
                    <p className="text-secondary-foreground">{TASK[name] ?? name}</p>
                    {t.note && <p className={cn("mt-0.5 break-words", t.ok ? "text-warning" : "text-destructive")}>{t.note}</p>}
                  </div>
                  <span className="shrink-0 text-subtle-foreground" title={dateTime(t.at)}>
                    {timeAgo(t.at)}
                  </span>
                  {!t.ok && <StatusPill tone="bad">Failed</StatusPill>}
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>

      <ConfirmDialog open={stopping} title="Stop all sending?" confirm="Stop all sending" danger busy={busy === "off"} onClose={() => setStopping(false)} onConfirm={() => void act("off", "/admin/sending", { off: true, reason }, "Sending is off for everyone")}>
        <p className="mb-3">No email leaves for anyone until you turn it back on. Nothing is lost: what&apos;s scheduled stays in the queue.</p>
        <Textarea label="Why? Everyone sees this" rows={2} maxLength={300} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Gmail is having trouble. We'll be back this afternoon." />
        {problem}
      </ConfirmDialog>
      <ConfirmDialog open={declining !== null} title={`Decline ${declining?.name ?? ""}?`} confirm="Decline" danger busy={busy === "decline"} onClose={() => setDeclining(null)} onConfirm={() => declining && void act("decline", `/admin/orgs/${declining.id}/decline`, undefined, `${declining.name} was declined`)}>
        Everyone who joined it leaves the group and keeps their account. The person who asked is told.
        {problem}
      </ConfirmDialog>
    </>
  );
}
