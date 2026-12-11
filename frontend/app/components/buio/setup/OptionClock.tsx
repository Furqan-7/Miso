"use client";

import { useEffect, useState } from "react";
import { STAGE_BG, STARTS, STEPS, SetupHeading, fmt, useInView } from "./shared";

const TOTAL = STEPS.reduce((n, s) => n + s.seconds, 0);
const RUN_MS = 3600;

/** Option B: the three minutes as a time budget. A clock counts up while a segmented bar fills. */
export function SetupClock() {
  const [ref, seen] = useInView<HTMLDivElement>();
  const [t, setT] = useState(0); // 0..1 through the run

  useEffect(() => {
    if (!seen) return;
    const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    let raf = 0;
    const start = performance.now();
    const tick = (now: number) => {
      const k = still ? 1 : Math.min(1, (now - start) / RUN_MS);
      setT(1 - (1 - k) ** 2.2);
      if (k < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [seen]);

  const elapsed = t * TOTAL;

  return (
    <section className="mx-auto max-w-[1144px] px-6 lg:px-0">
      <SetupHeading />
      <div ref={ref} className="mt-[88px] border border-[#191919]" style={{ backgroundImage: STAGE_BG, backgroundSize: "100% 100%, 8px 8px" }}>
        <div className="flex items-end justify-between px-10 pt-10">
          <p className="text-[12px] font-medium text-[#7a7a7a]">Time to your first send</p>
          <p className="font-mono text-[44px] leading-none tracking-[-0.04em] text-white tabular-nums">{fmt(elapsed)}</p>
        </div>
        <div className="mx-10 mt-6 flex gap-[3px]">
          {STEPS.map((s, i) => {
            const fill = Math.max(0, Math.min(1, (elapsed - STARTS[i]) / s.seconds));
            return (
              <div key={s.key} className="relative h-[6px] overflow-hidden rounded-full bg-[#222]" style={{ flex: s.seconds }}>
                <div className="absolute inset-y-0 left-0 rounded-full bg-[#e8e8e8] shadow-[0_0_10px_rgba(255,255,255,0.4)]" style={{ width: `${fill * 100}%` }} />
              </div>
            );
          })}
        </div>
        <div className="mt-2 flex gap-[3px] px-10 pb-10">
          {STEPS.map((s, i) => {
              const active = elapsed > STARTS[i];
              return (
                <div key={s.key} className="min-w-0 pr-6 pt-6" style={{ flex: s.seconds }}>
                  <p className="flex items-center gap-2 font-mono text-[11px] text-[#666]">
                    <span>0{i + 1}</span>
                    <span>·</span>
                    <span>{fmt(s.seconds)}</span>
                  </p>
                  <h3 className={`mt-3 text-[18px] font-medium tracking-[-0.035em] transition-colors duration-500 ${active ? "text-white" : "text-[#555]"}`}>{s.title}</h3>
                  <p className={`mt-2 max-w-[340px] text-[13.5px] leading-[21px] transition-colors duration-500 ${active ? "text-[#a8a8a8]" : "text-[#4a4a4a]"}`}>{s.body}</p>
                </div>
              );
            })}
        </div>
      </div>
    </section>
  );
}
