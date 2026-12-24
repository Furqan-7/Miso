"use client";

import Link from "next/link";
import type { ReactNode } from "react";
import type { Job } from "@/app/types/api";
import { Badge, plural, Score, timeAgo } from "../common";
import { GHOST } from "./GhostCard";

export const SOURCE_LABEL: Record<string, string> = {
  greenhouse: "Greenhouse",
  lever: "Lever",
  ashby: "Ashby",
  workable: "Workable",
  remotive: "Remotive",
  remoteok: "RemoteOK",
  hn: "HN Who's Hiring",
  yc: "YC",
  wellfound: "Wellfound",
  x: "X",
  linkedin: "LinkedIn",
  manual: "Added by you",
  extension: "Extension",
};

const PER = { hour: "an hour", day: "a day", week: "a week", month: "a month", year: "a year" } as const;

/** "₹18L–24L a year". Without a period when the post doesn't give one. */
export function salary(job: Pick<Job, "salaryMin" | "salaryMax" | "currency" | "salaryPeriod">) {
  if (!job.salaryMin && !job.salaryMax) return null;
  const f = (n: number) => (n >= 100000 && job.currency === "INR" ? `${(n / 100000).toFixed(1).replace(/\.0$/, "")}L` : n >= 1000 ? `${Math.round(n / 1000)}k` : String(n));
  const sym = { INR: "₹", EUR: "€", GBP: "£", USD: "$" }[job.currency ?? ""] ?? (job.currency ? `${job.currency} ` : "");
  const amount = job.salaryMin && job.salaryMax && job.salaryMin !== job.salaryMax ? `${sym}${f(job.salaryMin)}–${f(job.salaryMax)}` : `${sym}${f((job.salaryMax ?? job.salaryMin)!)}`;
  return job.salaryPeriod ? `${amount} ${PER[job.salaryPeriod]}` : amount;
}

/** One job as a dense list row: score ring, title, company, why it matches, where it was found. */
export function JobCard({ job, actions }: { job: Job; actions?: ReactNode }) {
  const pay = salary(job);
  const ghost = job.ghost && GHOST[job.ghost.level];
  const closed = job.match && !job.match.eligible;
  return (
    <div className="group flex gap-3.5 px-4 py-3.5 transition-colors hover:bg-accent/30">
      <Score value={job.match?.score ?? 0} size="sm" />
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <Link href={`/jobs/${job.id}`} className="text-[14px] font-medium text-foreground hover:underline">
            {job.title}
          </Link>
          {job.isHiringPost && <Badge tone="info">Hiring post</Badge>}
          {ghost && job.ghost!.level !== "unsure" && <Badge tone={ghost.tone}>{ghost.label}</Badge>}
          {job.scamScore >= 25 && <Badge tone={job.scamScore >= 50 ? "bad" : "warn"}>Possible scam</Badge>}
        </div>
        <p className="mt-0.5 text-[13px] text-muted-foreground">
          {job.companyId ? (
            <Link href={`/companies/${job.companyId}`} className="text-secondary-foreground hover:underline">
              {job.companyName}
            </Link>
          ) : (
            job.companyName
          )}
          {job.location && <> · {job.location}</>}
          {pay && <> · {pay}</>}
        </p>
        {closed ? (
          <p className="mt-1.5 text-xs text-warning">You probably can&apos;t apply: {job.match!.ineligibleReason ?? "it's closed to your country"}</p>
        ) : job.match?.reasons?.length ? (
          <p className="mt-1.5 line-clamp-1 text-xs text-subtle-foreground">{job.match.reasons.slice(0, 3).join(" · ")}</p>
        ) : null}
        <div className="mt-2 flex flex-wrap items-center gap-1.5">
          {job.youKnow ? <Badge tone="violet">You know {plural(job.youKnow, "person", "people")} here</Badge> : null}
          {job.replyScore?.known && <Badge tone="ok">{job.replyScore.text.replace(/\.$/, "")}</Badge>}
          {job.remote && <Badge tone="brand">Remote</Badge>}
          {job.employmentType && <Badge>{job.employmentType.replace("_", " ")}</Badge>}
          {job.company?.size && <Badge>{job.company.size}</Badge>}
          {job.sources.map((s) => (
            <Badge key={s.url} tone="neutral" className="bg-transparent">
              {SOURCE_LABEL[s.source] ?? s.source}
            </Badge>
          ))}
          <span className="text-[11px] text-subtle-foreground">{timeAgo(job.postedAt ?? job.createdAt)}</span>
        </div>
      </div>
      {actions && <div className="flex shrink-0 items-start gap-1.5">{actions}</div>}
    </div>
  );
}
