"use client";

import { useRef } from "react";
import { Contours, PEAK } from "../objects/Contours";
import { useScrollProgress } from "../useScroll";
import { SafeguardGrid, SafetyHeading } from "./shared";

/** Option C: a contour map with your inbox at the peak; the rings draw outward as you scroll. */
export function SafetyContours() {
  const panel = useRef<HTMLDivElement>(null);
  const p = useScrollProgress(panel, { from: 0.95, to: 0.4 });
  return (
    <section className="mx-auto max-w-[1144px] px-6 lg:px-0">
      <SafetyHeading center />
      <div ref={panel} className="relative mt-[80px] overflow-hidden border-x border-t border-[#191919]">
        <Contours p={p} className="block h-[420px] w-full" />
        <div className="pointer-events-none absolute" style={{ left: `${PEAK.x * 100}%`, top: `${PEAK.y * 100}%` }}>
          <div className={`ml-6 -mt-[30px] w-max rounded-[8px] border border-[#2e2e2e] bg-[#141414]/90 px-3 py-2 backdrop-blur transition-opacity duration-700 ${p > 0.6 ? "opacity-100" : "opacity-0"}`}>
            <p className="font-mono text-[11px] text-white">you@gmail.com</p>
            <p className="mt-0.5 text-[11px] text-[#8a8a8a]">Health 96 · warm-up day 9 · 26 a day</p>
          </div>
        </div>
        <div className="pointer-events-none absolute inset-x-0 bottom-0 h-24 bg-gradient-to-t from-[#0f0f0f] to-transparent" />
      </div>
      <SafeguardGrid />
    </section>
  );
}
