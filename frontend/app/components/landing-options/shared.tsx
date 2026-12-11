"use client";

import { Menu } from "lucide-react";
import { animate, motion, useMotionValue, useMotionValueEvent, useReducedMotion, useScroll, useTransform } from "motion/react";
import Link from "next/link";
import { useCallback, useEffect, useState, type ReactNode } from "react";
import { cn } from "@/app/lib/utils";
import { LogoMark } from "../Logo";
import { buttonVariants } from "../ui/button";
import { Sheet, SheetContent, SheetTitle, SheetTrigger } from "../ui/sheet";

/**
 * Shared pieces for the three landing hero options. Everything here uses the app's own design
 * tokens (globals.css), so the landing reads as the same product as the dashboard and auth pages.
 * Sample data only: nothing here calls the API.
 */

export const BRAND = "Miso";
export const EASE = [0.22, 1, 0.36, 1] as const;

export function Wordmark({ className }: { className?: string }) {
  return (
    <span className={cn("inline-flex items-center gap-2", className)}>
      <LogoMark />
      <span className="text-[15px] font-semibold tracking-tight text-foreground">{BRAND}</span>
    </span>
  );
}

const LINKS = [
  { href: "#product", label: "Product" },
  { href: "#how", label: "How it works" },
  { href: "#pricing", label: "Pricing" },
  { href: "#faq", label: "FAQ" },
];

export function LandingNav() {
  const { scrollY } = useScroll();
  const [scrolled, setScrolled] = useState(false);
  useMotionValueEvent(scrollY, "change", (y) => setScrolled(y > 12));

  return (
    <motion.header initial={{ y: -16, opacity: 0 }} animate={{ y: 0, opacity: 1 }} transition={{ duration: 0.6, ease: EASE }} className="fixed inset-x-0 top-0 z-40 flex justify-center px-4 pt-3">
      <nav
        aria-label="Main"
        className={cn(
          "flex w-full max-w-6xl items-center justify-between rounded-2xl border px-3 py-2 transition-[background-color,border-color,backdrop-filter] duration-300",
          scrolled ? "border-border-strong bg-background/70 backdrop-blur-xl" : "border-transparent bg-transparent",
        )}
      >
        <Link href="/" aria-label={`${BRAND} home`}>
          <Wordmark />
        </Link>
        <div className="hidden items-center gap-1 md:flex">
          {LINKS.map((l) => (
            <a key={l.href} href={l.href} className="rounded-lg px-3 py-1.5 text-[13px] text-muted-foreground transition hover:text-foreground">
              {l.label}
            </a>
          ))}
        </div>
        <div className="flex items-center gap-1.5">
          <Link href="/auth/signin" className={cn(buttonVariants({ variant: "ghost" }), "hidden sm:inline-flex")}>
            Sign in
          </Link>
          <Link href="/auth/signup" className={cn(buttonVariants(), "rounded-full px-4")}>
            Get started
          </Link>
          <Sheet>
            <SheetTrigger className={cn(buttonVariants({ variant: "ghost", size: "icon" }), "md:hidden")} aria-label="Open menu">
              <Menu />
            </SheetTrigger>
            <SheetContent side="right" className="p-6">
              <SheetTitle className="sr-only">Menu</SheetTitle>
              <Wordmark />
              <div className="mt-6 flex flex-col gap-1">
                {LINKS.map((l) => (
                  <a key={l.href} href={l.href} className="rounded-lg px-2 py-2 text-sm text-secondary-foreground hover:bg-accent">
                    {l.label}
                  </a>
                ))}
                <Link href="/auth/signin" className="rounded-lg px-2 py-2 text-sm text-secondary-foreground hover:bg-accent">
                  Sign in
                </Link>
              </div>
            </SheetContent>
          </Sheet>
        </div>
      </nav>
    </motion.header>
  );
}

/** Review-only pill for flipping between the three options. Not part of the final page. */
export function OptionSwitcher({ current }: { current: "a" | "b" | "c" }) {
  const opts = [
    { id: "a", name: "Eclipse" },
    { id: "b", name: "Beam" },
    { id: "c", name: "Editorial" },
  ] as const;
  return (
    <div className="fixed inset-x-0 bottom-4 z-50 flex justify-center px-4">
      <div className="flex items-center gap-1 rounded-full border border-border-strong bg-popover/90 p-1 text-[12px] shadow-[0_20px_50px_-20px_rgba(0,0,0,0.9)] backdrop-blur-xl">
        <Link href="/landing-options" className="hidden px-2.5 text-subtle-foreground hover:text-foreground sm:inline">
          Options
        </Link>
        {opts.map((o) => (
          <Link key={o.id} href={`/landing-options/${o.id}`} className={cn("rounded-full px-3 py-1.5 transition", current === o.id ? "bg-primary text-primary-foreground" : "text-secondary-foreground hover:bg-accent")}>
            {o.id.toUpperCase()}
            <span className="hidden sm:inline"> · {o.name}</span>
          </Link>
        ))}
      </div>
    </div>
  );
}

/** The dot grid + single blue/violet glow the auth showcase and dashboard preview use. */
export function Backdrop({ className }: { className?: string }) {
  return (
    <>
      <div aria-hidden className={cn("dot-grid pointer-events-none absolute inset-0 [mask-image:radial-gradient(60%_50%_at_50%_0%,black,transparent)]", className)} />
      <div aria-hidden className="pointer-events-none absolute left-1/2 top-[-280px] h-[560px] w-[920px] -translate-x-1/2 rounded-full bg-[radial-gradient(closest-side,rgba(76,141,255,0.26),rgba(164,139,255,0.1)_55%,transparent)] blur-2xl" />
    </>
  );
}

/**
 * Auto-advancing step index. `durations` is per step (ms). Clicking a step restarts its timer.
 * `round` counts completed loops so scenes can remount and replay.
 */
export function useStepper(durations: readonly number[]) {
  const reduce = useReducedMotion();
  const [state, setState] = useState({ step: 0, round: 0, nonce: 0 });
  const [paused, setPaused] = useState(false);
  useEffect(() => {
    if (reduce || paused) return;
    const t = setTimeout(() => setState((s) => (s.step + 1 >= durations.length ? { step: 0, round: s.round + 1, nonce: s.nonce } : { ...s, step: s.step + 1 })), durations[state.step]);
    return () => clearTimeout(t);
  }, [state, durations, reduce, paused]);
  const go = useCallback((step: number) => setState((s) => ({ step, round: s.round, nonce: s.nonce + 1 })), []);
  return { step: state.step, round: state.round, key: `${state.round}-${state.nonce}-${state.step}`, go, paused: paused || !!reduce, setPaused, reduce: !!reduce };
}

/** Number of characters of a string to show, typed at `cps` characters per second. */
export function useTyped(total: number, cps = 45, delay = 0) {
  const reduce = useReducedMotion();
  const [n, setN] = useState(reduce ? total : 0);
  useEffect(() => {
    if (reduce) return;
    let id: ReturnType<typeof setInterval> | undefined;
    const start = setTimeout(() => {
      id = setInterval(() => setN((c) => (c >= total ? c : c + 1)), 1000 / cps);
    }, delay);
    return () => {
      clearTimeout(start);
      if (id) clearInterval(id);
    };
  }, [total, cps, delay, reduce]);
  return Math.min(n, total);
}

export function Typed({ text, cps = 45, delay = 0, caret = true, className }: { text: string; cps?: number; delay?: number; caret?: boolean; className?: string }) {
  const n = useTyped(text.length, cps, delay);
  return (
    <span className={className}>
      {text.slice(0, n)}
      {caret && n < text.length && <span className="ml-px inline-block h-[1.05em] w-[1.5px] translate-y-[2px] animate-pulse bg-foreground/80" />}
    </span>
  );
}

/** Animates from its last value to `to` whenever `to` changes. */
export function CountUp({ to, duration = 1.1, delay = 0 }: { to: number; duration?: number; delay?: number }) {
  const mv = useMotionValue(0);
  const text = useTransform(mv, (v) => Math.round(v).toLocaleString("en-US"));
  useEffect(() => {
    const c = animate(mv, to, { duration, delay, ease: EASE });
    return () => c.stop();
  }, [mv, to, duration, delay]);
  return <motion.span className="tabular">{text}</motion.span>;
}

/** The same progress ring the dashboard's pipeline row uses. */
export function Ring({ value, frac, color, size = 36, label }: { value: ReactNode; frac: number; color: string; size?: number; label?: boolean }) {
  const r = 13;
  const c = 2 * Math.PI * r;
  return (
    <div className="relative shrink-0" style={{ width: size, height: size }}>
      <svg viewBox="0 0 32 32" className="size-full -rotate-90">
        <circle cx="16" cy="16" r={r} fill="none" stroke="var(--muted)" strokeWidth="3" />
        <motion.circle cx="16" cy="16" r={r} fill="none" stroke={color} strokeWidth="3" strokeLinecap="round" strokeDasharray={c} initial={{ strokeDashoffset: c }} animate={{ strokeDashoffset: c * (1 - frac) }} transition={{ duration: 1, ease: EASE }} />
      </svg>
      {label !== false && <span className="absolute inset-0 flex items-center justify-center text-[11px] font-semibold tabular text-foreground">{value}</span>}
    </div>
  );
}

/** Small status pill with a coloured dot, as used across the app. */
export function Pill({ tone, children, className }: { tone: string; children: ReactNode; className?: string }) {
  return (
    <span className={cn("inline-flex shrink-0 items-center gap-1 rounded-full border px-1.5 py-px text-[10px] text-secondary-foreground", className)}>
      <span className={cn("size-1.5 rounded-full", tone)} />
      {children}
    </span>
  );
}

export function LivePill() {
  return (
    <span className="inline-flex h-6 items-center gap-1.5 rounded-full border border-border-strong bg-card px-2 text-[11px] font-medium text-foreground">
      <span className="relative flex size-1.5">
        <span className="absolute inline-flex size-full animate-ping rounded-full bg-success opacity-60" />
        <span className="relative inline-flex size-1.5 rounded-full bg-success" />
      </span>
      Live
    </span>
  );
}

/** Six features, in the order a job moves through the product. Shared copy across options. */
export const FEATURES = [
  { id: "discover", title: "Find matching jobs", short: "Discover", body: "Pulls fresh roles from Greenhouse, Lever, Ashby, YC and more every few hours, and scores each one against your resume." },
  { id: "people", title: "Find the right person", short: "People", body: "Finds the founder, CTO or hiring manager behind the role and verifies their email before anything is sent." },
  { id: "write", title: "Write the email", short: "Write", body: "Drafts a short note that points to your most relevant project, checked for tone and spam risk." },
  { id: "send", title: "Send and follow up", short: "Send", body: "Sends from your own Gmail or Outlook at 10am their time, then follows up until they reply." },
  { id: "inbox", title: "Sort the replies", short: "Inbox", body: "Reads every reply, tags it (interested, resume request, referral, out of office) and drafts your answer." },
  { id: "track", title: "Track and learn", short: "Track", body: "Moves each company through your pipeline and shows who replies most, so next week goes better." },
] as const;

/** Film grain overlay (SVG turbulence), the texture most premium dark pages add over glows. */
const NOISE = "url(\"data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' width='160' height='160'><filter id='n'><feTurbulence type='fractalNoise' baseFrequency='0.9' numOctaves='3' stitchTiles='stitch'/></filter><rect width='100%' height='100%' filter='url(%23n)'/></svg>\")";
export function Grain({ opacity = 0.07 }: { opacity?: number }) {
  return <div aria-hidden className="pointer-events-none absolute inset-0 z-[1] mix-blend-overlay" style={{ backgroundImage: NOISE, opacity }} />;
}

/** Deterministic pseudo-random numbers, so server and client render the same star field. */
export function seeded(seed: number) {
  let s = seed;
  return () => {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };
}

export function Stars({ count = 60, seed = 7, className }: { count?: number; seed?: number; className?: string }) {
  const r = seeded(seed);
  const stars = Array.from({ length: count }, () => ({ x: r() * 100, y: r() * 100, s: r() < 0.85 ? 1 : 2, d: 2 + r() * 4, delay: r() * 4 }));
  return (
    <div aria-hidden className={cn("pointer-events-none absolute inset-0", className)}>
      {stars.map((st, i) => (
        <motion.span
          key={i}
          className="absolute rounded-full bg-white"
          style={{ left: `${st.x}%`, top: `${st.y}%`, width: st.s, height: st.s }}
          animate={{ opacity: [0.15, 0.8, 0.15] }}
          transition={{ duration: st.d, delay: st.delay, repeat: Infinity, ease: "easeInOut" }}
        />
      ))}
    </div>
  );
}
