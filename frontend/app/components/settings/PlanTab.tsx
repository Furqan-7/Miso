"use client";

import { Check } from "lucide-react";
import { useSession } from "@/app/(app)/AppShell";
import { useAction } from "@/app/hooks/useAction";
import { useApi } from "@/app/hooks/useApi";
import { cn } from "@/app/lib/utils";
import { post } from "@/app/services/api";
import { Badge, Button, Card, ErrorNote, LinkButton, Loading, plural } from "../common";
import { Progress } from "../ui/progress";

interface Plan {
  id: "free" | "pro" | "college";
  label: string;
  priceMonthlyUsd: number;
  dailySends: number;
  monthlyAiDrafts: number;
  emailVerificationsPerMonth: number;
  aiActionsPerDay: number;
  mailboxes: number;
  autopilot: boolean;
  whatsappNotifications: boolean;
}
interface Billing {
  plan: Plan["id"];
  plans: Plan[];
  usage: Record<string, { used: number; limit: number; period: "day" | "month" }>;
}

const USAGE: Record<string, string> = { sends: "Emails sent", ai_drafts: "AI drafts", verifications: "Address checks", ai_actions: "Other AI work", discoveries: "Job searches" };

const included = (p: Plan) => [
  `${p.dailySends} emails a day from ${plural(p.mailboxes, "mailbox", "mailboxes")}`,
  `${p.monthlyAiDrafts.toLocaleString("en-US")} AI drafts a month`,
  `${p.emailVerificationsPerMonth.toLocaleString("en-US")} address checks a month`,
  p.autopilot ? "Bulk campaigns, A/B tests and autopilot, once you've earned it" : "You approve every email",
  ...(p.whatsappNotifications ? ["Replies on WhatsApp"] : []),
];

export function PlanTab() {
  const { reload: reloadSession } = useSession();
  const { data, error: loadError, reload } = useApi<Billing>("/billing");
  const { busy, error, run } = useAction();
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
            <p className="mt-1.5 text-[11px] text-subtle-foreground">{u.period === "day" ? "Today" : "This month"}</p>
          </div>
        ))}
      </Card>
      {error && <ErrorNote>{error}</ErrorNote>}
      {data.plan === "college" ? (
        <Card className="flex flex-wrap items-center justify-between gap-3 p-5 text-[13px] text-secondary-foreground">
          Your college provides your plan. If you leave its group, your account goes back to Free.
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
                {data.plan !== p.id && (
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
