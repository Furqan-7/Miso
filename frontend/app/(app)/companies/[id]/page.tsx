"use client";

import { ExternalLink, GraduationCap, Newspaper, OctagonAlert, RefreshCw, Search, UserPlus, Users } from "lucide-react";
import Link from "next/link";
import type { ReplyScore } from "shared";
import { use, useState } from "react";
import { PeopleYouKnow } from "@/app/components/companies/PeopleYouKnow";
import { ProofCard } from "@/app/components/companies/ProofCard";
import { Badge, Button, Card, CardHeader, Empty, ErrorNote, initials, Input, Loading, Note, plural, timeAgo } from "@/app/components/common";
import { GHOST } from "@/app/components/jobs/GhostCard";
import { ContactRow } from "@/app/components/outreach/ContactRow";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/app/components/ui/dialog";
import { useAction } from "@/app/hooks/useAction";
import { useApi } from "@/app/hooks/useApi";
import { post } from "@/app/services/api";
import type { Company, Connection, Contact, Intro, Job, ProofPage } from "@/app/types/api";

interface CompanyResp {
  company: Company;
  contacts: Contact[];
  jobs: Job[];
  funding: { id: string; title: string; url: string; amount: string | null; round: string | null }[];
  /** People there who went to the user's college. */
  referrals: Contact[];
  /** Classmates in the user's placement cell who worked there. */
  alumni: { name: string; title: string }[];
  connections: Connection[];
  intros: Intro[];
  replyScore: ReplyScore | null;
  warning: { title: string; url?: string } | null;
  proof: ProofPage | null;
}

const SIZE = { startup: "Startup", scaleup: "Scale-up", mnc: "MNC" } as Record<string, string>;
const NOBODY = { name: "", title: "", email: "", linkedinUrl: "" };

export default function CompanyPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const { data, loading, error, reload } = useApi<CompanyResp>(`/companies/${id}`);
  const { busy, run } = useAction({ toastErrors: true });
  const adding = useAction();
  const [note, setNote] = useState<string | null>(null);
  const [add, setAdd] = useState(NOBODY);
  const [showAdd, setShowAdd] = useState(false);

  if (loading && !data) return <Loading />;
  if (!data) return <ErrorNote>{error ?? "Not found"}</ErrorNote>;
  const { company, contacts, jobs, funding, referrals } = data;
  const open = jobs.filter((j) => !j.closedAt);
  const onlyJob = open.length === 1 ? open[0].id : undefined;

  const research = () => run("research", () => post<{ fresh?: boolean }>(`/companies/${id}/research`), (r) => (r.fresh ? "This was refreshed less than an hour ago" : "Research card updated")).then(reload);
  const findPeople = () =>
    run("people", () => post<{ contacts: Contact[]; note: string | null }>(`/companies/${id}/find-people`), (r) => (r.contacts.length ? `Found ${plural(r.contacts.length, "person", "people")}` : "We didn't find anyone on their site, GitHub or job posts")).then((r) => {
      setNote(r?.note ?? null);
      return reload();
    });
  const addPerson = async (e: React.FormEvent) => {
    e.preventDefault();
    const r = await adding.run(
      "add",
      () => post<{ contact: Contact }>(`/companies/${id}/contacts`, { name: add.name, title: add.title || undefined, email: add.email || undefined, linkedinUrl: add.linkedinUrl || undefined }),
      ({ contact: c }) => (!c.email ? "Added. We couldn't work out an email address" : c.emailStatus === "valid" ? "Added, and their address is confirmed" : "Added. Their address isn't confirmed yet"),
    );
    if (!r) return;
    setAdd(NOBODY);
    setShowAdd(false);
    void reload();
  };

  const facts = [
    ["Industry", company.industry],
    ["Stage", company.fundingStage],
    ["Size", company.size ? SIZE[company.size] : null],
    ["Team", company.teamSize ? `${company.teamSize} people` : null],
    ["Location", company.location],
  ].filter((f): f is [string, string] => Boolean(f[1]));
  const site = company.website && (
    <a href={company.website} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 hover:text-foreground">
      {company.domain} <ExternalLink className="size-3" />
    </a>
  );
  const intro = [site || company.domain, company.location, company.size && SIZE[company.size]].filter(Boolean);

  return (
    <>
      <div className="mb-6 flex flex-col gap-4 md:flex-row md:items-end md:justify-between">
        <div className="flex items-center gap-3.5">
          <span className="flex size-12 shrink-0 items-center justify-center rounded-xl border bg-gradient-to-br from-muted to-card text-sm font-semibold text-foreground">{initials(company.name)}</span>
          <div className="min-w-0">
            <h1 className="display text-[22px] text-foreground">{company.name}</h1>
            <p className="mt-0.5 flex flex-wrap items-center gap-x-2 text-[13px] text-muted-foreground">
              {intro.map((part, i) => (
                <span key={i}>
                  {i > 0 && "· "}
                  {part}
                </span>
              ))}
            </p>
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="secondary" loading={busy === "research"} onClick={research}>
            <RefreshCw /> Refresh research
          </Button>
          <Button variant={contacts.length ? "secondary" : "primary"} loading={busy === "people"} disabled={!company.domain} title={company.domain ? undefined : "We don't know this company's website, so we can't look for people there"} onClick={findPeople}>
            <Search /> Find people &amp; emails
          </Button>
        </div>
      </div>

      <div className="mb-4 grid gap-3 empty:hidden">
        {error && <ErrorNote>{error}</ErrorNote>}
        {data.warning && (
          <Note tone="warn" icon={<OctagonAlert />} title="This may be a bad moment to write to them">
            {data.warning.url ? (
              <a href={data.warning.url} target="_blank" rel="noreferrer" className="underline underline-offset-2">
                {data.warning.title}
              </a>
            ) : (
              data.warning.title
            )}
          </Note>
        )}
        {note && <Note>{note}</Note>}
      </div>

      <div className="grid gap-4 lg:grid-cols-[1fr_320px]">
        <div className="min-w-0 space-y-4">
          <Card className="overflow-hidden">
            <CardHeader
              title="People"
              subtitle={company.emailPattern ? `They seem to write addresses as ${company.emailPattern}@${company.domain} (${Math.round(company.emailPatternConfidence * 100)}% sure)` : "Every address says where it comes from and whether it's confirmed"}
              action={
                <Button size="sm" variant="secondary" onClick={() => setShowAdd(true)}>
                  <UserPlus /> Add person
                </Button>
              }
            />
            {contacts.length ? (
              <div className="divide-y">
                {contacts.map((c, i) => (
                  <ContactRow key={c.id} contact={c} jobs={open} main={i === 0} onChange={reload} />
                ))}
              </div>
            ) : (
              <Empty icon={<Users className="size-4" />} title="No people yet" body={company.domain ? "Click “Find people & emails” to search the company site, GitHub and job posts." : "We don't know this company's website. Add a person you know works there."} />
            )}
          </Card>

          <PeopleYouKnow company={company} jobId={onlyJob} connections={data.connections} intros={data.intros} classmates={data.alumni} onChanged={reload} />
          <ProofCard company={company} jobId={onlyJob} page={data.proof} onChanged={reload} />

          <Card className="overflow-hidden">
            <CardHeader title="Jobs" subtitle={jobs.length ? `${open.length} open${jobs.length > open.length ? `, ${jobs.length - open.length} closed` : ""}` : undefined} />
            {jobs.length ? (
              <ul className="divide-y">
                {jobs.map((j) => (
                  <li key={j.id} className="flex items-center justify-between gap-3 px-4 py-3 transition-colors hover:bg-accent/40">
                    <div className="min-w-0">
                      <Link href={`/jobs/${j.id}`} className="text-[13px] font-medium text-foreground hover:underline">
                        {j.title}
                      </Link>
                      <p className="text-xs text-subtle-foreground">
                        {j.location ?? "Location not listed"} · {timeAgo(j.createdAt)}
                      </p>
                    </div>
                    <span className="flex shrink-0 gap-1.5">
                      {j.remote && <Badge tone="brand">Remote</Badge>}
                      {j.ghost && j.ghost.level !== "unsure" && <Badge tone={GHOST[j.ghost.level].tone}>{GHOST[j.ghost.level].label}</Badge>}
                    </span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="px-4 py-6 text-xs text-muted-foreground">No jobs of theirs here yet. You can still write to them: startups often hire before they post.</p>
            )}
          </Card>
        </div>

        <aside className="space-y-4">
          <Card className="p-4">
            <p className="text-[11px] font-medium uppercase tracking-wide text-subtle-foreground">Research card</p>
            <p className="mt-2 text-[13px] leading-relaxed text-secondary-foreground">{company.product ?? company.description ?? "Run research to fill this in."}</p>
            {facts.length > 0 && (
              <dl className="mt-4 grid grid-cols-2 gap-2">
                {facts.map(([k, v]) => (
                  <div key={k} className="rounded-lg border bg-muted/30 px-2.5 py-2">
                    <dt className="text-[11px] text-subtle-foreground">{k}</dt>
                    <dd className="mt-0.5 truncate text-xs font-medium text-foreground">{v}</dd>
                  </div>
                ))}
              </dl>
            )}
            {company.techStack.length > 0 && (
              <>
                <p className="mb-1.5 mt-4 text-[11px] font-medium uppercase tracking-wide text-subtle-foreground">Tech stack</p>
                <div className="flex flex-wrap gap-1.5">
                  {company.techStack.map((t) => (
                    <Badge key={t}>{t}</Badge>
                  ))}
                </div>
              </>
            )}
            {company.researchedAt && <p className="mt-4 text-[11px] text-subtle-foreground">Updated {timeAgo(company.researchedAt)}</p>}
            {data.replyScore && (
              <div className="mt-4 border-t pt-3">
                <p className="text-[11px] font-medium uppercase tracking-wide text-subtle-foreground">Do they answer cold emails?</p>
                <p className="mt-1 text-xs leading-relaxed text-secondary-foreground">{data.replyScore.text}</p>
              </div>
            )}
          </Card>

          {(funding.length > 0 || company.recentNews.length > 0) && (
            <Card className="overflow-hidden">
              <CardHeader title="Recent news" />
              <ul className="divide-y">
                {funding.map((f) => (
                  <li key={f.id} className="flex gap-2 px-4 py-3 text-xs">
                    <Badge tone="ok" className="shrink-0">
                      {[f.amount, f.round].filter(Boolean).join(" ") || "Funding"}
                    </Badge>
                    <a href={f.url} target="_blank" rel="noreferrer" className="text-secondary-foreground hover:text-foreground hover:underline">
                      {f.title}
                    </a>
                  </li>
                ))}
                {company.recentNews
                  .filter((n) => !funding.some((f) => f.title === n.title))
                  .slice(0, 5)
                  .map((n) => (
                    <li key={n.title} className="flex gap-2 px-4 py-3 text-xs text-secondary-foreground">
                      <Newspaper className="mt-px size-3.5 shrink-0 text-subtle-foreground" />
                      {n.url ? (
                        <a href={n.url} target="_blank" rel="noreferrer" className="hover:text-foreground hover:underline">
                          {n.title}
                        </a>
                      ) : (
                        n.title
                      )}
                    </li>
                  ))}
              </ul>
            </Card>
          )}

          {referrals.length > 0 && (
            <Card className="overflow-hidden">
              <CardHeader title="From your college" subtitle="They work here now. Say you share a college." />
              <ul className="divide-y">
                {referrals.map((r) => (
                  <li key={r.id} className="flex items-center gap-2.5 px-4 py-3 text-xs">
                    <GraduationCap className="size-3.5 shrink-0 text-brand" />
                    <span className="min-w-0 flex-1 truncate">
                      <span className="font-medium text-foreground">{r.name}</span> {r.title && <span className="text-muted-foreground">· {r.title}</span>}
                    </span>
                    <Badge tone="info">{r.college}</Badge>
                  </li>
                ))}
              </ul>
            </Card>
          )}
        </aside>
      </div>

      <Dialog open={showAdd} onOpenChange={setShowAdd}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Add a person at {company.name}</DialogTitle>
            <DialogDescription>If you don&apos;t know their email, we work it out from how the company writes its addresses and try to confirm it. Only you see the people you add.</DialogDescription>
          </DialogHeader>
          <form className="grid gap-3 sm:grid-cols-2" onSubmit={addPerson}>
            <Input label="Full name" required value={add.name} onChange={(e) => setAdd({ ...add, name: e.target.value })} />
            <Input label="Title" value={add.title} onChange={(e) => setAdd({ ...add, title: e.target.value })} />
            <Input label="Email (if known)" type="email" value={add.email} onChange={(e) => setAdd({ ...add, email: e.target.value })} />
            <Input label="LinkedIn URL" inputMode="url" value={add.linkedinUrl} onChange={(e) => setAdd({ ...add, linkedinUrl: e.target.value })} />
            {adding.error && (
              <div className="sm:col-span-2">
                <ErrorNote>{adding.error}</ErrorNote>
              </div>
            )}
            <DialogFooter className="sm:col-span-2">
              <Button type="submit" loading={adding.busy === "add"}>
                Save person
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </>
  );
}
