"use client";

import { ArrowLeft, ExternalLink } from "lucide-react";
import { useState } from "react";
import { MAIL_PROVIDER, type MailAccess } from "shared";
import { useAction } from "@/app/hooks/useAction";
import { post } from "@/app/services/api";
import type { EmailAccount, Mailboxes } from "@/app/types/api";
import { Button, ErrorNote, Input, Note } from "../common";
import { buttonVariants } from "../ui/button";
import { OwnSignIn } from "./OwnSignIn";

const EMPTY = { imapHost: "", imapPort: "993", smtpHost: "", smtpPort: "465", user: "" };

/** Connect a mailbox on somebody's own computer: first the address, then what its provider asks for. */
export function ConnectMailbox({ start, data, onConnected, onChanged, onSignIn, onClose }: { start: string; data: Mailboxes; onConnected: (a: EmailAccount) => Promise<unknown>; onChanged: () => Promise<unknown>; onSignIn: (who: "google" | "microsoft") => Promise<unknown>; onClose?: () => void }) {
  const { busy, error, setError, run } = useAction();
  const [email, setEmail] = useState(start);
  const [access, setAccess] = useState<MailAccess | null>(null);
  const [password, setPassword] = useState("");
  const [server, setServer] = useState(EMPTY);
  const [ownWay, setOwnWay] = useState(false);
  const typed = (name: keyof typeof EMPTY) => ({ value: server[name], onChange: (e: { target: { value: string } }) => setServer((s) => ({ ...s, [name]: e.target.value })) });

  const back = () => {
    setAccess(null);
    setPassword("");
    setOwnWay(false);
    setError(null);
  };
  const connect = () =>
    run("connect", async () => {
      const servers = access?.kind === "unknown" ? { user: server.user || undefined, imap: { host: server.imapHost, port: server.imapPort }, smtp: { host: server.smtpHost, port: server.smtpPort } } : undefined;
      await onConnected((await post<{ account: EmailAccount }>("/mailboxes/password", { email, password, server: servers })).account);
    });

  if (!access) {
    return (
      <form
        className="space-y-3 px-5 py-4"
        onSubmit={(e) => {
          e.preventDefault();
          void run("find", async () => setAccess(await post<MailAccess>("/mailboxes/find", { email })));
        }}
      >
        <Input label="Your email address" type="email" required autoComplete="email" placeholder="you@example.com" value={email} onChange={(e) => setEmail(e.target.value)} className="max-w-sm" hint="Miso sends your emails from this address and looks for answers there." />
        {error && <ErrorNote>{error}</ErrorNote>}
        <div className="flex gap-2">
          <Button type="submit" loading={busy === "find"}>
            Next
          </Button>
          {onClose && (
            <Button type="button" variant="ghost" onClick={onClose}>
              Cancel
            </Button>
          )}
        </div>
      </form>
    );
  }

  const known = access.kind === "password" ? MAIL_PROVIDER[access.provider] : null;
  const google = access.kind === "password" && access.provider === "gmail";
  return (
    <div className="space-y-4 px-5 py-4">
      <button type="button" onClick={back} className="flex items-center gap-1.5 text-xs text-muted-foreground hover:text-foreground">
        <ArrowLeft className="size-3.5" /> {email}
      </button>

      {access.kind === "closed" && (
        <Note tone="warn" title={`${access.label} can't be connected`}>
          It doesn&apos;t let other programs in, so Miso can&apos;t send from it or read the answers. Use another address, for example one at Gmail.
        </Note>
      )}

      {access.kind === "microsoft" && (
        <>
          <Note title="Microsoft wants you to sign in on its own page">Outlook, Hotmail and Microsoft 365 no longer take passwords from other programs, not even app passwords.</Note>
          <OwnSignIn who="microsoft" data={data} onChanged={onChanged} onSignIn={onSignIn} />
        </>
      )}

      {(known || access.kind === "unknown") && !ownWay && (
        <form
          className="space-y-3.5"
          onSubmit={(e) => {
            e.preventDefault();
            void connect();
          }}
        >
          {known ? (
            <>
              <div>
                <p className="text-[13px] font-medium text-foreground">{known.label} needs an app password</p>
                <p className="mt-0.5 text-xs leading-relaxed text-muted-foreground">That&apos;s a separate password only for Miso. Your own one doesn&apos;t work here, and you can take this one back at any time.</p>
              </div>
              <ol className="list-decimal space-y-1 pl-5 text-[13px] leading-relaxed text-secondary-foreground marker:text-subtle-foreground">
                {known.steps.map((s) => (
                  <li key={s}>{s}</li>
                ))}
              </ol>
              <div className="flex flex-wrap gap-2">
                {known.passwordsUrl && (
                  <a href={known.passwordsUrl} target="_blank" rel="noreferrer" className={buttonVariants({ variant: "outline", size: "sm" })}>
                    Make an app password <ExternalLink />
                  </a>
                )}
                <a href={known.helpUrl} target="_blank" rel="noreferrer" className={buttonVariants({ variant: "ghost", size: "sm" })}>
                  {known.label}&apos;s own guide <ExternalLink />
                </a>
              </div>
            </>
          ) : (
            <>
              <p className="text-[13px] leading-relaxed text-secondary-foreground">Miso doesn&apos;t know who runs this address. Your mail provider&apos;s help page names two servers, one for reading (IMAP) and one for sending (SMTP).</p>
              <div className="grid gap-3 sm:grid-cols-[1fr_7rem]">
                <Input label="Server for reading (IMAP)" required placeholder="imap.example.com" spellCheck={false} {...typed("imapHost")} />
                <Input label="Port" required inputMode="numeric" {...typed("imapPort")} />
                <Input label="Server for sending (SMTP)" required placeholder="smtp.example.com" spellCheck={false} {...typed("smtpHost")} />
                <Input label="Port" required inputMode="numeric" {...typed("smtpPort")} />
              </div>
              <Input label="User name, if it isn't your address" spellCheck={false} autoComplete="off" {...typed("user")} />
            </>
          )}
          <Input label={known ? "App password" : "Password"} type="password" required autoComplete="off" spellCheck={false} value={password} onChange={(e) => setPassword(e.target.value)} hint="Stays on this computer, encrypted. Miso shows it to nobody but your mail provider." />
          {error && <ErrorNote>{error}</ErrorNote>}
          <div className="flex flex-wrap gap-2">
            <Button type="submit" loading={busy === "connect"} disabled={!password.trim()}>
              Connect
            </Button>
            {onClose && (
              <Button type="button" variant="ghost" onClick={onClose}>
                Cancel
              </Button>
            )}
          </div>
          {google && (
            <p className="text-xs leading-relaxed text-muted-foreground">
              Google doesn&apos;t offer app passwords to every account, for example not to some at a company or a school.{" "}
              <button type="button" className="text-foreground underline underline-offset-4" onClick={() => setOwnWay(true)}>
                Sign in with Google instead
              </button>
            </p>
          )}
        </form>
      )}

      {ownWay && <OwnSignIn who="google" data={data} onChanged={onChanged} onSignIn={onSignIn} />}
    </div>
  );
}
