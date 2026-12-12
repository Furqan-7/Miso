"use client";

import { AlertCircle, ArrowRight, Eye, EyeOff, LoaderCircle } from "lucide-react";
import { motion } from "motion/react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useState } from "react";
import { cn } from "@/app/lib/utils";
import { errorMessage, post } from "@/app/services/api";
import type { User } from "@/app/types/api";
import { Wordmark } from "../public/Chrome";
import { FIELD, LABEL, PAGE, PRIMARY, SECONDARY, TEXT_LINK } from "../public/styles";
import { AuthShowcase } from "./AuthShowcase";

const EASE = [0.22, 1, 0.36, 1] as const;

const COPY = {
  signin: {
    title: "Welcome back.",
    sub: "Your threads are waiting.",
    lead: "Sign in to see new replies, drafts to approve and your pipeline.",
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

export function AuthForm({ mode }: { mode: "signin" | "signup" }) {
  const router = useRouter();
  const params = useSearchParams();
  const [form, setForm] = useState({ name: "", email: "", password: "", inviteCode: params.get("invite") ?? "" });
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [show, setShow] = useState(false);
  const signin = mode === "signin";
  const copy = COPY[mode];

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const body = signin ? { email: form.email, password: form.password } : { ...form, inviteCode: form.inviteCode || undefined };
      const { user } = await post<{ user: User }>(`/auth/${signin ? "login" : "signup"}`, body);
      const next = params.get("next");
      router.push(!signin || !user.onboardedAt ? "/onboarding" : next && next.startsWith("/") && !next.startsWith("//") ? next : "/dashboard");
    } catch (err) {
      setError(errorMessage(err));
      setBusy(false);
    }
  };

  return (
    <div className={cn("grid lg:grid-cols-[minmax(0,1fr)_minmax(0,1.05fr)]", PAGE)}>
      <div className="flex min-h-dvh flex-col px-6 sm:px-10">
        <div className="flex h-[62px] items-center justify-between">
          <Wordmark />
          <Link href={copy.other.href} className={SECONDARY}>
            {copy.other.label}
          </Link>
        </div>

        <motion.div
          className="mx-auto flex w-full max-w-[380px] flex-1 flex-col justify-center py-14"
          initial={{ opacity: 0, y: 14 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.7, ease: EASE }}
        >
          <h1 className="text-[34px] font-medium leading-[40px] tracking-[-0.045em]">
            <span className="block text-white">{copy.title}</span>
            <span className="block text-[#a9a9a9]">{copy.sub}</span>
          </h1>
          <p className="mt-[18px] text-[14.5px] leading-5 tracking-[-0.01em] text-[#bcbcbc]">{copy.lead}</p>

          <form onSubmit={submit} className="mt-9 grid gap-4">
            {!signin && (
              <div className="grid gap-2">
                <label htmlFor="name" className={LABEL}>
                  Full name
                </label>
                <input id="name" required autoComplete="name" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} className={FIELD} />
              </div>
            )}
            <div className="grid gap-2">
              <label htmlFor="email" className={LABEL}>
                Email
              </label>
              <input
                id="email"
                type="email"
                required
                autoComplete="email"
                placeholder="you@example.com"
                value={form.email}
                onChange={(e) => setForm({ ...form, email: e.target.value })}
                className={FIELD}
              />
            </div>
            <div className="grid gap-2">
              <label htmlFor="password" className={LABEL}>
                Password
              </label>
              <div className="relative">
                <input
                  id="password"
                  type={show ? "text" : "password"}
                  required
                  minLength={8}
                  autoComplete={signin ? "current-password" : "new-password"}
                  value={form.password}
                  onChange={(e) => setForm({ ...form, password: e.target.value })}
                  className={cn(FIELD, "pr-10")}
                />
                <button
                  type="button"
                  onClick={() => setShow(!show)}
                  aria-label={show ? "Hide password" : "Show password"}
                  className="absolute inset-y-0 right-0 flex w-10 items-center justify-center text-[#6b6b6b] transition-colors hover:text-[#ededed]"
                >
                  {show ? <EyeOff className="size-4" strokeWidth={1.75} /> : <Eye className="size-4" strokeWidth={1.75} />}
                </button>
              </div>
              {!signin && <p className="font-mono text-[10.5px] text-[#666]">At least 8 characters</p>}
            </div>
            {!signin && (
              <div className="grid gap-2">
                <label htmlFor="invite" className={LABEL}>
                  College invite code <span className="font-normal text-[#6b6b6b]">(optional)</span>
                </label>
                <input id="invite" value={form.inviteCode} onChange={(e) => setForm({ ...form, inviteCode: e.target.value })} className={FIELD} />
              </div>
            )}
            {error && (
              <p role="alert" className="flex items-start gap-2 rounded-[7px] border border-[#3a2424] bg-[#1a1313] px-3 py-2.5 text-[12.5px] leading-[18px] text-[#efa7a7]">
                <AlertCircle className="mt-px size-3.5 shrink-0" />
                {error}
              </p>
            )}
            <button type="submit" disabled={busy} className={cn(PRIMARY, "mt-2 h-[40px] w-full text-[12px]")}>
              {busy && <LoaderCircle className="size-3.5 animate-spin" />}
              {copy.submit}
              {!busy && <ArrowRight className="size-3.5" />}
            </button>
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
            <Link href={copy.other.href} className={TEXT_LINK}>
              {signin ? "Create an account" : "Sign in"}
            </Link>
          </p>
        </motion.div>

        <div className="flex flex-col items-center gap-2 pb-6 text-center text-[11.5px] text-[#5f5f5f] sm:flex-row sm:justify-between sm:text-left">
          <span>Emails are only ever sent from mailboxes you connect.</span>
          <span className="flex gap-4">
            <Link href="/terms" className="text-[#8a8a8a] transition-colors hover:text-white">
              Terms
            </Link>
            <Link href="/privacy" className="text-[#8a8a8a] transition-colors hover:text-white">
              Privacy
            </Link>
          </span>
        </div>
      </div>
      <AuthShowcase />
    </div>
  );
}
