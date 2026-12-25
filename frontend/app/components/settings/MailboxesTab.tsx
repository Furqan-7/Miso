"use client";

import { FlaskConical, Mail, Pause, Play, Plus, RefreshCw, Unplug } from "lucide-react";
import { useSearchParams } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { MAIL_PROVIDER, MAIL_PROVIDERS } from "shared";
import { useAction } from "@/app/hooks/useAction";
import { useApi } from "@/app/hooks/useApi";
import { del, patch, post } from "@/app/services/api";
import type { EmailAccount, Mailboxes } from "@/app/types/api";
import { Badge, Button, Card, ConfirmDialog, dateTime, Empty, ErrorNote, Input, Loading, Note, plural, StatusPill, SwitchField, timeAgo, useToast } from "../common";
import { Progress } from "../ui/progress";
import { ConnectMailbox } from "./ConnectMailbox";

const PROVIDER = { gmail: "Gmail", outlook: "Outlook", dev: "Test mailbox" };
/** A mailbox with an app password is known by the server it's on. */
const providerOf = (box: EmailAccount) => {
  if (box.provider !== "imap") return PROVIDER[box.provider];
  const known = MAIL_PROVIDERS.find((p) => MAIL_PROVIDER[p].imap.host === box.server?.imap.host);
  return known ? MAIL_PROVIDER[known].label : (box.server?.imap.host ?? "Your mail provider");
};
const OAUTH = { gmail: "google", outlook: "microsoft" } as const;
const CONNECT_ERROR: Record<string, string> = {
  denied: "You stopped before the mailbox was connected. Nothing changed.",
  expired: "That took too long. Connect the mailbox again.",
  failed: "The mailbox couldn't be connected. Try again.",
};

/** Outlook accounts connected before we saved drafts first are missing a permission. */
const missingPermission = (a: EmailAccount) => a.provider === "outlook" && Boolean(a.scopes) && !/Mail\.ReadWrite/i.test(a.scopes!);

function Mailbox({ box, onChanged, onConnect }: { box: EmailAccount; onChanged: () => Promise<boolean>; onConnect: () => void }) {
  const { busy, error, run } = useAction();
  const [limit, setLimit] = useState(String(box.dailyLimit));
  const [leaving, setLeaving] = useState(false);
  const change = (name: string, body: Partial<Pick<EmailAccount, "dailyLimit" | "warmupEnabled">> & { status?: "active" | "paused" }, done: string) =>
    run(
      name,
      async () => {
        await patch(`/mailboxes/${box.id}`, body);
        await onChanged();
      },
      done,
    );
  const wanted = Math.min(500, Math.max(1, Math.round(Number(limit)) || 1));
  const real = box.provider !== "dev";
  const cooling = box.cooldownUntil && new Date(box.cooldownUntil) > new Date();
  const status = box.status === "active" ? (cooling ? "Resting" : "Active") : box.status === "paused" ? "Paused" : "Disconnected";

  return (
    <div className="space-y-3 px-5 py-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex min-w-0 items-center gap-3">
          <span className="flex size-9 shrink-0 items-center justify-center rounded-lg border bg-muted">{real ? <Mail className="size-4 text-muted-foreground" /> : <FlaskConical className="size-4 text-muted-foreground" />}</span>
          <div className="min-w-0">
            <p className="flex flex-wrap items-center gap-2 text-[13px] font-medium text-foreground">
              <span className="truncate">{box.email}</span>
              <Badge>{providerOf(box)}</Badge>
              <StatusPill tone={box.status === "active" ? (cooling ? "warn" : "ok") : box.status === "paused" ? "warn" : "bad"}>{status}</StatusPill>
            </p>
            <p className="mt-0.5 text-xs text-muted-foreground">
              {box.sentToday} of {box.todayLimit} sent in the last 24 hours
              {box.waiting > 0 && ` · ${plural(box.waiting, "email")} waiting`}
              {real && box.lastSyncedAt && ` · looked for replies ${timeAgo(box.lastSyncedAt)}`}
            </p>
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          {box.status === "error" ? (
            <Button size="sm" onClick={onConnect}>
              <RefreshCw /> Connect again
            </Button>
          ) : box.status === "paused" ? (
            <Button size="sm" loading={busy === "resume"} onClick={() => change("resume", { status: "active" }, "Sending from this mailbox again")}>
              <Play /> Resume
            </Button>
          ) : (
            <Button size="sm" variant="secondary" loading={busy === "pause"} onClick={() => change("pause", { status: "paused" }, "Paused. Nothing leaves from this mailbox until you resume it.")}>
              <Pause /> Pause
            </Button>
          )}
          <Button size="sm" variant="ghost" onClick={() => setLeaving(true)}>
            <Unplug /> Disconnect
          </Button>
        </div>
      </div>

      {error && <ErrorNote>{error}</ErrorNote>}
      {box.status !== "active" && (box.pauseReason || box.lastError) && (
        <Note tone={box.status === "error" ? "bad" : "warn"} title={box.status === "error" ? "This mailbox is disconnected" : "Nothing leaves from this mailbox"}>
          {box.pauseReason ?? box.lastError}
        </Note>
      )}
      {box.status === "active" && cooling && (
        <Note tone="warn" title="Taking a break">
          {providerOf(box)} asked us to slow down. Sending goes on {dateTime(box.cooldownUntil)}.
        </Note>
      )}
      {box.status === "active" && box.syncError && (
        <Note tone="warn" title="We can't read replies here right now">
          Follow-ups to people you wrote from this address wait until we can. {box.syncError}
        </Note>
      )}
      {box.status !== "error" && missingPermission(box) && (
        <Note
          tone="warn"
          title="Connect this mailbox once more"
          action={
            <Button size="sm" variant="secondary" onClick={onConnect}>
              <RefreshCw /> Connect again
            </Button>
          }
        >
          Outlook needs one more permission, so we can always tell whether an email really left.
        </Note>
      )}

      {box.status !== "error" && (
        <div className="grid gap-4 rounded-lg border bg-background/40 p-3.5 sm:grid-cols-2">
          <form
            className="flex items-end gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              setLimit(String(wanted));
              if (wanted !== box.dailyLimit) void change("limit", { dailyLimit: wanted }, `At most ${wanted} a day from this mailbox`);
            }}
          >
            <Input label="Most emails a day" type="number" min={1} max={500} value={limit} onChange={(e) => setLimit(e.target.value)} className="w-28" />
            {wanted !== box.dailyLimit && (
              <Button type="submit" size="sm" variant="secondary" loading={busy === "limit"}>
                Save
              </Button>
            )}
          </form>
          <div>
            <SwitchField
              label="Warm up slowly"
              description={box.warmupDay ? `Day ${box.warmupDay}: up to ${box.todayLimit} today, a little more each day.` : "Starts with a few emails a day, so your address doesn't look like a spammer's."}
              checked={box.warmupEnabled}
              disabled={busy !== null}
              onChange={(warmupEnabled) => change("warm", { warmupEnabled }, warmupEnabled ? "Warm-up on" : "Warm-up off")}
            />
            {box.warmupDay && <Progress value={Math.min(100, (box.todayLimit / Math.max(box.dailyLimit, 1)) * 100)} className="mt-2.5 h-1" aria-label="Warm-up progress" />}
          </div>
        </div>
      )}

      <ConfirmDialog
        open={leaving}
        title={`Disconnect ${box.email}?`}
        confirm="Disconnect"
        danger
        busy={busy === "leave"}
        onClose={() => setLeaving(false)}
        onConfirm={() =>
          run(
            "leave",
            async () => {
              await del(`/mailboxes/${box.id}`);
              setLeaving(false);
              await onChanged();
            },
            `${box.email} is disconnected`,
          )
        }
      >
        {box.provider === "imap" ? "Miso forgets the password and stops reading replies there. You can delete the app password at your mail provider too." : "We give up our access and stop reading replies there."} {box.waiting > 0 ? `${plural(box.waiting, "email")} that should leave from it ${box.waiting === 1 ? "waits" : "wait"} until you connect a mailbox again.` : "Everything you already sent stays in your history."}
      </ConfirmDialog>
    </div>
  );
}

export function MailboxesTab() {
  const params = useSearchParams();
  const { busy, error, run } = useAction();
  const { data, error: loadError, reload } = useApi<Mailboxes>("/mailboxes", { live: true });
  const toast = useToast();
  /** The address in the form for a new mailbox. Null = closed. */
  const [adding, setAdding] = useState<string | null>(null);
  const laptop = Boolean(data?.ownKeys);
  const ticket = params.get("connect");
  const problem = params.get("mailbox_error");

  const connect = (provider: "google" | "microsoft") =>
    run(provider, async () => {
      window.location.assign((await post<{ url: string }>(`/mailboxes/oauth/${provider}/start`)).url);
      await new Promise(() => undefined); // the page is leaving; keep the button busy until it's gone
    });

  // Back from Google or Microsoft. React runs effects twice in development, and a ticket works once
  const finishing = useRef(false);
  useEffect(() => {
    if (!ticket || finishing.current) return;
    finishing.current = true;
    void run("finish", () => post<{ account: EmailAccount }>("/mailboxes/oauth/finish", { ticket }), (r) => `${r.account.email} is connected. We watch it for replies.`).then(async () => {
      window.history.replaceState(null, "", "/settings?tab=mailboxes");
      await reload();
    });
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <div className="space-y-3">
      {(error || problem) && <ErrorNote>{error ?? CONNECT_ERROR[problem!] ?? CONNECT_ERROR.failed}</ErrorNote>}
      <Card className="divide-y">
        <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-4">
          <div>
            <p className="text-[13px] font-medium text-foreground">Connected mailboxes</p>
            <p className="mt-0.5 text-xs text-muted-foreground">Emails go out from your own account, never from a shared server. {laptop ? "What Miso needs for that stays on this computer." : "We never see your password."}</p>
          </div>
          {laptop ? (
            adding === null && (
              <Button loading={busy === "finish"} onClick={() => setAdding("")}>
                <Plus /> Connect a mailbox
              </Button>
            )
          ) : (
            <div className="flex flex-wrap gap-2">
              <Button loading={busy === "google" || busy === "finish"} onClick={() => connect("google")} disabled={!data?.oauth.google}>
                Connect Gmail
              </Button>
              <Button variant="secondary" loading={busy === "microsoft"} onClick={() => connect("microsoft")} disabled={!data?.oauth.microsoft}>
                Connect Outlook
              </Button>
            </div>
          )}
        </div>
        {data && adding !== null && (
          <ConnectMailbox
            key={adding}
            start={adding}
            data={data}
            onChanged={reload}
            onSignIn={connect}
            onClose={() => setAdding(null)}
            onConnected={async (a) => {
              await reload();
              setAdding(null);
              toast(`${a.email} is connected. Miso watches it for replies.`);
            }}
          />
        )}
        {data && !laptop && !(data.oauth.google && data.oauth.microsoft) && (
          <p className="px-5 py-2.5 text-xs text-muted-foreground">
            {[!data.oauth.google && "Gmail", !data.oauth.microsoft && "Outlook"].filter(Boolean).join(" and ")} can&apos;t be connected yet: this server has no sign-in keys for {!data.oauth.google && !data.oauth.microsoft ? "them" : "it"}.
          </p>
        )}
        {!data ? (
          loadError ? (
            <div className="p-5">
              <ErrorNote>{loadError}</ErrorNote>
            </div>
          ) : (
            <Loading />
          )
        ) : data.items.length === 0 && adding !== null ? null : data.items.length === 0 ? (
          <Empty icon={<Mail className="size-4" />} title="No mailbox yet" body="Connect one to send emails and see the replies." />
        ) : (
          data.items.map((box) => <Mailbox key={`${box.id}:${box.dailyLimit}`} box={box} onChanged={reload} onConnect={() => (box.provider === "imap" ? setAdding(box.email) : box.provider !== "dev" && connect(OAUTH[box.provider]))} />)
        )}
        {data?.oauth.dev && (
          <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-3">
            <p className="text-xs text-subtle-foreground">Trying things out? A test mailbox keeps the emails instead of sending them.</p>
            <Button
              size="sm"
              variant="ghost"
              loading={busy === "dev"}
              onClick={() =>
                run(
                  "dev",
                  async () => {
                    await post("/mailboxes/dev");
                    await reload();
                  },
                  "Test mailbox added. Its emails never leave this server.",
                )
              }
            >
              <FlaskConical /> Add a test mailbox
            </Button>
          </div>
        )}
      </Card>
    </div>
  );
}
