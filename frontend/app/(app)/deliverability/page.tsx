"use client";

import { CircleCheck, CircleHelp, CircleX, Flame, MailCheck, PauseCircle, Plus, RefreshCw, ShieldCheck, ShieldOff, Stethoscope, X } from "lucide-react";
import { useState } from "react";
import { PLAN_LIMITS } from "shared";
import { useSession } from "@/app/(app)/AppShell";
import { Badge, Button, Card, CardHeader, Empty, ErrorNote, Input, LinkButton, Loading, Note, PageHeader, plural, Score, Select, StatusPill, timeAgo } from "@/app/components/common";
import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from "@/app/components/ui/accordion";
import { Progress } from "@/app/components/ui/progress";
import { useAction } from "@/app/hooks/useAction";
import { useApi } from "@/app/hooks/useApi";
import { cn } from "@/app/lib/utils";
import { del, post } from "@/app/services/api";
import type { EmailAccount } from "@/app/types/api";

interface Check { ok: boolean; record?: string | null; issues?: string[]; selectors?: string[]; hosts?: string[]; provider?: string | null; policy?: string | null }
interface DnsResult { domain: string; hostedProvider: boolean; mx: Check; spf: Check; dkim: Check; dmarc: Check; score: number; guides: { title: string; steps: string[] }[] }
interface Placement { id: string; seedEmail: string; result: "pending" | "inbox" | "spam" | "missing"; createdAt: string }
interface Blocked { id: string; email: string; reason: "bounce" | "unsubscribe" | "complaint" | "manual"; scope: "user" | "platform"; createdAt: string }
interface Health {
  health: { score: number; factors: { label: string; impact: number }[]; stats: { sent: number; bounced: number; replies: number } };
  lastCheck: { result: DnsResult; createdAt: string } | null;
  placementTests: Placement[];
  suppressions: Blocked[];
}

/** What each record is for. Its own name stays next to it, because that's what the settings of a domain call it. */
const RECORD: Record<string, string> = { MX: "Where your replies arrive", SPF: "Who may send as you", DKIM: "Your signature on every email", DMARC: "What happens to fakes" };

const PLACED = { pending: ["neutral", "On its way"], inbox: ["ok", "Inbox"], spam: ["bad", "Spam"], missing: ["warn", "Never arrived"] } as const;
const BLOCKED: Record<Blocked["reason"], string> = { bounce: "Came back", unsubscribe: "Asked us to stop", complaint: "Asked us to stop", manual: "Added by you" };
/** Somebody who asked not to be emailed stays on the list. */
const canUnblock = (b: Blocked) => b.scope === "user" && (b.reason === "bounce" || b.reason === "manual");

/** `unsure`: not found, which isn't the same as not there. */
function Row({ name, check, detail, unsure }: { name: string; check: Check; detail?: string; unsure?: boolean }) {
  const look = check.ok ? "border-success/30 bg-success/10 text-success" : unsure ? "border-warning/30 bg-warning/10 text-warning" : "border-destructive/30 bg-destructive/10 text-destructive";
  const Icon = check.ok ? CircleCheck : unsure ? CircleHelp : CircleX;
  return (
    <div className="flex items-start gap-3 px-4 py-3">
      <span className={cn("mt-0.5 flex size-7 shrink-0 items-center justify-center rounded-md border", look)}>
        <Icon className="size-3.5" />
      </span>
      <div className="min-w-0 flex-1">
        <p className="text-[13px] font-medium text-foreground">
          {RECORD[name]} <span className="font-normal text-subtle-foreground">· {name}</span>
        </p>
        {detail && <p className="mt-0.5 truncate font-mono text-[11px] text-muted-foreground">{detail}</p>}
        {check.issues?.map((i) => (
          <p key={i} className="mt-0.5 text-xs text-warning">
            {i}
          </p>
        ))}
      </div>
      <StatusPill tone={check.ok ? "ok" : unsure ? "warn" : "bad"}>{check.ok ? "OK" : unsure ? "Not found" : "Fix"}</StatusPill>
    </div>
  );
}

export default function DeliverabilityPage() {
  const { user } = useSession();
  const accounts = useApi<{ items: EmailAccount[] }>("/mailboxes");
  const [selected, setSelected] = useState<string | null>(null);
  const { busy, run } = useAction({ toastErrors: true });
  const [picked, setPicked] = useState("");
  const [block, setBlock] = useState("");
  const account = accounts.data?.items.find((a) => a.id === selected) ?? accounts.data?.items[0];

  const health = useApi<Health>(account ? `/mailboxes/${account.id}/health` : null);
  const h = health.data;

  if (!accounts.data) return accounts.error ? <ErrorNote>{accounts.error}</ErrorNote> : <Loading />;
  if (!account)
    return (
      <>
        <PageHeader title="Email health" subtitle="Keep your emails out of spam and your account safe." />
        <Card>
          <Empty
            icon={<ShieldCheck className="size-4" />}
            title="No mailbox connected"
            body="Connect your mailbox to see whether your emails are set up to reach the inbox."
            action={
              <LinkButton href="/settings?tab=mailboxes" size="sm">
                Connect a mailbox
              </LinkButton>
            }
          />
        </Card>
      </>
    );

  const act = <T,>(what: string, fn: () => Promise<T>, ok: string | ((r: T) => string)) =>
    run(
      what,
      async () => {
        const r = await fn();
        await Promise.all([health.reload(), accounts.reload()]);
        return r;
      },
      ok,
    );
  // Where a test landed can't be looked up at Outlook
  const seeds = accounts.data.items.filter((a) => a.id !== account.id && a.provider !== "outlook" && a.status !== "error");
  const seed = seeds.find((s) => s.id === picked) ?? seeds[0];
  const waiting = h?.placementTests.some((t) => t.result === "pending");
  const blockAddress = (e: React.FormEvent) => {
    e.preventDefault();
    void act("block", () => post<{ cancelled: number }>("/mailboxes/suppressions", { email: block }), ({ cancelled }) => {
      setBlock("");
      return cancelled ? `Added. ${plural(cancelled, "waiting email")} won't go out` : "Added. We won't write there";
    });
  };
  const dns = h?.lastCheck?.result;
  const passed = dns ? [dns.mx, dns.spf, dns.dkim, dns.dmarc].filter((c) => c.ok).length : 0;
  const warm = Math.min(100, (account.todayLimit / Math.max(account.dailyLimit, 1)) * 100);

  return (
    <>
      <PageHeader
        title="Email health"
        subtitle="Keep your emails out of spam and your account safe."
        actions={
          <>
            {accounts.data.items.length > 1 && (
              <Select aria-label="Mailbox" value={account.id} onChange={(e) => setSelected(e.target.value)} className="w-64">
                {accounts.data.items.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.email}
                  </option>
                ))}
              </Select>
            )}
            <Button loading={busy === "check"} onClick={() => void act("check", () => post(`/mailboxes/${account.id}/check`), "Checked")}>
              <Stethoscope /> Run checks
            </Button>
          </>
        }
      />
      {(health.error || account.status !== "active") && (
        <div className="mb-4 space-y-3">
          {health.error && <ErrorNote>{health.error}</ErrorNote>}
          {account.status !== "active" && (
            <Note
              tone="warn"
              icon={<PauseCircle />}
              title={account.status === "paused" ? "This mailbox is paused" : "This mailbox is disconnected"}
              action={
                <LinkButton size="sm" variant="secondary" href="/settings?tab=mailboxes">
                  Open settings
                </LinkButton>
              }
            >
              {account.status === "paused" ? (account.pauseReason ?? "Nothing is sent from it until you resume it.") : "Connect it again to send from it."}
            </Note>
          )}
        </div>
      )}
      <div className="grid gap-4 lg:grid-cols-[1fr_320px]">
        <div className="min-w-0 space-y-4">
          <Card className="overflow-hidden">
            <CardHeader
              title="Is your address set up right?"
              subtitle={dns ? `${dns.domain} · checked ${timeAgo(h?.lastCheck?.createdAt)}` : "Mail servers look at this to tell you from a spammer"}
              action={dns && <Badge tone={passed === 4 ? "ok" : passed >= 2 ? "warn" : "bad"}>{passed} of 4 OK</Badge>}
            />
            {dns?.hostedProvider ? (
              <p className="px-4 py-5 text-[13px] text-secondary-foreground">Yes. {dns.domain} takes care of it, so there&apos;s nothing to set up.</p>
            ) : dns ? (
              <div className="divide-y">
                <Row name="MX" check={dns.mx} detail={dns.mx.hosts?.slice(0, 2).join(", ") || dns.mx.provider || ""} />
                <Row name="SPF" check={dns.spf} detail={dns.spf.record ?? ""} />
                <Row name="DKIM" check={dns.dkim} detail={dns.dkim.selectors?.join(", ")} unsure />
                <Row name="DMARC" check={dns.dmarc} detail={dns.dmarc.record ?? ""} />
              </div>
            ) : (
              <div className="flex flex-col items-center px-4 py-10 text-center">
                <ShieldOff className="size-5 text-subtle-foreground" />
                <p className="mt-2 text-xs text-muted-foreground">No checks yet. They take a few seconds.</p>
              </div>
            )}
          </Card>
          {dns?.guides.length ? (
            <Card className="overflow-hidden">
              <CardHeader title="How to fix it" subtitle="Step by step, in the settings of your domain (DNS)" />
              <Accordion type="single" collapsible className="px-4">
                {dns.guides.map((g) => (
                  <AccordionItem key={g.title} value={g.title}>
                    <AccordionTrigger className="py-3 text-[13px]">{g.title}</AccordionTrigger>
                    <AccordionContent>
                      <ol className="list-decimal space-y-1 pl-4 text-xs text-secondary-foreground">
                        {g.steps.map((s) => (
                          <li key={s}>{s}</li>
                        ))}
                      </ol>
                    </AccordionContent>
                  </AccordionItem>
                ))}
              </Accordion>
            </Card>
          ) : null}
          <Card className="overflow-hidden">
            <CardHeader title="Inbox or spam?" subtitle="Send a test to another mailbox of yours and see where it lands" />
            {seed ? (
              <div className="flex flex-wrap items-end gap-2 p-4">
                <div className="min-w-56 flex-1">
                  <Select label="Send it to" value={seed.id} onChange={(e) => setPicked(e.target.value)}>
                    {seeds.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.email}
                      </option>
                    ))}
                  </Select>
                </div>
                <Button loading={busy === "seed"} onClick={() => void act("seed", () => post(`/mailboxes/${account.id}/placement-test`, { seedAccountId: seed.id }), "Test sent. Check in a minute where it landed")}>
                  <MailCheck /> Send test
                </Button>
                {waiting && (
                  <Button
                    variant="secondary"
                    loading={busy === "look"}
                    onClick={() => void act("look", () => post<{ results: Placement[] }>(`/mailboxes/${account.id}/placement-check`), ({ results }) => (results.length ? "Found it" : "Not there yet. Try again in a minute"))}
                  >
                    <RefreshCw /> See where it landed
                  </Button>
                )}
              </div>
            ) : (
              <p className="px-4 py-5 text-[13px] text-muted-foreground">
                {PLAN_LIMITS[user.plan].mailboxes > 1 ? "Connect a second mailbox in Settings, one that isn't at Outlook, and Miso looks where your test lands in it." : `This needs a second mailbox (Gmail) to send the test to. The ${PLAN_LIMITS[user.plan].label} plan has room for one.`}
              </p>
            )}
            {(h?.placementTests.length ?? 0) > 0 && (
              <ul className="divide-y border-t">
                {h!.placementTests.map((t) => (
                  <li key={t.id} className="flex items-center justify-between px-4 py-2.5 text-xs">
                    <span className="text-secondary-foreground">
                      {t.seedEmail} <span className="text-subtle-foreground">· {timeAgo(t.createdAt)}</span>
                    </span>
                    <StatusPill tone={PLACED[t.result][0]}>{PLACED[t.result][1]}</StatusPill>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </div>

        <aside className="space-y-4">
          <Card className="p-4">
            <div className="flex items-center gap-3.5">
              <Score value={h?.health.score ?? account.healthScore} size="lg" label="Health score" />
              <div className="min-w-0">
                <p className="text-[13px] font-semibold text-foreground">Health score</p>
                <p className="truncate text-xs text-muted-foreground">{account.email}</p>
              </div>
            </div>
            <ul className="mt-4 space-y-1.5 text-xs">
              {(h?.health.factors ?? []).map((f) => (
                <li key={f.label} className="flex justify-between gap-2">
                  <span className="text-secondary-foreground">{f.label}</span>
                  <span className={cn("font-medium tabular", f.impact < 0 ? "text-warning" : "text-success")}>
                    {f.impact > 0 ? "+" : ""}
                    {f.impact}
                  </span>
                </li>
              ))}
              {h && h.health.factors.length === 0 && <li className="text-muted-foreground">No problems found.</li>}
            </ul>
            {h && (
              <div className="mt-4 grid grid-cols-3 gap-2 border-t pt-3 text-center">
                <p className="col-span-3 text-left text-[11px] text-subtle-foreground">In the last 30 days</p>
                {(
                  [
                    ["Sent", h.health.stats.sent],
                    ["Came back", h.health.stats.bounced],
                    ["Replies", h.health.stats.replies],
                  ] as const
                ).map(([k, v]) => (
                  <div key={k}>
                    <p className="text-[15px] font-semibold tabular text-foreground">{v}</p>
                    <p className="text-[11px] text-subtle-foreground">{k}</p>
                  </div>
                ))}
              </div>
            )}
          </Card>
          <Card className="p-4">
            <p className="flex items-center gap-1.5 text-[13px] font-semibold text-foreground">
              <Flame className="size-4 text-warning" /> Slow start
            </p>
            {account.warmupEnabled ? (
              <>
                <p className="mt-1.5 text-xs leading-relaxed text-muted-foreground">
                  Day {account.warmupDay ?? 1}: up to <span className="font-semibold text-foreground">{account.todayLimit}</span> emails a day now, growing about 20% a day until {account.dailyLimit}.
                </p>
                <Progress value={warm} className="mt-3" aria-label="Slow start progress" />
              </>
            ) : (
              <p className="mt-1.5 text-xs text-muted-foreground">Off. Up to {account.todayLimit} emails a day.</p>
            )}
            <p className="mt-3 text-[11px] text-subtle-foreground">{account.sentToday} sent in the last 24 hours. Change limits in Settings.</p>
          </Card>
          <Card className="overflow-hidden">
            <CardHeader title="Do not contact" subtitle="Miso never writes to these addresses" />
            <form onSubmit={blockAddress} className="flex gap-2 border-b p-3">
              <div className="min-w-0 flex-1">
                <Input aria-label="Address to add" type="email" required value={block} onChange={(e) => setBlock(e.target.value)} placeholder="someone@company.com" />
              </div>
              <Button type="submit" variant="secondary" size="sm" loading={busy === "block"} disabled={!block} aria-label="Add to the list" className="h-8">
                <Plus /> Add
              </Button>
            </form>
            {h && h.suppressions.length === 0 && <p className="px-4 py-5 text-xs text-muted-foreground">Nobody yet. Addresses that come back, and people who ask us to stop, are added on their own.</p>}
            {h && h.suppressions.length > 0 && (
              <ul className="max-h-72 divide-y overflow-y-auto">
                {h.suppressions.map((b) => (
                  <li key={b.id} className="flex items-center gap-2 px-4 py-2">
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-xs text-secondary-foreground" title={b.email}>
                        {b.email}
                      </p>
                      <p className="text-[11px] text-subtle-foreground">{BLOCKED[b.reason]}</p>
                    </div>
                    {canUnblock(b) && (
                      <Button size="sm" variant="ghost" aria-label={`Take ${b.email} off the list`} loading={busy === b.id} onClick={() => void act(b.id, () => del(`/mailboxes/suppressions/${b.id}`), `${b.email} can be emailed again`)}>
                        <X />
                      </Button>
                    )}
                  </li>
                ))}
              </ul>
            )}
            {h?.suppressions.length === 100 && <p className="border-t px-4 py-2 text-[11px] text-subtle-foreground">The latest 100</p>}
          </Card>
        </aside>
      </div>
    </>
  );
}
