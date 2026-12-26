"use client";

import { Check, Copy, GraduationCap, Handshake, Send, Trash2, UserPlus, X } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { Badge, Button, Card, CardHeader, ErrorNote, Input, StatusPill, Textarea, useToast } from "@/app/components/common";
import { useAction } from "@/app/hooks/useAction";
import { useEdits } from "@/app/hooks/useEdits";
import { del, patch, post } from "@/app/services/api";
import type { Connection, Intro } from "@/app/types/api";

const SOURCE: Record<Connection["source"], string> = { linkedin: "LinkedIn", alumni: "Alumni", manual: "Added by you" };
const STATUS = { draft: { label: "Not sent yet", tone: "neutral" }, asked: { label: "Asked", tone: "warn" }, agreed: { label: "Said yes", tone: "ok" }, declined: { label: "Said no", tone: "neutral" } } as const;

/** One request for an introduction. The user sends it: Miso never writes to their friends. */
function IntroItem({ intro, company, onChanged }: { intro: Intro; company: string; onChanged: () => Promise<boolean> }) {
  const toast = useToast();
  const { busy, error, run } = useAction();
  const edits = useEdits(`intro:${intro.id}`, { text: intro.text });
  const { text } = edits.value;
  const url = `/network/intros/${intro.id}`;
  const save = async (change: { status?: Intro["status"] }) => {
    await patch(url, { ...change, ...(edits.changed && text.trim() ? { text } : {}) });
    if (await onChanged()) edits.clear({ text });
  };
  const set = (status: Intro["status"], done: string) => run(status, () => save({ status }), done);
  const copy = () =>
    run("copy", async () => {
      await navigator.clipboard.writeText(text);
      if (edits.changed) await save({});
      toast(`Copied. Send it to ${intro.connectorName} yourself`);
    });
  const remove = () =>
    run(
      "remove",
      async () => {
        await del(url);
        edits.clear();
        await onChanged();
      },
      "Removed",
    );
  const status = STATUS[intro.status];

  return (
    <li className="px-4 py-3.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="flex items-center gap-2 text-[13px] font-medium text-foreground">
          {intro.connectorName} <StatusPill tone={status.tone}>{status.label}</StatusPill>
        </p>
        <Button size="sm" variant="ghost" aria-label={`Remove the request to ${intro.connectorName}`} loading={busy === "remove"} onClick={remove}>
          <Trash2 />
        </Button>
      </div>
      {intro.status === "draft" && (
        <div className="mt-2 space-y-2">
          <Textarea aria-label={`Message to ${intro.connectorName}`} rows={6} value={text} onChange={(e) => edits.set({ text: e.target.value })} />
          <div className="flex flex-wrap gap-1.5">
            <Button size="sm" variant="secondary" loading={busy === "copy"} disabled={!text.trim()} onClick={copy}>
              <Copy /> Copy the message
            </Button>
            <Button size="sm" loading={busy === "asked"} onClick={() => set("asked", "We'll remind you in four days")}>
              <Send /> I sent it
            </Button>
          </div>
        </div>
      )}
      {intro.status === "asked" && (
        <div className="mt-2 flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
          <span className="mr-1">What did they say?</span>
          <Button size="sm" variant="secondary" loading={busy === "agreed"} onClick={() => set("agreed", `Your emails to ${company} may now mention ${intro.connectorName}`)}>
            <Check /> Yes
          </Button>
          <Button size="sm" variant="ghost" loading={busy === "declined"} onClick={() => set("declined", "Noted. Your emails won't mention them")}>
            <X /> No
          </Button>
        </div>
      )}
      {(intro.status === "agreed" || intro.status === "declined") && (
        <p className="mt-1.5 text-xs text-muted-foreground">
          {intro.status === "agreed" ? `Emails you write to ${company} from now on may say ${intro.connectorName} pointed you to them.` : `Your emails to ${company} won't mention ${intro.connectorName}.`}{" "}
          <button className="text-secondary-foreground underline-offset-2 hover:underline" onClick={() => set("asked", "Changed back")}>
            That&apos;s not right
          </button>
        </p>
      )}
      {error && <div className="mt-2"><ErrorNote>{error}</ErrorNote></div>}
    </li>
  );
}

/** Who the user already knows at a company, and asking them for an introduction. */
export function PeopleYouKnow({ company, jobId, connections, intros, classmates = [], onChanged }: { company: { id: string; name: string }; jobId?: string; connections: Connection[]; intros: Intro[]; classmates?: { name: string; title: string }[]; onChanged: () => Promise<boolean> }) {
  const { busy, error, run } = useAction();
  const [all, setAll] = useState(false);
  const [someone, setSomeone] = useState("");
  const asked = new Set(intros.map((i) => i.connectorName.toLowerCase()));
  const people = connections.filter((c) => !asked.has(c.name.toLowerCase()));
  const mates = classmates.filter((c) => !asked.has(c.name.toLowerCase()));
  const shown = all ? people : people.slice(0, 5);
  const ask = (id: string, who: { connectionId: string } | { name: string }) => run(id, () => post("/network/intros", { companyId: company.id, jobId, ...who })).then((r) => {
      if (r) onChanged();
      return Boolean(r);
    });
  const row = (id: string, name: string, about: string, badge: string, who: { connectionId: string } | { name: string }) => (
    <li key={id} className="flex items-center gap-3 px-4 py-2.5">
      <div className="min-w-0 flex-1">
        <p className="flex items-center gap-2 text-[13px] font-medium text-foreground">
          <span className="truncate">{name}</span> <Badge>{badge}</Badge>
        </p>
        {about && <p className="truncate text-xs text-muted-foreground">{about}</p>}
      </div>
      <Button size="sm" variant="secondary" loading={busy === id} onClick={() => ask(id, who)}>
        <Handshake /> Ask for an introduction
      </Button>
    </li>
  );

  return (
    <Card className="overflow-hidden">
      <CardHeader title="People you know here" subtitle="One friendly introduction does more than ten emails to strangers. Only you see this list." />
      <ul className="divide-y">
        {intros.map((i) => (
          <IntroItem key={`${i.id}-${i.status}`} intro={i} company={company.name} onChanged={onChanged} />
        ))}
        {shown.map((c) => row(c.id, c.name, c.position, SOURCE[c.source], { connectionId: c.id }))}
        {mates.map((m) => row(`mate-${m.name}`, m.name, `Was ${m.title} here`, "Classmate", { name: m.name }))}
      </ul>
      {people.length > shown.length && (
        <button className="w-full border-t px-4 py-2 text-left text-xs text-muted-foreground hover:bg-accent/40 hover:text-foreground" onClick={() => setAll(true)}>
          Show all {people.length}
        </button>
      )}
      <form
        className="flex flex-wrap items-end gap-2 border-t px-4 py-3"
        onSubmit={(e) => {
          e.preventDefault();
          void ask("someone", { name: someone }).then((ok) => ok && setSomeone(""));
        }}
      >
        <div className="min-w-0 flex-1 basis-48">
          <Input label={people.length + mates.length + intros.length ? "Somebody else who could introduce you" : `Do you know anyone at ${company.name}, or anyone who does?`} placeholder="Their name" value={someone} onChange={(e) => setSomeone(e.target.value)} />
        </div>
        <Button size="sm" variant="secondary" type="submit" disabled={!someone.trim()} loading={busy === "someone"}>
          <UserPlus /> Write the message
        </Button>
        {!connections.length && (
          <p className="flex w-full items-center gap-1.5 text-xs text-muted-foreground">
            <GraduationCap className="size-3.5 shrink-0" />
            <span>
              <Link href="/network" className="text-secondary-foreground underline-offset-2 hover:underline">
                Import your LinkedIn connections
              </Link>{" "}
              and Miso finds these people for you.
            </span>
          </p>
        )}
      </form>
      {error && (
        <div className="px-4 pb-3">
          <ErrorNote>{error}</ErrorNote>
        </div>
      )}
    </Card>
  );
}
