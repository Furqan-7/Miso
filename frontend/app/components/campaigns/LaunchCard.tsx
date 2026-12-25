"use client";

import { LoaderCircle } from "lucide-react";
import { Card, Note, plural } from "@/app/components/common";
import { Progress } from "@/app/components/ui/progress";
import type { Campaign } from "@/app/types/api";

/** How far the campaign is with writing its emails, and which companies it left out and why. */
export function LaunchCard({ campaign }: { campaign: Campaign }) {
  const { launchStatus: status, launchProgress: p } = campaign;
  if (status === "idle") return null;
  const byReason = new Map<string, string[]>();
  for (const s of p.skipped) byReason.set(s.reason, [...(byReason.get(s.reason) ?? []), s.company]);
  const skipped = byReason.size > 0 && (
    <details className="text-xs text-muted-foreground">
      <summary className="cursor-pointer hover:text-foreground">Left out {plural(p.skipped.length, "company", "companies")}: see why</summary>
      <ul className="mt-2 grid gap-1.5">
        {[...byReason].map(([reason, companies]) => (
          <li key={reason} className="leading-relaxed">
            <span className="text-secondary-foreground">{reason[0].toUpperCase() + reason.slice(1)}:</span> {companies.join(", ")}
          </li>
        ))}
      </ul>
    </details>
  );
  if (status === "running") {
    return (
      <Card className="mb-4 grid gap-3 p-4">
        <div className="flex items-center gap-2 text-[13px]">
          <LoaderCircle className="size-4 animate-spin text-muted-foreground" />
          <p className="font-medium text-foreground">
            Writing emails: {p.done} of {plural(p.total, "company", "companies")} done
          </p>
          <span className="ml-auto text-xs tabular text-muted-foreground">{plural(p.created, "email")} so far</span>
        </div>
        <Progress value={p.total ? (p.done / p.total) * 100 : 0} />
        <p className="text-xs text-subtle-foreground">{p.now ? `Now: ${p.now}. ` : ""}You can leave this page. We&apos;ll tell you when it&apos;s done.</p>
        {skipped}
      </Card>
    );
  }
  if (!p.error && !skipped) return null;
  return (
    <div className="mb-4">
      <Note tone={status === "failed" || p.error ? "warn" : "neutral"} title={p.error}>
        {skipped}
      </Note>
    </div>
  );
}
