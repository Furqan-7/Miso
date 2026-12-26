"use client";

import { ArrowRight, Handshake, Trash2, Upload, UserPlus, Users } from "lucide-react";
import Link from "next/link";
import { useRef, useState } from "react";
import { Badge, Button, Card, CardHeader, ConfirmDialog, Empty, ErrorNote, Input, Loading, Note, PageHeader, plural, Tabs } from "@/app/components/common";
import { useAction } from "@/app/hooks/useAction";
import { useApi } from "@/app/hooks/useApi";
import { api, del, post } from "@/app/services/api";
import type { Connection, Network } from "@/app/types/api";

type Source = Connection["source"];
const NOBODY = { name: "", company: "", position: "" };
const LISTS: { id: Source; label: string }[] = [
  { id: "linkedin", label: "my LinkedIn connections" },
  { id: "alumni", label: "my alumni list" },
  { id: "manual", label: "people I added by hand" },
];

function Import({ onDone }: { onDone: () => void }) {
  const { busy, error, run } = useAction();
  const [source, setSource] = useState<"linkedin" | "alumni">("linkedin");
  const input = useRef<HTMLInputElement>(null);
  const upload = (file: File) => {
    const form = new FormData();
    form.append("source", source); // before the file: the server reads the form in order
    form.append("file", file);
    void run("upload", () => api<Network & { imported: number }>("/network/import", { method: "POST", body: form }), (r) => `Imported ${plural(r.imported, "person", "people")}. ${r.warm.length ? `You know someone at ${plural(r.warm.length, "company", "companies")} with a job for you` : "None of them work where you have a matching job yet"}`).then((r) => r && onDone());
  };
  return (
    <Card>
      <CardHeader title="Import people" subtitle="Only you see them. Miso never writes to them." />
      <div className="space-y-4 p-4">
        <Tabs
          tabs={[
            { id: "linkedin", label: "LinkedIn" },
            { id: "alumni", label: "College alumni" },
          ]}
          value={source}
          onChange={setSource}
        />
        {source === "linkedin" ? (
          <ol className="list-decimal space-y-1 pl-4 text-[13px] leading-relaxed text-secondary-foreground marker:text-subtle-foreground">
            <li>
              On LinkedIn, open{" "}
              <a href="https://www.linkedin.com/mypreferences/d/download-my-data" target="_blank" rel="noreferrer" className="underline underline-offset-2">
                Settings, Data privacy, Get a copy of your data
              </a>
              .
            </li>
            <li>Tick “Connections” and ask for the archive. LinkedIn emails you when it&apos;s ready.</li>
            <li>
              Open the ZIP and choose <span className="font-mono text-xs">Connections.csv</span> here.
            </li>
          </ol>
        ) : (
          <p className="text-[13px] leading-relaxed text-secondary-foreground">
            A CSV file with the columns <span className="font-mono text-xs">Name</span>, <span className="font-mono text-xs">Company</span> and <span className="font-mono text-xs">Title</span>. Your placement cell or alumni office often has one.
          </p>
        )}
        <input
          ref={input}
          type="file"
          accept=".csv,text/csv"
          className="sr-only"
          aria-label="Connections file"
          onChange={(e) => {
            const file = e.target.files?.[0];
            e.target.value = ""; // so the same file can be chosen again
            if (file) upload(file);
          }}
        />
        <Button loading={busy === "upload"} onClick={() => input.current?.click()}>
          <Upload /> Choose the CSV file
        </Button>
        {error && <ErrorNote>{error}</ErrorNote>}
      </div>
    </Card>
  );
}

/** People the user knows, and where they can open a door. */
export default function NetworkPage() {
  const { data, loading, error, reload } = useApi<Network>("/network");
  const adding = useAction();
  const removing = useAction({ toastErrors: true });
  const [person, setPerson] = useState(NOBODY);
  const [remove, setRemove] = useState<(typeof LISTS)[number] | null>(null);

  const add = async (e: React.FormEvent) => {
    e.preventDefault();
    const r = await adding.run("add", () => post("/network/people", { ...person, position: person.position || undefined }), `Added ${person.name}`);
    if (!r) return;
    setPerson(NOBODY);
    void reload();
  };

  if (loading && !data) return <Loading />;
  if (!data) return <ErrorNote>{error}</ErrorNote>;
  return (
    <>
      <PageHeader title="People you know" subtitle="Miso checks every company with a job for you against this list, and writes the message that asks for an introduction." />
      <div className="grid gap-4 lg:grid-cols-[1fr_360px]">
        <Card className="self-start overflow-hidden">
          <CardHeader title="Doors you can already knock on" subtitle="Companies with a matching job where you know somebody" />
          {data.warm.length ? (
            <ul className="divide-y">
              {data.warm.map((w) => (
                <li key={w.companyId}>
                  <Link href={`/companies/${w.companyId}`} className="flex items-center gap-3 px-4 py-3 transition-colors hover:bg-accent/40">
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[13px] font-medium text-foreground">{w.company}</span>
                      <span className="text-xs text-muted-foreground">{plural(w.jobs, "matching job")}</span>
                    </span>
                    <Badge tone="violet">You know {plural(w.people, "person", "people")}</Badge>
                    <ArrowRight className="size-4 shrink-0 text-subtle-foreground" />
                  </Link>
                </li>
              ))}
            </ul>
          ) : (
            <Empty
              icon={<Handshake className="size-4" />}
              title={data.total ? "No match yet" : "Start with your LinkedIn connections"}
              body={data.total ? `None of the ${data.total.toLocaleString("en-US")} people on your list work at a company with a matching job right now. We check again whenever new jobs come in.` : "It takes two minutes, and one friendly introduction does more than ten emails to strangers."}
            />
          )}
        </Card>

        <div className="space-y-4">
          <Import onDone={reload} />
          <Card>
            <CardHeader title="Add one person" subtitle="A friend, a former colleague, a professor" />
            <form onSubmit={add} className="grid gap-3 p-4">
              <Input label="Name" required value={person.name} onChange={(e) => setPerson({ ...person, name: e.target.value })} />
              <Input label="Where they work" required value={person.company} onChange={(e) => setPerson({ ...person, company: e.target.value })} />
              <Input label="What they do (optional)" value={person.position} onChange={(e) => setPerson({ ...person, position: e.target.value })} />
              {adding.error && <ErrorNote>{adding.error}</ErrorNote>}
              <div>
                <Button type="submit" variant="secondary" loading={adding.busy === "add"}>
                  <UserPlus /> Add
                </Button>
              </div>
            </form>
          </Card>
          {data.total > 0 && (
            <Note icon={<Users />} title={`${plural(data.total, "person", "people")} on your list`}>
              Changed your mind? Remove{" "}
              {LISTS.map((l, i) => (
                <span key={l.id}>
                  {i > 0 && (i === LISTS.length - 1 ? " or " : ", ")}
                  <button className="underline underline-offset-2 hover:text-foreground" onClick={() => setRemove(l)}>
                    {l.label}
                  </button>
                </span>
              ))}
              .
            </Note>
          )}
        </div>
      </div>
      <ConfirmDialog
        open={remove !== null}
        title={`Remove ${remove?.label.replace("my ", "your ").replace("people I", "the people you")}?`}
        confirm="Remove them"
        danger
        busy={removing.busy === "remove"}
        onClose={() => setRemove(null)}
        onConfirm={() =>
          removing.run("remove", () => del<{ removed: number }>(`/network?source=${remove!.id}`), (r) => `Removed ${plural(r.removed, "person", "people")}`).then((r) => {
            setRemove(null);
            if (r) void reload();
          })
        }
      >
        <Trash2 className="mb-1 size-4" aria-hidden /> They&apos;re deleted from Miso. Messages you already wrote to them stay. You can import the file again later.
      </ConfirmDialog>
    </>
  );
}
