"use client";

import { ArrowUpRight, CircleCheck, Send } from "lucide-react";
import { motion, useMotionTemplate, useMotionValue, type Transition } from "motion/react";
import { Instrument_Serif } from "next/font/google";
import Link from "next/link";
import type { ReactNode } from "react";
import { cn } from "@/app/lib/utils";
import { buttonVariants } from "../ui/button";
import { EASE, FEATURES, Grain, Pill } from "./shared";

/**
 * Option C · "Editorial". A large serif display headline (sans for everything else, like the app),
 * then a bento grid where each of the six features is a small looping motion graphic. Tiles have a
 * cursor-following spotlight border.
 */
const serif = Instrument_Serif({ subsets: ["latin"], weight: "400", style: ["normal", "italic"], display: "swap" });
const LOOP = { repeat: Infinity, repeatDelay: 1.2 } as const;

export function HeroC() {
  return (
    <section className="relative isolate overflow-hidden bg-[#050506] pb-28 pt-36 sm:pt-44">
      <div aria-hidden className="pointer-events-none absolute -left-40 -top-40 h-[620px] w-[760px] rounded-full bg-[radial-gradient(closest-side,rgba(76,141,255,0.22),transparent)] blur-3xl" />
      <div aria-hidden className="pointer-events-none absolute -right-40 top-20 h-[520px] w-[620px] rounded-full bg-[radial-gradient(closest-side,rgba(164,139,255,0.14),transparent)] blur-3xl" />
      <Grain opacity={0.09} />

      <div className="relative z-10 mx-auto max-w-6xl px-6">
        <div className="grid items-end gap-10 lg:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)]">
          <motion.h1 className={cn(serif.className, "text-[60px] leading-[0.95] tracking-[-0.02em] text-foreground sm:text-[92px] lg:text-[112px]")} initial={{ opacity: 0, y: 30, filter: "blur(12px)" }} animate={{ opacity: 1, y: 0, filter: "blur(0px)" }} transition={{ duration: 1.1, ease: EASE }}>
            Land the interview,
            <br />
            <span className="italic text-white/55">skip the</span> <span className="italic bg-gradient-to-r from-[#9ab8ff] to-[#c3b4ff] bg-clip-text text-transparent">busywork.</span>
          </motion.h1>
          <motion.div initial={{ opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.9, delay: 0.2, ease: EASE }} className="lg:pb-4">
            <p className="text-[16px] leading-relaxed text-muted-foreground">Miso finds roles that fit you, the person who decides and the words that get a reply. It sends from your own inbox and follows up until they answer.</p>
            <div className="mt-7 flex flex-wrap items-center gap-3">
              <Link href="/auth/signup" className={cn(buttonVariants({ size: "lg" }), "rounded-full px-6")}>
                Start free with your resume
              </Link>
              <a href="#how" className="inline-flex items-center gap-1 text-[14px] text-secondary-foreground underline-offset-4 hover:text-foreground hover:underline">
                How it works <ArrowUpRight className="size-4" />
              </a>
            </div>
          </motion.div>
        </div>

        <div className="mt-16 h-px bg-gradient-to-r from-transparent via-white/15 to-transparent" />

        <div id="product" className="mt-10 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          <Tile n={0} wide>
            <Radar />
          </Tile>
          <Tile n={1}>
            <Graph />
          </Tile>
          <Tile n={2}>
            <Writing />
          </Tile>
          <Tile n={3} wide>
            <SunPath />
          </Tile>
          <Tile n={4}>
            <Sorting />
          </Tile>
          <Tile n={5} wide>
            <Chart />
          </Tile>
        </div>
      </div>
    </section>
  );
}

function Tile({ n, wide, children }: { n: number; wide?: boolean; children: ReactNode }) {
  const x = useMotionValue(-400);
  const y = useMotionValue(-400);
  const spot = useMotionTemplate`radial-gradient(260px circle at ${x}px ${y}px, rgba(120,160,255,0.35), transparent 70%)`;
  const f = FEATURES[n];
  return (
    <motion.div
      initial={{ opacity: 0, y: 24 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.8, delay: 0.3 + n * 0.08, ease: EASE }}
      onPointerMove={(e) => {
        const r = e.currentTarget.getBoundingClientRect();
        x.set(e.clientX - r.left);
        y.set(e.clientY - r.top);
      }}
      onPointerLeave={() => {
        x.set(-400);
        y.set(-400);
      }}
      className={cn("group relative rounded-2xl p-px", wide && "lg:col-span-2")}
    >
      <motion.div aria-hidden className="absolute inset-0 rounded-2xl opacity-0 transition-opacity duration-300 group-hover:opacity-100" style={{ background: spot }} />
      <div className="absolute inset-0 rounded-2xl border border-white/[0.07]" />
      <div className="relative flex h-full flex-col overflow-hidden rounded-[15px] bg-[linear-gradient(180deg,#0f0f12,#0a0a0c)] p-5">
        <div className="relative h-[190px]">{children}</div>
        <div className="mt-5 flex items-baseline gap-3">
          <span className="text-[11px] tabular text-subtle-foreground">0{n + 1}</span>
          <h3 className="text-[15px] font-semibold text-foreground">{f.title}</h3>
        </div>
        <p className="mt-1.5 text-[13px] leading-relaxed text-muted-foreground">{f.body}</p>
      </div>
    </motion.div>
  );
}

// ------------------------------------------------------------------ 1. radar: roles light up with scores
const BLIPS = [
  { x: 28, y: 34, s: 94, c: "var(--success)" },
  { x: 66, y: 26, s: 88, c: "var(--success)" },
  { x: 74, y: 64, s: 81, c: "var(--warning)" },
  { x: 38, y: 72, s: 63, c: "var(--muted-foreground)" },
  { x: 52, y: 46, s: 0, c: "" },
];
function Radar() {
  return (
    <div className="flex h-full items-center gap-6">
      <div className="relative aspect-square h-full shrink-0">
        {[1, 0.7, 0.4].map((k) => (
          <span key={k} className="absolute rounded-full border border-white/[0.08]" style={{ inset: `${((1 - k) / 2) * 100}%` }} />
        ))}
        <span className="absolute inset-x-0 top-1/2 h-px bg-white/[0.06]" />
        <span className="absolute inset-y-0 left-1/2 w-px bg-white/[0.06]" />
        <motion.span className="absolute inset-0 rounded-full bg-[conic-gradient(from_0deg,rgba(76,141,255,0.45),transparent_22%)]" animate={{ rotate: 360 }} transition={{ duration: 4, repeat: Infinity, ease: "linear" }} />
        {BLIPS.slice(0, 4).map((b, i) => (
          <motion.span key={i} className="absolute" style={{ left: `${b.x}%`, top: `${b.y}%` }} animate={{ opacity: [0, 1, 1, 0.35] }} transition={{ duration: 4, delay: (i * 0.9) % 4, repeat: Infinity, times: [0, 0.05, 0.6, 1] }}>
            <span className="absolute -left-1 -top-1 size-2 rounded-full" style={{ background: b.c, boxShadow: `0 0 12px 2px ${b.c}` }} />
            <span className="absolute left-2 -top-2 whitespace-nowrap rounded border border-white/10 bg-black/70 px-1 text-[9px] tabular text-foreground">{b.s}</span>
          </motion.span>
        ))}
      </div>
      <div className="hidden min-w-0 flex-1 space-y-2 sm:block">
        {[
          ["Frontend Engineering Intern", "PayNest · Remote", 94],
          ["Full-stack Engineer", "Tallyhouse · Remote", 88],
          ["AI Engineer (LLM apps)", "Lumen AI · Bangalore", 81],
        ].map(([t, c, sc], i) => (
          <motion.div key={t} className="flex items-center gap-3 rounded-lg border border-white/[0.06] bg-white/[0.02] px-3 py-2" animate={{ opacity: [0.35, 1, 1, 0.35] }} transition={{ duration: 4, delay: i * 0.9, repeat: Infinity, times: [0, 0.1, 0.7, 1] }}>
            <span className="flex size-7 items-center justify-center rounded-full border-2 border-success/60 text-[10px] font-semibold tabular text-foreground">{sc}</span>
            <div className="min-w-0">
              <p className="truncate text-[12px] text-foreground">{t}</p>
              <p className="truncate text-[10px] text-subtle-foreground">{c}</p>
            </div>
          </motion.div>
        ))}
      </div>
    </div>
  );
}

// ------------------------------------------------------------------ 2. graph: company → decision-maker
function Graph() {
  const people = [
    { x: 18, y: 78, i: "DM" },
    { x: 50, y: 86, i: "RK", pick: true },
    { x: 82, y: 78, i: "AR" },
  ];
  return (
    <div className="relative h-full">
      <svg viewBox="0 0 100 100" preserveAspectRatio="none" className="absolute inset-0 size-full" aria-hidden>
        {people.map((p, i) => (
          <motion.line key={i} x1="50" y1="22" x2={p.x} y2={p.y} stroke={p.pick ? "var(--success)" : "rgba(255,255,255,0.15)"} strokeWidth={p.pick ? 0.8 : 0.5} vectorEffect="non-scaling-stroke" initial={{ pathLength: 0 }} animate={{ pathLength: [0, 1, 1, 0] }} transition={{ duration: 4.4, delay: 0.2 * i, times: [0, 0.2, 0.85, 1], ...LOOP }} />
        ))}
      </svg>
      <span className="absolute left-1/2 top-[22%] flex size-10 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-xl border border-white/15 bg-brand/15 text-[13px] font-semibold text-brand shadow-[0_0_30px_-4px_rgba(76,141,255,0.6)]">P</span>
      {people.map((p) => (
        <motion.span key={p.i} className={cn("absolute flex size-9 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full border text-[10px] font-semibold text-foreground", p.pick ? "border-success/60 bg-success/10" : "border-white/10 bg-white/5")} style={{ left: `${p.x}%`, top: `${p.y}%` }} animate={p.pick ? { scale: [1, 1, 1.15, 1, 1], boxShadow: ["0 0 0 0 rgba(62,207,142,0)", "0 0 0 0 rgba(62,207,142,0)", "0 0 0 8px rgba(62,207,142,0.15)", "0 0 0 0 rgba(62,207,142,0)", "0 0 0 0 rgba(62,207,142,0)"] } : {}} transition={{ duration: 4.4, times: [0, 0.25, 0.35, 0.5, 1], ...LOOP }}>
          {p.i}
        </motion.span>
      ))}
      <motion.span className="absolute left-1/2 top-[52%] flex -translate-x-1/2 items-center gap-1 whitespace-nowrap rounded-full border border-success/40 bg-black/70 px-2 py-0.5 font-mono text-[10px] text-foreground" animate={{ opacity: [0, 0, 1, 1, 0], y: [6, 6, 0, 0, -4] }} transition={{ duration: 4.4, times: [0, 0.3, 0.4, 0.85, 1], ...LOOP }}>
        <CircleCheck className="size-3 text-success" /> riya@paynest.io
      </motion.span>
    </div>
  );
}

// ------------------------------------------------------------------ 3. writing: lines draw, details highlight
function Writing() {
  const lines = [0.9, 0.72, 0.84, 0.6, 0.78, 0.4];
  return (
    <div className="flex h-full flex-col rounded-xl border border-white/[0.06] bg-white/[0.02] p-3.5">
      <p className="text-[10px] text-subtle-foreground">To: Riya Kapoor · Co-founder, PayNest</p>
      <div className="mt-3 flex flex-1 flex-col gap-2.5">
        {lines.map((w, i) => (
          <div key={i} className="relative h-2 rounded-full bg-white/[0.04]" style={{ width: `${w * 100}%` }}>
            <motion.div className={cn("absolute inset-y-0 left-0 rounded-full", i === 1 ? "bg-brand/70" : i === 3 ? "bg-success/70" : "bg-white/25")} animate={{ width: ["0%", "100%", "100%", "100%"], opacity: [1, 1, 1, 0] }} transition={{ duration: 5, delay: i * 0.35, times: [0, 0.12, 0.9, 1], repeat: Infinity, repeatDelay: 0 }} />
          </div>
        ))}
      </div>
      <div className="flex items-center gap-1.5">
        <Pill tone="bg-brand">Seed round</Pill>
        <Pill tone="bg-success">Your ShopSmart project</Pill>
      </div>
    </div>
  );
}

// ------------------------------------------------------------------ 4. sun path: wait for 10:00 their time, send
function SunPath() {
  const hold: Transition = { duration: 4.6, times: [0, 0.15, 0.3, 0.45, 0.9, 1], ease: "linear", ...LOOP };
  return (
    <div className="relative h-full">
      {/* the arc of Riya's day; the sun climbs to 10:00, then the email leaves */}
      <div className="absolute inset-x-0 top-0 h-[120px]">
        <svg viewBox="0 0 200 110" preserveAspectRatio="none" className="absolute inset-0 size-full" aria-hidden>
          <defs>
            <linearGradient id="sun" x1="0" x2="1">
              <stop offset="0" stopColor="#4c8dff" />
              <stop offset="1" stopColor="#f5a524" />
            </linearGradient>
          </defs>
          <line x1="0" y1="100" x2="200" y2="100" stroke="rgba(255,255,255,0.12)" vectorEffect="non-scaling-stroke" />
          <path d="M10 100 Q100 -20 190 100" fill="none" stroke="rgba(255,255,255,0.12)" strokeDasharray="3 4" vectorEffect="non-scaling-stroke" />
          <motion.path d="M10 100 Q100 -20 190 100" fill="none" stroke="url(#sun)" strokeWidth="2" strokeLinecap="round" animate={{ pathLength: [0, 0.14, 0.28, 0.42, 0.42, 0.42] }} transition={hold} />
        </svg>
        <span className="absolute left-[42.8%] top-[37.7%] h-[62%] w-px bg-gradient-to-b from-warning/50 to-transparent" />
        <span className="absolute left-[42.8%] top-[94%] -translate-x-1/2 text-[10px] text-warning">10:00</span>
        <motion.span className="absolute size-4 -translate-x-1/2 -translate-y-1/2 rounded-full bg-warning shadow-[0_0_24px_6px_rgba(245,165,36,0.55)]" animate={{ left: ["5%", "17.6%", "30.2%", "42.8%", "42.8%", "42.8%"], top: ["91%", "64.6%", "46.9%", "37.7%", "37.7%", "37.7%"] }} transition={hold} />
        <motion.span className="absolute -translate-x-1/2 -translate-y-1/2 text-brand" animate={{ left: ["42.8%", "42.8%", "42.8%", "42.8%", "92%", "96%"], top: ["37.7%", "37.7%", "37.7%", "37.7%", "4%", "0%"], opacity: [0, 0, 0, 1, 1, 0] }} transition={hold}>
          <Send className="size-4" />
        </motion.span>
      </div>
      <div className="absolute inset-x-0 bottom-0 flex items-end justify-between">
        <div>
          <p className="text-[30px] font-semibold leading-none tracking-tight tabular text-foreground">10:00</p>
          <p className="mt-1 text-[11px] text-subtle-foreground">Riya&apos;s morning · Bangalore</p>
        </div>
        <div className="text-right text-[11px] text-subtle-foreground">
          <p>From asha@gmail.com</p>
          <p>Follow-ups: day 3 · 7 · 14</p>
        </div>
      </div>
    </div>
  );
}

// ------------------------------------------------------------------ 5. sorting: replies drop into lanes
const LANES = [
  { t: "Interested", c: "bg-success", who: "Riya K." },
  { t: "Resume", c: "bg-violet", who: "Sam L." },
  { t: "Referral", c: "bg-brand", who: "Marco B." },
];
function Sorting() {
  return (
    <div className="grid h-full grid-cols-3 gap-2">
      {LANES.map((l, i) => (
        <div key={l.t} className="relative flex flex-col overflow-hidden rounded-xl border border-white/[0.06] bg-white/[0.02] p-2">
          <Pill tone={l.c} className="self-start">
            {l.t}
          </Pill>
          <motion.div className="absolute inset-x-2 rounded-lg border border-white/10 bg-[#141418] px-2 py-1.5 text-[10px] text-foreground shadow-lg" animate={{ top: ["-30%", "-30%", "38%", "38%", "38%"], opacity: [0, 0, 1, 1, 0] }} transition={{ duration: 4.5, delay: i * 0.5, times: [0, 0.1, 0.3, 0.85, 1], ease: EASE, repeat: Infinity }}>
            <p className="font-medium">{l.who}</p>
            <p className="mt-0.5 text-subtle-foreground">just replied</p>
          </motion.div>
          <span className="mt-auto text-[10px] tabular text-subtle-foreground">{[4, 2, 1][i]} this week</span>
        </div>
      ))}
    </div>
  );
}

// ------------------------------------------------------------------ 6. chart: reply rate climbs
function Chart() {
  const d = "M0 150 C 60 140, 90 120, 140 122 S 230 96, 280 90 S 380 60, 430 52 S 520 30, 600 18";
  return (
    <div className="flex h-full gap-6">
      <div className="flex shrink-0 flex-col justify-between">
        <div>
          <p className="text-[11px] text-subtle-foreground">Reply rate</p>
          <p className="mt-1 text-[40px] font-semibold leading-none tracking-tight text-foreground">31%</p>
          <p className="mt-1 text-[11px] text-success">+18 pts since week 1</p>
        </div>
        <div className="space-y-1.5 text-[11px]">
          {[
            ["Founders", "41%", "bg-chart-3"],
            ["Startups", "34%", "bg-chart-1"],
            ["MNCs", "9%", "bg-chart-4"],
          ].map(([k, v, c]) => (
            <p key={k} className="flex items-center gap-2 text-secondary-foreground">
              <span className={cn("size-1.5 rounded-full", c)} /> {k} <span className="tabular text-foreground">{v}</span>
            </p>
          ))}
        </div>
      </div>
      <div className="relative min-w-0 flex-1">
        <svg viewBox="0 0 600 170" preserveAspectRatio="none" className="absolute inset-0 size-full" aria-hidden>
          <defs>
            <linearGradient id="area" x1="0" x2="0" y1="0" y2="1">
              <stop offset="0" stopColor="rgba(76,141,255,0.35)" />
              <stop offset="1" stopColor="rgba(76,141,255,0)" />
            </linearGradient>
          </defs>
          {[40, 80, 120].map((y) => (
            <line key={y} x1="0" x2="600" y1={y} y2={y} stroke="rgba(255,255,255,0.05)" vectorEffect="non-scaling-stroke" />
          ))}
          <motion.path d={`${d} L600 170 L0 170 Z`} fill="url(#area)" animate={{ opacity: [0, 1, 1, 0] }} transition={{ duration: 5, times: [0, 0.4, 0.9, 1], repeat: Infinity }} />
          <motion.path d={d} fill="none" stroke="#4c8dff" strokeWidth="2.5" vectorEffect="non-scaling-stroke" style={{ filter: "drop-shadow(0 0 6px rgba(76,141,255,0.8))" }} animate={{ pathLength: [0, 1, 1, 1], opacity: [1, 1, 1, 0] }} transition={{ duration: 5, times: [0, 0.4, 0.9, 1], repeat: Infinity, ease: "easeInOut" }} />
        </svg>
        {["Wk 1", "Wk 2", "Wk 3", "Wk 4"].map((w, i) => (
          <span key={w} className="absolute bottom-0 text-[10px] text-subtle-foreground" style={{ left: `${i * 31}%` }}>
            {w}
          </span>
        ))}
      </div>
    </div>
  );
}
