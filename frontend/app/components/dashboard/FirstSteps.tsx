"use client";

import { ArrowRight, Mail, MailCheck, Search } from "lucide-react";
import { useSession } from "@/app/(app)/AppShell";
import { useApi } from "@/app/hooks/useApi";
import type { DashboardData, Job, Mailboxes } from "@/app/types/api";
import { Card, CardHeader, Empty, ErrorNote, LinkButton, Loading } from "../common";
import { JobCard } from "../jobs/JobCard";
import { canConnect, ConnectEmail } from "../settings/ConnectEmail";
import { Step } from "../Step";

/** What's left before the first email leaves. One thing at a time has the main button. */
export function FirstSteps({ data, onChanged }: { data: DashboardData; onChanged: () => Promise<unknown> }) {
  const { user } = useSession();
  const connected = data.capacity.mailboxes > 0;
  const { draftId } = data.firstEmail;
  const now = !connected ? 1 : !draftId ? 2 : 3;
  const mail = useApi<Mailboxes>(connected ? null : "/mailboxes");

  return (
    <Card className="overflow-hidden">
      <CardHeader title="Three steps to your first email" />
      <ol className="divide-y">
        <Step n={1} done={connected} now={now === 1} shown={now === 1} title="Connect your email">
          Your emails leave from your own inbox, so people see your name and answer you there.
          {!connected && (
            <div className="mt-3">
              {!mail.data ? (
                mail.error ? <ErrorNote>{mail.error}</ErrorNote> : <Loading />
              ) : canConnect(mail.data) ? (
                <ConnectEmail
                  data={mail.data}
                  start={user.email}
                  next="/dashboard"
                  onChanged={onChanged}
                />
              ) : (
                <p className="text-warning">Gmail and Outlook can&apos;t be connected here yet. You can already pick a job and write the email.</p>
              )}
            </div>
          )}
        </Step>
        <Step
          n={2}
          done={Boolean(draftId)}
          now={now === 2}
          shown={now === 2}
          title="Pick a job"
          actions={
            !draftId && (
              <LinkButton href="/jobs" size="sm" variant={now === 2 ? "primary" : "secondary"}>
                <Search /> Find a job to email
              </LinkButton>
            )
          }
        >
          Open one that fits. Miso shows you who&apos;s hiring and writes a first draft of the email.
        </Step>
        <Step
          n={3}
          done={false}
          now={now === 3}
          title="Approve your first email"
          actions={
            draftId && (
              <LinkButton href={`/outreach?message=${draftId}`} size="sm" variant={now === 3 ? "primary" : "secondary"}>
                {now === 3 ? <MailCheck /> : <Mail />} Read the draft
              </LinkButton>
            )
          }
        >
          Change what you like, then approve it. Nothing leaves before you do.
        </Step>
      </ol>
    </Card>
  );
}

/** A handful of jobs to start with. */
export function FirstJobs() {
  const feed = useApi<{ items: Job[] }>("/jobs/feed?sinceHours=168&minScore=40&limit=5");
  return (
    <section aria-labelledby="first-jobs">
      <div className="mb-2 flex items-center justify-between">
        <h2 id="first-jobs" className="text-[14px] font-semibold text-foreground">
          Jobs that fit you
        </h2>
        <LinkButton href="/jobs" variant="ghost" size="sm">
          All jobs <ArrowRight />
        </LinkButton>
      </div>
      <Card className="overflow-hidden">
        {feed.error ? (
          <div className="p-4">
            <ErrorNote>{feed.error}</ErrorNote>
          </div>
        ) : !feed.data ? (
          <Loading />
        ) : feed.data.items.length === 0 ? (
          <Empty title="No matches yet" body="Miso looks for new jobs every 6 hours. You can also add one you found yourself, under Jobs." />
        ) : (
          <div className="divide-y">
            {feed.data.items.map((j) => (
              <JobCard key={j.id} job={j} />
            ))}
          </div>
        )}
      </Card>
    </section>
  );
}
