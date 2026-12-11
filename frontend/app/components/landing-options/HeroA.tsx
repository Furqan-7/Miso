"use client";

import { ArrowRight, ArrowUpRight, Pause, Play } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import Link from "next/link";
import { cn } from "@/app/lib/utils";
import { buttonVariants } from "../ui/button";
import { SCENE_CRUMBS, SCENES } from "./scenes";
import { Backdrop, BRAND, EASE, FEATURES, LivePill, useStepper } from "./shared";

/**
 * Option A · "Feature stage". Split hero: copy and a six-step feature list on the left, one
 * dashboard-styled panel on the right that plays a short motion scene for the active feature.
 */
const DURATIONS = [6000, 5600, 6400, 5400, 5200, 5800] as const;

export function HeroA() {
  const s = useStepper(DURATIONS);
  const Scene = SCENES[s.step];

  return (
    <section className="relative overflow-hidden pb-24 pt-28 sm:pt-36">
      <Backdrop />
      <div className="relative mx-auto grid max-w-6xl items-start gap-12 px-6 lg:grid-cols-[minmax(0,0.9fr)_minmax(0,1.1fr)] lg:gap-14">
        {/* copy + stepper */}
        <div>
          <motion.div initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.6, ease: EASE }}>
            <Link href="/auth/signup" className="group inline-flex items-center gap-2 rounded-full border border-border-strong bg-card/70 py-1 pl-1 pr-3 text-[12px] text-secondary-foreground backdrop-blur transition hover:border-foreground/30">
              <span className="rounded-full bg-brand/15 px-2 py-0.5 font-medium text-brand">New</span>
              Replies sorted in Gmail and Outlook
              <ArrowRight className="size-3 transition-transform group-hover:translate-x-0.5" />
            </Link>
          </motion.div>
          <motion.h1
            className="display mt-6 text-[44px] text-foreground sm:text-[60px]"
            initial={{ opacity: 0, y: 24, filter: "blur(10px)" }}
            animate={{ opacity: 1, y: 0, filter: "blur(0px)" }}
            transition={{ duration: 0.9, delay: 0.05, ease: EASE }}
          >
            Apply less.
            <br />
            <span className="bg-gradient-to-b from-foreground via-foreground/80 to-foreground/35 bg-clip-text text-transparent">Hear back more.</span>
          </motion.h1>
          <motion.p className="mt-5 max-w-md text-[16px] leading-relaxed text-muted-foreground" initial={{ opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.8, delay: 0.15, ease: EASE }}>
            {BRAND} finds roles that fit you, the person who decides, and the words that get a reply. Then it follows up from your own inbox.
          </motion.p>
          <motion.div className="mt-7 flex flex-wrap items-center gap-3" initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.7, delay: 0.25, ease: EASE }}>
            <Link href="/auth/signup" className={cn(buttonVariants({ size: "lg" }), "rounded-full px-6")}>
              Start free with your resume
            </Link>
            <a href="#how" className={cn(buttonVariants({ variant: "outline", size: "lg" }), "rounded-full bg-transparent px-5")}>
              See how it works <ArrowUpRight />
            </a>
          </motion.div>

          <motion.ol className="mt-10 flex flex-col" initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ duration: 0.8, delay: 0.4 }} aria-label="What it does">
            {FEATURES.map((f, i) => {
              const active = s.step === i;
              return (
                <li key={f.id} className="relative border-t first:border-t-0">
                  <button onClick={() => s.go(i)} aria-current={active} className="group flex w-full items-start gap-3 py-3 text-left">
                    <span className={cn("mt-px flex size-5 shrink-0 items-center justify-center rounded-md border text-[10px] tabular transition-colors", active ? "border-foreground/40 bg-foreground text-background" : "text-subtle-foreground group-hover:text-foreground")}>{i + 1}</span>
                    <span className="min-w-0 flex-1">
                      <span className={cn("block text-[14px] font-medium transition-colors", active ? "text-foreground" : "text-muted-foreground group-hover:text-secondary-foreground")}>{f.title}</span>
                      <AnimatePresence initial={false}>
                        {active && (
                          <motion.span initial={{ height: 0, opacity: 0 }} animate={{ height: "auto", opacity: 1 }} exit={{ height: 0, opacity: 0 }} transition={{ duration: 0.35, ease: EASE }} className="block overflow-hidden">
                            <span className="block pt-1 text-[13px] leading-relaxed text-muted-foreground">{f.body}</span>
                          </motion.span>
                        )}
                      </AnimatePresence>
                    </span>
                  </button>
                  {active && (
                    <span className="absolute inset-x-0 -top-px h-px overflow-hidden">
                      <motion.span key={s.key} className="block h-full bg-foreground/70" initial={{ width: "0%" }} animate={{ width: "100%" }} transition={{ duration: s.paused ? 0 : DURATIONS[i] / 1000, ease: "linear" }} />
                    </span>
                  )}
                </li>
              );
            })}
          </motion.ol>
        </div>

        {/* stage */}
        <motion.div className="relative lg:sticky lg:top-28" initial={{ opacity: 0, y: 30, scale: 0.98 }} animate={{ opacity: 1, y: 0, scale: 1 }} transition={{ duration: 1, delay: 0.2, ease: EASE }}>
          <div aria-hidden className="absolute -inset-10 rounded-[40px] bg-[radial-gradient(60%_60%_at_50%_30%,rgba(76,141,255,0.16),transparent_70%)] blur-2xl" />
          <div className="relative rounded-[20px] border border-border-strong bg-card/60 p-2 shadow-[0_40px_120px_-30px_rgba(0,0,0,0.9)] backdrop-blur">
            <div className="overflow-hidden rounded-[14px] border border-border-strong bg-background">
              <div className="flex h-11 items-center gap-2 border-b bg-sidebar px-3.5 text-[13px]">
                <span className="text-muted-foreground">{BRAND}</span>
                <span className="text-subtle-foreground">/</span>
                <AnimatePresence mode="wait">
                  <motion.span key={s.step} initial={{ opacity: 0, y: 4 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -4 }} transition={{ duration: 0.2 }} className="font-medium text-foreground">
                    {SCENE_CRUMBS[s.step]}
                  </motion.span>
                </AnimatePresence>
                <span className="ml-auto flex items-center gap-2">
                  <button onClick={() => s.setPaused(!s.paused)} aria-label={s.paused ? "Play" : "Pause"} className="flex size-6 items-center justify-center rounded-md text-subtle-foreground hover:bg-accent hover:text-foreground">
                    {s.paused ? <Play className="size-3" /> : <Pause className="size-3" />}
                  </button>
                  <LivePill />
                </span>
              </div>
              <div className="relative h-[480px] p-4 sm:h-[500px] sm:p-5">
                <AnimatePresence mode="wait">
                  <motion.div key={s.key} className="h-full" initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -10, filter: "blur(4px)" }} transition={{ duration: 0.35, ease: EASE }}>
                    <Scene />
                  </motion.div>
                </AnimatePresence>
              </div>
            </div>
          </div>
          <div className="mt-4 flex justify-center gap-1.5">
            {FEATURES.map((f, i) => (
              <button key={f.id} onClick={() => s.go(i)} aria-label={f.title} className={cn("h-1.5 rounded-full transition-all", s.step === i ? "w-6 bg-foreground" : "w-1.5 bg-border-strong hover:bg-muted-foreground")} />
            ))}
          </div>
        </motion.div>
      </div>
    </section>
  );
}
