"use client";

import { AlertTriangle, ArrowRightLeft, Lightbulb, MailCheck, MailOpen, Reply, Send, Sparkles, ThumbsUp } from "lucide-react";
import { useState, type ReactNode } from "react";
import { useSession } from "@/app/(app)/AppShell";
import { RateBars, TimelineChart } from "@/app/components/analytics/Charts";
import { Badge, Button, Card, CardHeader, ErrorNote, Loading, PageHeader, pct, Select } from "@/app/components/common";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/app/components/ui/table";
import { useAction } from "@/app/hooks/useAction";
import { useApi } from "@/app/hooks/useApi";
import { cn } from "@/app/lib/utils";
import { api, post } from "@/app/services/api";
import type { RateRow } from "@/app/types/api";

interface Overview {
  totals: { sent: number; delivered: number; bounced: number; opened: number; replied: number; positive: number; openRate: number; replyRate: number; positiveRate: number; bounceRate: number };
  bySubject: RateRow[];
  byRole: RateRow[];
  byCompanySize: RateRow[];
  byContactRole: RateRow[];
  byTone: RateRow[];
  byStep: RateRow[];
  abTests: { campaignId: string; name: string; A?: { sent: number; replies: number }; B?: { sent: number; replies: number }; winner: "A" | "B" | null; summary: string }[];
  timeline: { date: string; sent: number; replies: number }[];
  insights: { kind: string; text: string; confidence: string }[];
}

const NICE: Record<string, string> = { startup: "Startups", scaleup: "Scale-ups", mnc: "MNCs", unknown: "Unknown size", founder: "Founders", cto: "CTOs / eng leads", hiring_manager: "Hiring managers", recruiter: "Recruiters", engineer: "Engineers", other: "Other", formal: "Formal", casual: "Casual", initial: "First email" };
const label = (k: string) => NICE[k] ?? k.replace(/_/g, " ").replace(/^\w/, (m) => m.toUpperCase());

function Kpi({ label, value, hint, icon, tone }: { label: string; value: ReactNode; hint: ReactNode; icon: ReactNode; tone: string }) {
  return (
    <div className="rounded-xl border bg-card p-4">
      <div className="flex items-center justify-between">
        <span className="text-[13px] text-secondary-foreground">{label}</span>
        <span className={cn("flex size-7 items-center justify-center rounded-md [&_svg]:size-4", tone)}>{icon}</span>
      </div>
      <p className="mt-3 text-[28px] font-semibold leading-none tracking-tight tabular text-foreground">{value}</p>
      <p className="mt-2 text-xs text-muted-foreground">{hint}</p>
    </div>
  );
}

const INSIGHT_ICON: Record<string, ReactNode> = { warning: <AlertTriangle className="size-3.5 text-warning" />, comparison: <ArrowRightLeft className="size-3.5 text-brand" /> };

/** How much there is behind it. */
const SURE: Record<string, string> = { high: "We're fairly sure", medium: "Likely", low: "An early sign" };

export default function AnalyticsPage() {
  // Emails from a laptop carry no picture that says when they're opened
  const { local } = useSession();
  const [days, setDays] = useState(90);
  const { data, error } = useApi<Overview>(`/analytics/overview?days=${days}`);
  const [advice, setAdvice] = useState<{ title: string; detail: string }[] | null>(null);
  const { busy, run } = useAction({ toastErrors: true });

  if (!data) return error ? <ErrorNote>{error}</ErrorNote> : <Loading />;
  const t = data.totals;
  const followupReplies = data.byStep.filter((s) => s.key !== "initial").reduce((a, s) => a + s.replies, 0);
  const breakdowns: { title: string; rows: RateRow[]; color: string }[] = [
    { title: "Company size", rows: data.byCompanySize, color: "var(--chart-1)" },
    { title: "Who you emailed", rows: data.byContactRole, color: "var(--chart-1)" },
    { title: "Kind of job", rows: data.byRole, color: "var(--chart-1)" },
    { title: "Tone", rows: data.byTone, color: "var(--chart-1)" },
    { title: "First email or follow-up", rows: data.byStep, color: "var(--chart-1)" },
  ];

  return (
    <>
      <PageHeader
        title="Results"
        subtitle="What's working for you, from the emails you sent."
        actions={
          <>
            <Select aria-label="Period" value={days} onChange={(e) => setDays(Number(e.target.value))} className="w-36">
              <option value={7}>Last 7 days</option>
              <option value={30}>Last 30 days</option>
              <option value={90}>Last 90 days</option>
              <option value={365}>Last year</option>
            </Select>
            <Button
              variant="secondary"
              loading={busy === "weekly"}
              onClick={() =>
                void run(
                  "weekly",
                  () => post<{ report: object | null }>("/analytics/weekly-report"),
                  ({ report }) => (report ? "Your weekly report is in your notifications" : "No emails left in the last 7 days, so there's nothing to report yet"),
                )
              }
            >
              <MailCheck /> Send me the weekly report
            </Button>
          </>
        }
      />

      <div className={cn("mb-4 grid grid-cols-2 gap-3", local ? "lg:grid-cols-4" : "lg:grid-cols-5")}>
        <Kpi label="Sent" value={t.sent} hint={`${t.bounced} came back (${pct(t.bounceRate)})`} icon={<Send />} tone="bg-chart-1/15 text-chart-1" />
        {!local && <Kpi label="Opened" value={pct(t.openRate)} hint="Rough: some mail apps hide or fake opens" icon={<MailOpen />} tone="bg-violet/15 text-violet" />}
        <Kpi label="Got a reply" value={pct(t.replyRate)} hint={`${t.replied} replies`} icon={<Reply />} tone="bg-success/15 text-success" />
        <Kpi label="Good replies" value={pct(t.positiveRate)} hint="Interested, referral or resume" icon={<ThumbsUp />} tone="bg-warning/15 text-warning" />
        <Kpi label="Follow-up replies" value={followupReplies} hint="Replies that came after a follow-up" icon={<Sparkles />} tone="bg-muted text-secondary-foreground" />
      </div>

      <div className="mb-4 grid gap-4 xl:grid-cols-[1fr_340px]">
        <Card>
          <CardHeader title="Daily activity" subtitle="Emails sent each day, and how many of those got a reply" />
          <TimelineChart data={data.timeline} />
        </Card>
        <Card className="flex flex-col">
          <CardHeader title="What we noticed" subtitle="What your emails show so far" />
          {data.insights.length ? (
            <ul className="divide-y">
              {data.insights.map((i) => (
                <li key={i.text} className="flex gap-2.5 px-4 py-3 text-[13px]">
                  <span className="mt-0.5 shrink-0">{INSIGHT_ICON[i.kind] ?? <Lightbulb className="size-3.5 text-violet" />}</span>
                  <div className="min-w-0">
                    <p className="text-secondary-foreground">{i.text}</p>
                    <p className="mt-0.5 text-[11px] text-subtle-foreground">{SURE[i.confidence] ?? i.confidence}</p>
                  </div>
                </li>
              ))}
            </ul>
          ) : (
            <p className="flex flex-1 items-center justify-center p-6 text-center text-xs text-muted-foreground">This fills in after about 20 emails.</p>
          )}
        </Card>
      </div>

      <h2 className="mb-2.5 text-[14px] font-semibold text-foreground">Who replies to you</h2>
      <div className="mb-4 grid gap-3 md:grid-cols-2 xl:grid-cols-3">
        {breakdowns.map((b) => (
          <Card key={b.title}>
            <CardHeader title={b.title} />
            <RateBars rows={b.rows} label={label} color={b.color} opens={!local} />
          </Card>
        ))}
      </div>

      <div className="grid gap-4 xl:grid-cols-[1fr_340px]">
        <Card className="overflow-hidden">
          <CardHeader title="Subject lines" subtitle="First emails only" />
          <Table>
            <TableHeader>
              <TableRow className="hover:bg-transparent">
                <TableHead className="pl-4">Subject</TableHead>
                <TableHead className="text-right">Sent</TableHead>
                {!local && <TableHead className="text-right">Opened</TableHead>}
                <TableHead className="pr-4 text-right">Replied</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {data.bySubject.map((s) => (
                <TableRow key={s.key}>
                  <TableCell className="max-w-[360px] truncate pl-4 text-secondary-foreground">{s.key}</TableCell>
                  <TableCell className="text-right tabular">{s.sent}</TableCell>
                  {!local && <TableCell className="text-right tabular text-secondary-foreground">{pct(s.openRate)}</TableCell>}
                  <TableCell className="pr-4 text-right font-medium tabular text-foreground">{pct(s.replyRate)}</TableCell>
                </TableRow>
              ))}
              {data.bySubject.length === 0 && (
                <TableRow className="hover:bg-transparent">
                  <TableCell colSpan={4} className="py-8 text-center text-xs text-muted-foreground">
                    No data yet
                  </TableCell>
                </TableRow>
              )}
            </TableBody>
          </Table>
          {data.abTests.length > 0 && (
            <div className="space-y-2 border-t p-4">
              <p className="text-[13px] font-semibold text-foreground">Subject line tests</p>
              <ul className="space-y-3">
                {data.abTests.map((a) => (
                  <li key={a.campaignId} className="text-xs text-secondary-foreground">
                    <p className="flex flex-wrap items-center gap-2">
                      <span className="font-medium text-foreground">{a.name}</span>
                      {(["A", "B"] as const).map((v) => (
                        <span key={v} className="tabular text-muted-foreground">
                          {v}: {a[v] ? `${a[v].replies} of ${a[v].sent} replied` : "none sent"}
                        </span>
                      ))}
                      {a.winner && <Badge tone="ok">{a.winner} wins</Badge>}
                    </p>
                    <p className="mt-0.5 text-subtle-foreground">{a.summary}</p>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </Card>
        <Card className="flex flex-col p-4">
          <p className="flex items-center gap-1.5 text-[13px] font-semibold text-foreground">
            <Lightbulb className="size-4 text-warning" /> What to change
          </p>
          <p className="mt-1 text-xs text-muted-foreground">Suggestions based on your numbers.</p>
          {advice?.length === 0 && <p className="mt-4 text-xs text-muted-foreground">Nothing to suggest yet. Send a few more emails first.</p>}
          {advice ? (
            <ol className="mt-4 space-y-3">
              {advice.map((a, i) => (
                <li key={a.title} className="flex gap-2.5 text-[13px]">
                  <span className="flex size-5 shrink-0 items-center justify-center rounded-full border bg-muted text-[10px] font-semibold tabular text-secondary-foreground">{i + 1}</span>
                  <div>
                    <p className="font-medium text-foreground">{a.title}</p>
                    <p className="mt-0.5 text-xs leading-relaxed text-muted-foreground">{a.detail}</p>
                  </div>
                </li>
              ))}
            </ol>
          ) : (
            <Button className="mt-4 w-full" loading={busy === "advice"} onClick={() => void run("advice", async () => setAdvice((await api<{ suggestions: { title: string; detail: string }[] }>("/analytics/advice")).suggestions))}>
              <Sparkles /> Get suggestions
            </Button>
          )}
        </Card>
      </div>
    </>
  );
}
