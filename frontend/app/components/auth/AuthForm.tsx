"use client";

import { LoaderCircle } from "lucide-react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { useAction } from "@/app/hooks/useAction";
import { useApi } from "@/app/hooks/useApi";
import { safeNext } from "@/app/lib/next";
import { cn } from "@/app/lib/utils";
import { errorMessage, post } from "@/app/services/api";
import type { User } from "@/app/types/api";
import { useToast } from "../common";
import { SECONDARY, TEXT_LINK } from "../public/styles";
import { AuthFrame } from "./AuthFrame";
import { AuthDone, AuthError, AuthField, AuthSubmit, PasswordField } from "./fields";

const COPY = {
  signin: {
    title: "Welcome back.",
    sub: "Your threads are waiting.",
    lead: "Sign in to see new replies, emails to approve and your applications.",
    submit: "Sign in",
    other: { label: "Sign up", href: "/auth/signup" },
  },
  signup: {
    title: "Create your account.",
    sub: "It takes three minutes.",
    lead: "Next you upload your resume and connect Gmail or Outlook.",
    submit: "Create account",
    other: { label: "Sign in", href: "/auth/signin" },
  },
};
const GOOGLE_ERROR: Record<string, string> = {
  denied: "You stopped at Google, so nothing happened.",
  expired: "That took too long. Try again.",
  failed: "Google couldn't sign you in. Try again, or use your password.",
};
/** What to remember while the browser is away at Google. */
const TRIP = "miso:google";

type Answer = { user: User } | { twoStep: string };

const timezone = () => Intl.DateTimeFormat().resolvedOptions().timeZone;

function GoogleMark() {
  return (
    <svg viewBox="0 0 48 48" className="size-4" aria-hidden>
      <path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z" />
      <path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z" />
      <path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z" />
      <path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z" />
    </svg>
  );
}

export function AuthForm({ mode }: { mode: "signin" | "signup" }) {
  const router = useRouter();
  const params = useSearchParams();
  const toast = useToast();
  const { busy, error, setError, run } = useAction();
  const { data: providers } = useApi<{ google: boolean }>("/auth/providers");
  const [form, setForm] = useState({ name: "", email: "", password: "", inviteCode: params.get("invite") ?? new URLSearchParams(params.get("next")?.match(/^\/org\?(.*)$/)?.[1]).get("invite") ?? "" });
  const [ticket, setTicket] = useState<string | null>(null);
  const [code, setCode] = useState("");
  const [backup, setBackup] = useState(false);
  const [next, setNext] = useState(params.get("next"));
  const signin = mode === "signin";
  const copy = COPY[mode];
  // Changing between the two forms keeps where they were going, and the college that invited them
  const goal = !signin && form.inviteCode ? `/org?invite=${encodeURIComponent(form.inviteCode)}` : next;
  const other = { ...copy.other, href: goal ? `${copy.other.href}?next=${encodeURIComponent(goal)}` : copy.other.href };
  const googleTicket = params.get("google");
  const googleError = params.get("google_error");

  /** Signed in: off to where they were going. New people set up their profile first. */
  const enter = (user: User, to = next) => {
    const wanted = safeNext(to);
    router.push(wanted?.startsWith("/extension/connect") || (wanted && user.onboardedAt) ? wanted : user.onboardedAt ? "/dashboard" : "/onboarding");
  };
  const follow = (a: Answer, to = next) => ("twoStep" in a ? setTicket(a.twoStep) : enter(a.user, to));

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    void run("password", async () => {
      if (signin) follow(await post<Answer>("/auth/login", { email: form.email, password: form.password }));
      else follow(await post<Answer>("/auth/signup", { ...form, inviteCode: form.inviteCode || undefined, timezone: timezone() }));
    });
  };
  const submitCode = (e: React.FormEvent) => {
    e.preventDefault();
    void run("code", async () => enter((await post<{ user: User }>("/auth/two-step", { ticket, code })).user));
  };
  const google = () =>
    run("google", async () => {
      const { url } = await post<{ url: string }>("/auth/google/start");
      sessionStorage.setItem(TRIP, JSON.stringify({ next, invite: form.inviteCode || null }));
      window.location.assign(url);
      await new Promise(() => undefined); // the page is leaving; keep the button busy until it's gone
    });

  // Back from Google. React runs effects twice in development, and a ticket works once
  const finishing = useRef(false);
  useEffect(() => {
    if (!googleTicket || finishing.current) return;
    finishing.current = true;
    const trip = JSON.parse(sessionStorage.getItem(TRIP) ?? "{}") as { next?: string | null; invite?: string | null };
    sessionStorage.removeItem(TRIP);
    void run("back", async () => {
      const a = await post<Answer>("/auth/google/finish", { ticket: googleTicket, timezone: timezone() });
      setNext(trip.next ?? null);
      if ("user" in a && trip.invite && !a.user.orgId) await post("/org/join", { inviteCode: trip.invite }).catch((e) => toast(`Your invite code didn't work: ${errorMessage(e)}`, "bad"));
      follow(a, trip.next ?? null);
    });
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  if (ticket)
    return (
      <AuthFrame title="One more step." sub="Enter your code." lead={backup ? "Type one of the backup codes you saved. Each works once." : "Open your authenticator app and type the six digits it shows for Miso."} other={copy.other}>
        <form onSubmit={submitCode} className="grid gap-4">
          <AuthField key={String(backup)} id="code" label={backup ? "Backup code" : "Six-digit code"} required autoFocus autoComplete="one-time-code" inputMode={backup ? "text" : "numeric"} value={code} onChange={(e) => setCode(e.target.value)} />
          {error && <AuthError>{error}</AuthError>}
          <AuthSubmit busy={busy === "code"}>Sign in</AuthSubmit>
        </form>
        <div className="mt-7 flex flex-wrap gap-x-5 gap-y-2 text-[13px] text-[#8a8a8a]">
          <button
            className={TEXT_LINK}
            onClick={() => {
              setBackup(!backup);
              setCode("");
              setError(null);
            }}
          >
            {backup ? "Use the app instead" : "I don't have my phone"}
          </button>
          <button
            className={TEXT_LINK}
            onClick={() => {
              setTicket(null);
              setCode("");
              setError(null);
            }}
          >
            Start again
          </button>
        </div>
      </AuthFrame>
    );

  if (googleTicket && !error)
    return (
      <AuthFrame title="Signing you in." sub="One moment." other={copy.other}>
        <p className="flex items-center gap-2 text-[13px] text-[#bcbcbc]">
          <LoaderCircle className="size-4 animate-spin" /> Checking with Google…
        </p>
      </AuthFrame>
    );

  const problem = error ?? (googleError ? (GOOGLE_ERROR[googleError] ?? GOOGLE_ERROR.failed) : null);
  return (
    <AuthFrame title={copy.title} sub={copy.sub} lead={copy.lead} other={other}>
      {params.get("reset") === "done" && !error && (
        <div className="mb-4">
          <AuthDone>Your password is changed. Sign in with the new one.</AuthDone>
        </div>
      )}
      {providers?.google && (
        <>
          <button type="button" onClick={google} disabled={busy !== null} className={cn(SECONDARY, "h-[40px] w-full gap-2.5 text-[12px] disabled:opacity-60")}>
            {busy === "google" ? <LoaderCircle className="size-3.5 animate-spin" /> : <GoogleMark />} Continue with Google
          </button>
          <div className="my-5 flex items-center gap-3 text-[11px] text-[#5f5f5f] before:h-px before:flex-1 before:bg-[#232323] after:h-px after:flex-1 after:bg-[#232323]">or</div>
        </>
      )}
      <form onSubmit={submit} className="grid gap-4">
        {!signin && <AuthField id="name" label="Full name" required autoComplete="name" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />}
        <AuthField id="email" label="Email" type="email" required autoComplete="email" placeholder="you@example.com" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} />
        <PasswordField
          isNew={!signin}
          value={form.password}
          onChange={(password) => setForm({ ...form, password })}
          aside={
            signin && (
              <Link href="/auth/forgot" className="text-[12px] text-[#8a8a8a] transition-colors hover:text-white">
                Forgot it?
              </Link>
            )
          }
        />
        {!signin && (
          <AuthField
            id="invite"
            label={
              <>
                College invite code <span className="font-normal text-[#6b6b6b]">(optional)</span>
              </>
            }
            value={form.inviteCode}
            onChange={(e) => setForm({ ...form, inviteCode: e.target.value })}
          />
        )}
        {problem && <AuthError>{problem}</AuthError>}
        <AuthSubmit busy={busy === "password"}>{copy.submit}</AuthSubmit>
      </form>

      {!signin && (
        <p className="mt-4 text-[12px] leading-[18px] text-[#6b6b6b]">
          By creating an account you agree to the{" "}
          <Link href="/terms" className={TEXT_LINK}>
            Terms of Service
          </Link>{" "}
          and the{" "}
          <Link href="/privacy" className={TEXT_LINK}>
            Privacy Policy
          </Link>
          .
        </p>
      )}
      <p className="mt-7 text-[13px] tracking-[-0.01em] text-[#8a8a8a]">
        {signin ? "New to Miso? " : "Already have an account? "}
        <Link href={other.href} className={TEXT_LINK}>
          {signin ? "Create an account" : "Sign in"}
        </Link>
      </p>
    </AuthFrame>
  );
}
