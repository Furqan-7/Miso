"use client";

import { FlaskConical, Mail } from "lucide-react";
import { useAction } from "@/app/hooks/useAction";
import { leaveToConnect } from "@/app/lib/mailSignIn";
import { post } from "@/app/services/api";
import type { EmailAccount, Mailboxes } from "@/app/types/api";
import { Button, ErrorNote, useToast } from "../common";
import { ConnectMailbox } from "./ConnectMailbox";

/** Can anything be connected here? A website without sign-in keys has nothing to offer. */
export const canConnect = (m: Mailboxes) => Boolean(m.ownKeys) || Object.values(m.oauth).some(Boolean);

/** Connecting the first mailbox, outside Settings. `next` is where Google and Microsoft bring people back to. */
export function ConnectEmail({ data, start, next, onChanged }: { data: Mailboxes; start: string; next: string; onChanged: () => Promise<unknown> }) {
  const { busy, error, run } = useAction();
  const toast = useToast();
  const connected = async (a: EmailAccount) => {
    await onChanged();
    toast(`${a.email} is connected. Miso watches it for replies.`);
  };
  const { google, microsoft, dev } = data.oauth;

  if (data.ownKeys)
    return (
      <div className="overflow-hidden rounded-lg border bg-background/40">
        <ConnectMailbox start={start} data={data} onChanged={onChanged} onSignIn={(who) => leaveToConnect(who, next)} onConnected={connected} />
      </div>
    );
  return (
    <div className="space-y-2.5">
      <div className="flex flex-wrap gap-2">
        {google && (
          <Button loading={busy === "google"} disabled={busy !== null} onClick={() => run("google", () => leaveToConnect("google", next))}>
            <Mail /> Connect Gmail
          </Button>
        )}
        {microsoft && (
          <Button variant={google ? "secondary" : "primary"} loading={busy === "microsoft"} disabled={busy !== null} onClick={() => run("microsoft", () => leaveToConnect("microsoft", next))}>
            <Mail /> Connect Outlook
          </Button>
        )}
        {dev && (
          <Button variant={google || microsoft ? "ghost" : "primary"} loading={busy === "dev"} disabled={busy !== null} onClick={() => run("dev", async () => connected((await post<{ account: EmailAccount }>("/mailboxes/dev", {})).account))}>
            <FlaskConical /> Use a test mailbox
          </Button>
        )}
      </div>
      {dev && <p className="text-[11px] text-subtle-foreground">A test mailbox keeps the emails instead of sending them.</p>}
      {error && <ErrorNote>{error}</ErrorNote>}
    </div>
  );
}
