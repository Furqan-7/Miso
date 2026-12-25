"use client";

import { Download, KeyRound, LogOut, ShieldCheck, Trash2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { useSession } from "@/app/(app)/AppShell";
import { useAction } from "@/app/hooks/useAction";
import { forgetAllEdits } from "@/app/hooks/useEdits";
import { download, post } from "@/app/services/api";
import { Badge, Button, Card, CopyButton, ErrorNote, Input } from "../common";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "../ui/dialog";
import { Row } from "./Row";

function PasswordForm() {
  const { user, reload } = useSession();
  const { busy, error, run } = useAction();
  const [current, setCurrent] = useState("");
  const [password, setPassword] = useState("");
  return (
    <form
      className="space-y-3"
      onSubmit={(e) => {
        e.preventDefault();
        void run(
          "save",
          async () => {
            await post("/auth/password", { current: user.hasPassword ? current : undefined, password });
            setCurrent("");
            setPassword("");
            await reload();
          },
          "Password saved. Your other devices have to sign in again.",
        );
      }}
    >
      <input type="email" name="username" autoComplete="username" value={user.email} readOnly hidden />
      <div className="grid items-start gap-3 sm:grid-cols-2">
        {user.hasPassword && <Input label="Current password" type="password" required autoComplete="current-password" value={current} onChange={(e) => setCurrent(e.target.value)} />}
        <Input label="New password" type="password" required minLength={8} autoComplete="new-password" hint="At least 8 characters" value={password} onChange={(e) => setPassword(e.target.value)} />
      </div>
      {error && <ErrorNote>{error}</ErrorNote>}
      <Button type="submit" variant="secondary" loading={busy === "save"}>
        <KeyRound /> {user.hasPassword ? "Change password" : "Set a password"}
      </Button>
    </form>
  );
}

/** Password, then the QR code, then a first code from the app, then the backup codes. */
function TwoStep() {
  const { user, reload } = useSession();
  const { busy, error, setError, run } = useAction();
  const [open, setOpen] = useState(false);
  const [password, setPassword] = useState("");
  const [code, setCode] = useState("");
  const [setup, setSetup] = useState<{ secret: string; qr: string } | null>(null);
  const [codes, setCodes] = useState<string[] | null>(null);
  const close = () => {
    setOpen(false);
    setPassword("");
    setCode("");
    setSetup(null);
    setCodes(null);
    setError(null);
  };
  const start = () => run("setup", async () => setSetup(await post<{ secret: string; qr: string }>("/auth/two-step/setup", user.hasPassword ? { password } : {})));
  const enable = () =>
    run("enable", async () => {
      setCodes((await post<{ backupCodes: string[] }>("/auth/two-step/enable", { code })).backupCodes);
      await reload();
    });
  const disable = () =>
    run(
      "disable",
      async () => {
        await post("/auth/two-step/disable", { code });
        await reload();
        close();
      },
      "Two-step login is off",
    );
  const submit = (fn: () => unknown) => (e: React.FormEvent) => {
    e.preventDefault();
    void fn();
  };

  return (
    <>
      <div className="flex items-center justify-between gap-4">
        <p className="flex items-center gap-2 text-[13px] text-secondary-foreground">{user.twoStep ? <Badge tone="ok">On</Badge> : <Badge>Off</Badge>}</p>
        <Button size="sm" variant="secondary" onClick={() => setOpen(true)}>
          <ShieldCheck /> {user.twoStep ? "Turn off" : "Turn on"}
        </Button>
      </div>
      <Dialog open={open} onOpenChange={(o) => !o && close()}>
        {/* The backup codes are shown once: a stray click or key must not take them away */}
        <DialogContent onInteractOutside={(e) => codes && e.preventDefault()} onEscapeKeyDown={(e) => codes && e.preventDefault()}>
          {codes ? (
            <>
              <DialogHeader>
                <DialogTitle>Two-step login is on</DialogTitle>
                <DialogDescription>Keep these backup codes somewhere safe. Each one gets you in once if you lose your phone. We can&apos;t show them again.</DialogDescription>
              </DialogHeader>
              <ul className="grid grid-cols-2 gap-1.5 rounded-lg border bg-background/40 p-3 text-center font-mono text-[13px] text-foreground">
                {codes.map((c) => (
                  <li key={c}>{c}</li>
                ))}
              </ul>
              <div className="flex justify-end gap-2">
                <CopyButton text={codes.join("\n")} label="Copy all" copied="Backup codes copied" />
                <Button size="sm" onClick={close}>
                  I saved them
                </Button>
              </div>
            </>
          ) : user.twoStep ? (
            <form className="space-y-4" onSubmit={submit(disable)}>
              <DialogHeader>
                <DialogTitle>Turn off two-step login?</DialogTitle>
                <DialogDescription>Your password alone gets you in after this. Type a code from your app, or a backup code.</DialogDescription>
              </DialogHeader>
              <Input label="Code" required autoFocus autoComplete="one-time-code" value={code} onChange={(e) => setCode(e.target.value)} />
              {error && <ErrorNote>{error}</ErrorNote>}
              <div className="flex justify-end">
                <Button type="submit" variant="danger" loading={busy === "disable"}>
                  Turn it off
                </Button>
              </div>
            </form>
          ) : setup ? (
            <form className="space-y-4" onSubmit={submit(enable)}>
              <DialogHeader>
                <DialogTitle>Scan this with your authenticator app</DialogTitle>
                <DialogDescription>Any app works, like Google Authenticator, 1Password or Authy. Then type the six digits it shows.</DialogDescription>
              </DialogHeader>
              <div className="flex flex-wrap items-center gap-4">
                {/* eslint-disable-next-line @next/next/no-img-element -- a small picture made by our own server */}
                <img src={`data:image/svg+xml;utf8,${encodeURIComponent(setup.qr)}`} alt="QR code for your authenticator app" className="size-40 rounded-lg bg-white p-2" />
                <div className="min-w-0 flex-1 basis-40">
                  <p className="text-xs text-muted-foreground">Can&apos;t scan it? Type this in instead:</p>
                  <p className="mt-1 break-all font-mono text-xs text-foreground">{setup.secret}</p>
                </div>
              </div>
              <Input label="Six-digit code" required autoFocus inputMode="numeric" autoComplete="one-time-code" value={code} onChange={(e) => setCode(e.target.value)} />
              {error && <ErrorNote>{error}</ErrorNote>}
              <div className="flex justify-end">
                <Button type="submit" loading={busy === "enable"}>
                  Turn it on
                </Button>
              </div>
            </form>
          ) : (
            <form className="space-y-4" onSubmit={submit(start)}>
              <DialogHeader>
                <DialogTitle>Turn on two-step login</DialogTitle>
                <DialogDescription>After your password, we ask for a code from an app on your phone. Somebody who has only your password can&apos;t get in.</DialogDescription>
              </DialogHeader>
              {user.hasPassword && <Input label="Your password" type="password" required autoFocus autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} />}
              {error && <ErrorNote>{error}</ErrorNote>}
              <div className="flex justify-end">
                <Button type="submit" loading={busy === "setup"}>
                  Next
                </Button>
              </div>
            </form>
          )}
        </DialogContent>
      </Dialog>
    </>
  );
}

function CloseAccount() {
  const { user, local } = useSession();
  const router = useRouter();
  const { busy, error, setError, run } = useAction();
  const [open, setOpen] = useState(false);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  return (
    <>
      <Button size="sm" variant="danger" onClick={() => setOpen(true)}>
        <Trash2 /> {local ? "Delete everything" : "Delete my account"}
      </Button>
      <Dialog
        open={open}
        onOpenChange={(o) => {
          setOpen(o);
          setError(null);
          setPassword("");
        }}
      >
        <DialogContent>
          <form
            className="space-y-4"
            onSubmit={(e) => {
              e.preventDefault();
              void run("close", async () => {
                await post("/account/delete", { email, password: user.hasPassword ? password : undefined });
                forgetAllEdits();
                router.push(local ? "/open" : "/");
                await new Promise(() => undefined); // nothing to press here any more
              });
            }}
          >
            <DialogHeader>
              <DialogTitle>{local ? "Delete everything for good?" : "Delete your account for good?"}</DialogTitle>
              <DialogDescription>
                {local
                  ? "This removes your profile, resume, drafts, emails, replies, AI key and everything else Miso keeps on this computer, and its access to your mailboxes. Waiting emails never leave. It can't be undone. People who asked not to be emailed stay on the do-not-contact list."
                  : "This removes your profile, resume, drafts, emails, replies and everything else we keep for you, and gives back our access to your mailboxes. Waiting emails never leave. It can't be undone. People who asked not to be emailed stay on our do-not-contact list."}
              </DialogDescription>
            </DialogHeader>
            <Input label={`Type ${user.email} to confirm`} required autoComplete="off" value={email} onChange={(e) => setEmail(e.target.value)} />
            {user.hasPassword && <Input label="Your password" type="password" required autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} />}
            {error && <ErrorNote>{error}</ErrorNote>}
            <div className="flex justify-end gap-2">
              <Button type="button" variant="ghost" onClick={() => setOpen(false)}>
                {local ? "Keep it" : "Keep my account"}
              </Button>
              <Button type="submit" variant="danger" loading={busy === "close"} disabled={email.trim().toLowerCase() !== user.email.toLowerCase()}>
                Delete everything
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>
    </>
  );
}

/** Password, two-step login and other devices: only where there's something to sign in to. */
function SigningIn() {
  const { user } = useSession();
  const { busy, run } = useAction({ toastErrors: true });
  return (
    <>
      <Row title="Signing in" description={user.google ? "You can use Google. A password works too." : "With your email address and password."}>
        <p className="flex flex-wrap items-center gap-2 text-[13px] text-foreground">
          {user.email} {user.emailVerified ? <Badge tone="ok">Confirmed</Badge> : <Badge tone="warn">Not confirmed</Badge>} {user.google && <Badge>Google</Badge>}
        </p>
        <PasswordForm />
      </Row>
      <Row title="Two-step login" description="A code from your phone, on top of your password.">
        <TwoStep />
      </Row>
      <Row title="Other devices" description="Lost a laptop, or used a shared computer?">
        <Button size="sm" variant="secondary" loading={busy === "out"} onClick={() => run("out", () => post("/auth/logout-everywhere"), "Signed out everywhere except here")}>
          <LogOut /> Sign out everywhere else
        </Button>
      </Row>
    </>
  );
}

export function AccountTab() {
  const { local } = useSession();
  const { busy, run } = useAction({ toastErrors: true });
  return (
    <Card className="divide-y">
      {!local && <SigningIn />}
      <Row title="Your data" description={`Everything ${local ? "Miso keeps on this computer" : "we keep for you"}, in one file: profile, emails, replies, applications and more.`}>
        <Button size="sm" variant="secondary" loading={busy === "export"} onClick={() => run("export", () => download("/account/export", "miso-export.json"))}>
          <Download /> Download my data
        </Button>
      </Row>
      <Row title={local ? "Start over" : "Delete account"}>
        <CloseAccount />
      </Row>
    </Card>
  );
}
