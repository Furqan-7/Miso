"use client";

import { Check, ExternalLink } from "lucide-react";
import { useSearchParams } from "next/navigation";
import { useEffect } from "react";
import type { Plan, PlanLimits } from "shared";
import { useSession } from "@/app/(app)/AppShell";
import { useAction } from "@/app/hooks/useAction";
import { useApi } from "@/app/hooks/useApi";
import { cn } from "@/app/lib/utils";
import { post } from "@/app/services/api";
import { Badge, Button, Card, ErrorNote, LinkButton, Loading, Note, plural } from "../common";
import { Progress } from "../ui/progress";

type Offer = PlanLimits & { id: Plan };
interface Billing {
  plan: Plan;
  plans: Offer[];
  usage: Record<string, { used: number; limit: number; period: "day" | "month" | "ever" }>;
  /** People can pay on this server. */
  payments: boolean;
  /** Somebody's own copy for trying things out: plans change with a click. */
  freeSwitch: boolean;
  subscription: { status: string; renewsAt: string | null; endsAt: string | null; payBy: string | null } | null;
}

const USAGE: Record<string, string> = { sends: "Emails sent", ai_drafts: "AI emails", verifications: "Address checks", ai_actions: "Other AI jobs", discoveries: "Job searches" };
const PERIOD = { day: "Today", month: "This month", ever: "In your trial" };

const included = (p: Offer) => [
  `${p.dailySends} emails a day from ${plural(p.mailboxes, "mailbox", "mailboxes")}`,
  p.aiPer === "ever" ? `${p.aiEmails} emails written by the AI, to see if you like them` : `${p.aiEmails} emails written by the AI each month. Follow-ups, cover letters and tailored resumes count too`,
  `${p.emailVerificationsPerMonth.toLocaleString("en-US")} address checks a month`,
  p.autopilot ? "Emails to many companies at once, subject line tests, and autopilot once you've earned it" : "You approve every email",
  ...(p.whatsappNotifications ? ["Replies on WhatsApp"] : []),
];

const day = (iso: string) => new Date(iso).toLocaleDateString("en-US", { day: "numeric", month: "long", year: "numeric" });

/** How their paid plan stands, with the way to Stripe's page for the card, the bills and cancelling. */
function Subscription({ s, busy, manage }: { s: NonNullable<Billing["subscription"]>; busy: boolean; manage: () => void }) {
  const open = s.status === "unpaid" || s.status === "paused";
  const over = !open && !["active", "trialing", "past_due"].includes(s.status);
  const button = (label: string) => (
    <Button size="sm" variant="secondary" loading={busy} onClick={manage}>
      {label} <ExternalLink />
    </Button>
  );
  if (s.payBy || open)
    return (
      <Note tone="bad" title={s.payBy ? "Your last payment didn’t go through" : "A bill is still open"} action={button("Check card or pay")}>
        {s.payBy ? `Check your card or pay the open bill by ${day(s.payBy)}. After that, your account goes back to the trial.` : "Pay it and you have Pro again."}
      </Note>
    );
  return (
    <Card className="flex flex-wrap items-center justify-between gap-3 p-5 text-[13px] text-secondary-foreground">
      <p>{over ? "You’ve had Pro before. Your bills are still there." : s.endsAt ? `Pro ends on ${day(s.endsAt)}. You won’t be charged again.` : s.renewsAt ? `Pro renews on ${day(s.renewsAt)}. You can cancel at any time and keep it until then.` : "You have Pro."}</p>
      {button(over ? "See your bills" : s.endsAt ? "Keep Pro or see bills" : "Manage or cancel")}
    </Card>
  );
}

export function PlanTab() {
  const back = useSearchParams().get("paid");
  const { reload: reloadSession } = useSession();
  const { data, error: loadError, reload } = useApi<Billing>("/billing");
  const { busy, error, run } = useAction();
  const toStripe = (page: "checkout" | "manage") =>
    run(page, async () => {
      window.location.assign((await post<{ url: string }>(`/billing/${page}`)).url);
      await new Promise((r) => setTimeout(r, 5000)); // the button keeps turning until the page is there
    });
  useEffect(() => {
    if (!back) return;
    window.history.replaceState(null, "", "/settings?tab=plan");
    void run("refresh", async () => {
      await post("/billing/refresh");
      await Promise.all([reload(), reloadSession()]);
    });
    // Once, when they come back from Stripe's page
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [back]);
  if (!data) return <Card>{loadError ? <div className="p-5"><ErrorNote>{loadError}</ErrorNote></div> : <Loading />}</Card>;
  return (
    <div className="space-y-3">
      <Card className="grid gap-5 p-5 sm:grid-cols-2 lg:grid-cols-5">
        {Object.entries(data.usage).map(([k, u]) => (
          <div key={k}>
            <p className="text-xs text-muted-foreground">{USAGE[k] ?? k}</p>
            <p className="mt-1.5 text-[20px] font-semibold tracking-tight tabular text-foreground">
              {u.used.toLocaleString("en-US")}
              <span className="text-[13px] font-normal text-subtle-foreground"> / {u.limit.toLocaleString("en-US")}</span>
            </p>
            <Progress value={Math.min(100, (u.used / Math.max(u.limit, 1)) * 100)} className="mt-2" aria-label={`${USAGE[k] ?? k}: ${u.used} of ${u.limit}`} />
            <p className="mt-1.5 text-[11px] text-subtle-foreground">{PERIOD[u.period]}</p>
          </div>
        ))}
      </Card>
      {error && <ErrorNote>{error}</ErrorNote>}
      {data.subscription && data.payments && <Subscription s={data.subscription} busy={busy === "manage"} manage={() => toStripe("manage")} />}
      {data.plan === "college" ? (
        <Card className="flex flex-wrap items-center justify-between gap-3 p-5 text-[13px] text-secondary-foreground">
          Your college provides your plan. If you leave its group, your account goes back to the trial.
          <LinkButton href="/org" size="sm" variant="secondary">
            See your college
          </LinkButton>
        </Card>
      ) : (
        <div className="grid gap-3 md:grid-cols-2">
          {data.plans
            .filter((p) => p.id !== "college")
            .map((p) => (
              <Card key={p.id} className={cn("flex flex-col p-5", data.plan === p.id && "border-foreground/40")}>
                <div className="flex items-center justify-between">
                  <p className="text-[15px] font-semibold text-foreground">{p.label}</p>
                  {data.plan === p.id && <Badge tone="ok">Current plan</Badge>}
                </div>
                <p className="mt-2">
                  <span className="text-[28px] font-semibold tracking-tight tabular text-foreground">${p.priceMonthlyUsd}</span>
                  <span className="text-xs text-muted-foreground"> / month</span>
                </p>
                <ul className="mb-4 mt-3 space-y-1.5 text-xs text-secondary-foreground">
                  {included(p).map((t) => (
                    <li key={t} className="flex gap-2">
                      <Check className="mt-px size-3.5 shrink-0 text-success" /> {t}
                    </li>
                  ))}
                </ul>
                {data.plan !== p.id && p.id === "pro" && data.payments && !["unpaid", "paused"].includes(data.subscription?.status ?? "") && (
                  <div className="mt-auto">
                    <Button variant="primary" className="w-full" loading={busy === "checkout"} onClick={() => toStripe("checkout")}>
                      Get Pro
                    </Button>
                    <p className="mt-2 text-center text-[11px] text-subtle-foreground">You pay on Stripe’s page, plus any taxes. Cancel at any time.</p>
                  </div>
                )}
                {data.plan !== p.id && p.id === "pro" && !data.payments && !data.freeSwitch && <p className="mt-auto text-[13px] text-muted-foreground">Coming soon. You can’t pay here yet.</p>}
                {data.plan !== p.id && data.freeSwitch && (
                  <Button
                    variant={p.priceMonthlyUsd > 0 ? "primary" : "secondary"}
                    className="mt-auto w-full"
                    loading={busy === p.id}
                    onClick={() =>
                      run(
                        p.id,
                        async () => {
                          await post("/billing/plan", { plan: p.id });
                          await Promise.all([reload(), reloadSession()]);
                        },
                        `Switched to ${p.label}`,
                      )
                    }
                  >
                    Switch to {p.label}
                  </Button>
                )}
              </Card>
            ))}
          <Card className="flex flex-wrap items-center justify-between gap-3 p-5 text-[13px] text-secondary-foreground md:col-span-2">
            <p>
              <span className="font-medium text-foreground">Studying?</span> If your college uses Miso, its invite code gives you the college plan.
            </p>
            <LinkButton href="/org" size="sm" variant="secondary">
              Join or set up a college
            </LinkButton>
          </Card>
        </div>
      )}
    </div>
  );
}
