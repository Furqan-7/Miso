"use client";

import { ExternalLink, KeyRound } from "lucide-react";
import { useState } from "react";
import { useAction } from "@/app/hooks/useAction";
import { del, put } from "@/app/services/api";
import type { Mailboxes } from "@/app/types/api";
import { Button, CopyButton, ErrorNote, Input } from "../common";
import { buttonVariants } from "../ui/button";

const HOW = {
  google: {
    maker: "Google",
    page: "https://console.cloud.google.com/auth/clients",
    effort: "Signing in at Google needs a key, and Google only gives one to people who ask for it. It's free, and you do this once.",
    before: ["Open Google Cloud with the button below, sign in with this address and make a project called Miso.", "In that project, switch on the “Gmail API”.", "Under “Audience”, choose “Personal”. If Google doesn't offer it, choose “External” and publish the app: Google then shows a warning when you sign in, which you can pass.", "Under “Clients”, make one of the type “Web application” and add this redirect address:"],
    after: "Copy the client ID and the client secret, and paste them here.",
    id: "Client ID",
    looks: "….apps.googleusercontent.com",
  },
  microsoft: {
    maker: "Microsoft",
    page: "https://entra.microsoft.com/#view/Microsoft_AAD_RegisteredApps/ApplicationsListBlade",
    effort: "Signing in at Microsoft needs a key, and Microsoft only gives one to people with an Azure account. You do this once.",
    before: ["Open Microsoft Entra with the button below and choose “New registration”. Call it Miso.", "Under “Supported account types”, choose the one with any directory and personal Microsoft accounts.", "Under “Redirect URI”, choose “Public client/native (mobile & desktop)” and add this address:"],
    after: "Copy the “Application (client) ID” and paste it here.",
    id: "Application (client) ID",
    looks: "1a2b3c4d-…",
  },
};

/** Signing in at Google or Microsoft, with a key of Miso's if there is one, or one that the user makes. */
export function OwnSignIn({ who, data, onChanged, onSignIn }: { who: "google" | "microsoft"; data: Mailboxes; onChanged: () => Promise<unknown>; onSignIn: (who: "google" | "microsoft") => Promise<unknown> }) {
  const { busy, error, run } = useAction();
  const [id, setId] = useState("");
  const [secret, setSecret] = useState("");
  const how = HOW[who];
  const own = data.ownKeys?.[who];

  if (data.oauth[who]) {
    return (
      <div className="space-y-3">
        <div className="flex flex-wrap items-center gap-2">
          <Button loading={busy === "go"} onClick={() => run("go", () => onSignIn(who))}>
            Sign in with {how.maker}
          </Button>
          {own?.id && (
            <Button variant="ghost" loading={busy === "forget"} onClick={() => run("forget", () => del(`/mailboxes/sign-in/${who}`).then(onChanged), "Key removed from this computer")}>
              Remove your key
            </Button>
          )}
        </div>
        {own?.id && (
          <p className="flex items-center gap-2 text-xs text-muted-foreground">
            <KeyRound className="size-3.5 shrink-0" />
            <span className="min-w-0 truncate">
              Uses your key <span className="font-mono">{own.id}</span>
            </span>
          </p>
        )}
        {error && <ErrorNote>{error}</ErrorNote>}
      </div>
    );
  }

  return (
    <form
      className="space-y-3.5"
      onSubmit={(e) => {
        e.preventDefault();
        void run("save", async () => {
          await put(`/mailboxes/sign-in/${who}`, { id, secret: secret || undefined });
          await onChanged();
        });
      }}
    >
      <p className="text-[13px] leading-relaxed text-secondary-foreground">{how.effort}</p>
      <ol className="list-decimal space-y-1 pl-5 text-[13px] leading-relaxed text-secondary-foreground marker:text-subtle-foreground">
        {how.before.map((s) => (
          <li key={s}>{s}</li>
        ))}
      </ol>
      <div className="flex items-center gap-2 rounded-lg border bg-background/40 py-1.5 pl-3 pr-1.5">
        <code className="min-w-0 flex-1 break-all text-xs text-foreground">{own?.returnTo}</code>
        <CopyButton text={own?.returnTo ?? ""} />
      </div>
      <p className="text-[13px] leading-relaxed text-secondary-foreground">{how.after}</p>
      <Input label={how.id} required spellCheck={false} autoComplete="off" placeholder={how.looks} value={id} onChange={(e) => setId(e.target.value)} />
      {who === "google" && <Input label="Client secret" type="password" required spellCheck={false} autoComplete="off" value={secret} onChange={(e) => setSecret(e.target.value)} hint="Stays on this computer, encrypted." />}
      {error && <ErrorNote>{error}</ErrorNote>}
      <div className="flex flex-wrap gap-2">
        <Button type="submit" loading={busy === "save"} disabled={!id.trim() || (who === "google" && !secret.trim())}>
          Save key
        </Button>
        <a href={how.page} target="_blank" rel="noreferrer" className={buttonVariants({ variant: "outline" })}>
          Open {how.maker}&apos;s page <ExternalLink />
        </a>
      </div>
    </form>
  );
}
