"use client";

import { ArrowLeft, Bookmark, BookmarkCheck, ChevronDown, ExternalLink, Info, OctagonAlert, Sparkles, Users } from "lucide-react";
import Link from "next/link";
import { use, useState } from "react";
import { payText } from "shared";
import { PeopleYouKnow } from "@/app/components/companies/PeopleYouKnow";
import { ProofCard } from "@/app/components/companies/ProofCard";
import { Badge, Button, Card, CardHeader, Empty, ErrorNote, LinkButton, Loading, Note, PageHeader, Score, Sign } from "@/app/components/common";
import { ApplyCard } from "@/app/components/jobs/ApplyCard";
import { GhostCard } from "@/app/components/jobs/GhostCard";
import { SOURCE_LABEL } from "@/app/components/jobs/JobCard";
import { ContactRow } from "@/app/components/outreach/ContactRow";
import { buttonVariants } from "@/app/components/ui/button";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/app/components/ui/collapsible";
import { useAction } from "@/app/hooks/useAction";
import { useApi } from "@/app/hooks/useApi";
import { cn } from "@/app/lib/utils";
import { post } from "@/app/services/api";
import type { JobDetail as Detail } from "@/app/types/api";

interface Opinion {
  score: number;
  reasons: string[];
  concerns: string[];
  source: "ai" | "fallback";
}

/** The yearly amount, when the post gives it by the hour or month. */
function yearly({ job, yearlyPay }: Detail) {
  if (!yearlyPay || !job.salaryPeriod || job.salaryPeriod === "year") return null;
  return payText({ salaryMin: yearlyPay.min, salaryMax: yearlyPay.max, currency: yearlyPay.currency, salaryPeriod: "year" });
}

/** An introduction, or a page made for the company: open when there's something in it already, folded away until then. */
function StandOut({ detail: { job, connections, intros, proof }, company, onChanged }: { detail: Detail; company: NonNullable<Detail["company"]>; onChanged: () => Promise<boolean> }) {
  // Decided once, so nothing jumps while somebody works in here
  const [inUse] = useState({ people: connections.length + intros.length > 0, page: proof !== null });
  const people = <PeopleYouKnow company={company} jobId={job.id} connections={connections} intros={intros} onChanged={onChanged} />;
  const page = <ProofCard company={company} jobId={job.id} page={proof} onChanged={onChanged} />;
  return (
    <>
      {inUse.people && people}
      {inUse.page && page}
      {!(inUse.people && inUse.page) && (
        <Collapsible>
          <CollapsibleTrigger className="group flex w-full items-center justify-between gap-3 rounded-xl border bg-card px-4 py-3 text-left hover:border-border-strong">
            <span>
              <span className="block text-[13px] font-medium text-foreground">Want to stand out more?</span>
              <span className="mt-0.5 block text-xs text-muted-foreground">{[!inUse.people && "Ask somebody you know for an introduction", !inUse.page && `make a page for ${company.name}`].filter(Boolean).join(", or ").replace(/^m/, "M")}.</span>
            </span>
            <ChevronDown className="size-4 shrink-0 text-muted-foreground transition-transform group-data-[state=open]:rotate-180" />
          </CollapsibleTrigger>
          <CollapsibleContent className="space-y-4 pt-4">
            {!inUse.people && people}
            {!inUse.page && page}
          </CollapsibleContent>
        </Collapsible>
      )}
    </>
  );
}

export default function JobPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const { data, loading, error, reload } = useApi<Detail>(`/jobs/${id}`);
  const { busy, run } = useAction({ toastErrors: true });
  const [opinion, setOpinion] = useState<Opinion | null>(null);

  if (loading && !data) return <Loading />;
  if (!data) return <ErrorNote>{error ?? "Not found"}</ErrorNote>;
  const { job, match, company, contacts } = data;
  const saved = match?.status === "saved";
  const pay = [payText(job), yearly(data) && `about ${yearly(data)}`].filter(Boolean).join(", ");

  return (
    <>
      <Link href="/jobs" className="mb-3 inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground">
        <ArrowLeft className="size-3.5" /> All jobs
      </Link>
      <PageHeader
        title={job.title}
        subtitle={
          <>
            {company ? (
              <Link href={`/companies/${company.id}`} className="text-secondary-foreground hover:underline">
                {job.companyName}
              </Link>
            ) : (
              job.companyName
            )}
            {job.location ? ` · ${job.location}` : ""}
            {pay && ` · ${pay}`}
          </>
        }
        actions={
          <>
            <a href={job.url} target="_blank" rel="noreferrer" className={cn(buttonVariants({ variant: "outline" }), "bg-transparent")}>
              <ExternalLink /> Open posting
            </a>
            {match?.status !== "applied" && (
              <Button variant="secondary" loading={busy === "save"} onClick={() => run("save", () => post(`/jobs/${job.id}/status`, { status: saved ? "new" : "saved" }), saved ? "Not saved any more. It's still in your tracker" : "Saved to your tracker").then(reload)}>
                {saved ? <BookmarkCheck /> : <Bookmark />} {saved ? "Saved" : "Save"}
              </Button>
            )}
          </>
        }
      />

      <div className="mb-4 grid gap-3 empty:hidden">
        {error && <ErrorNote>{error}</ErrorNote>}
        {job.scamScore >= 25 && (
          <Note tone="bad" icon={<OctagonAlert />} title={`This posting has signs of a scam (${job.scamScore}/100)`}>
            <ul className="mt-1 list-disc space-y-0.5 pl-4 text-xs">
              {job.scamReasons.map((r) => (
                <li key={r}>{r}</li>
              ))}
            </ul>
            <p className="mt-2 text-xs">Never pay to apply, and never share bank or ID documents before an offer.</p>
          </Note>
        )}
        {match && !match.eligible && (
          <Note tone="warn" title="You probably can't apply for this one">
            {match.ineligibleReason ?? "It's closed to people in your country"}. If that&apos;s wrong, set the countries where you can work in{" "}
            <Link href="/settings?tab=search" className="underline underline-offset-2">
              Settings
            </Link>
            .
          </Note>
        )}
        {match?.eligible && match.headsUp && (
          <Note icon={<Info />} title="Check this before you apply">
            {match.headsUp}
          </Note>
        )}
      </div>

      <div className="grid gap-4 lg:grid-cols-[1fr_320px]">
        <div className="min-w-0 space-y-4">
          <ApplyCard jobId={job.id} onChanged={reload} />
          <Card className="overflow-hidden">
            <CardHeader
              title="People to contact"
              subtitle={company ? "Founders and CTOs first at startups; hiring managers and recruiters at bigger companies" : undefined}
              action={
                company && (
                  <LinkButton href={`/companies/${company.id}`} variant="ghost" size="sm">
                    <Users /> Find more
                  </LinkButton>
                )
              }
            />
            {contacts.length ? (
              <div className="divide-y">
                {contacts.map((c) => (
                  <ContactRow key={c.id} contact={c} jobs={[job]} onChange={reload} />
                ))}
              </div>
            ) : (
              <Empty
                icon={<Users className="size-4" />}
                title="No contacts yet"
                body={company ? "Open the company page to look for the founder, CTO or recruiter." : "We don't know which company this is, so we can't look for people there."}
                action={
                  company && (
                    <LinkButton href={`/companies/${company.id}`} variant="secondary" size="sm">
                      Find people
                    </LinkButton>
                  )
                }
              />
            )}
          </Card>
          {company && <StandOut detail={data} company={company} onChanged={reload} />}
          <Card>
            <CardHeader title="Job description" />
            <div className="prose-plain max-h-[32rem] overflow-y-auto p-4 text-[13px] leading-relaxed text-secondary-foreground">{job.description || "The post has no description. Open the posting to read it."}</div>
          </Card>
        </div>

        <aside className="space-y-4">
          <Card className="p-4">
            <div className="flex items-center gap-3.5">
              <Score value={match?.score ?? 0} size="lg" />
              <div>
                <p className="text-[13px] font-semibold text-foreground">Match score</p>
                <p className="text-xs text-muted-foreground">{match ? "How well this fits your profile" : "Not scored yet"}</p>
              </div>
            </div>
            {match && (
              <>
                <ul className="mt-4 space-y-2 text-xs text-secondary-foreground">
                  {match.reasons.filter((r) => !r.startsWith("Gaps: ")).map((r) => (
                    <li key={r} className="flex gap-2">
                      <Sign good={!match.concerns.includes(r)} /> {r}
                    </li>
                  ))}
                </ul>
                {match.missingSkills.length > 0 && (
                  <div className="mt-4">
                    <p className="mb-1.5 text-[11px] font-medium uppercase tracking-wide text-subtle-foreground">Skills you don&apos;t list</p>
                    <div className="flex flex-wrap gap-1.5">
                      {match.missingSkills.map((s) => (
                        <Badge key={s} tone="warn">
                          {s}
                        </Badge>
                      ))}
                    </div>
                  </div>
                )}
              </>
            )}
            <Button
              className="mt-4 w-full"
              variant="secondary"
              loading={busy === "ai"}
              onClick={() =>
                run("ai", async () => {
                  setOpinion(await post<Opinion>(`/jobs/${job.id}/ai-match`));
                  await reload();
                })
              }
            >
              <Sparkles /> Ask AI for a second opinion
            </Button>
            {opinion && (
              <div className="mt-3 rounded-lg border bg-muted/40 p-3 text-xs">
                <p className="font-medium text-foreground">
                  {opinion.source === "ai" ? `AI score ${opinion.score}` : `Score ${opinion.score}`}
                  {opinion.source === "fallback" && <span className="font-normal text-subtle-foreground"> · by our own rules, the AI wasn&apos;t available</span>}
                </p>
                <ul className="mt-1.5 space-y-1">
                  {opinion.reasons.map((r) => (
                    <li key={r} className="text-secondary-foreground">
                      + {r}
                    </li>
                  ))}
                  {opinion.concerns.map((r) => (
                    <li key={r} className="text-muted-foreground">
                      – {r}
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </Card>
          <GhostCard jobId={job.id} ghost={data.ghost} replyScore={data.replyScore} onChecked={reload} />
          <Card className="p-4 text-xs">
            <p className="mb-2 text-[11px] font-medium uppercase tracking-wide text-subtle-foreground">Found on</p>
            <ul className="space-y-1.5">
              {job.sources.map((s) => (
                <li key={s.url}>
                  <a href={s.url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1.5 text-secondary-foreground hover:text-foreground">
                    {SOURCE_LABEL[s.source] ?? s.source} <ExternalLink className="size-3 text-subtle-foreground" />
                  </a>
                </li>
              ))}
            </ul>
            {company?.product && (
              <p className="mt-4 leading-relaxed text-muted-foreground">
                <span className="font-medium text-foreground">Product: </span>
                {company.product}
              </p>
            )}
            {company && company.techStack.length > 0 && (
              <div className="mt-3 flex flex-wrap gap-1.5">
                {company.techStack.slice(0, 10).map((t) => (
                  <Badge key={t}>{t}</Badge>
                ))}
              </div>
            )}
          </Card>
        </aside>
      </div>
    </>
  );
}
