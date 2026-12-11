"use client";

import { useRef } from "react";
import { HealthDial, PulseLine, RampBars } from "../objects/Instruments";
import { useScrollProgress } from "../useScroll";
import { SAFEGUARDS, SafetyHeading } from "./shared";

/** Option A: three live instruments (warm-up, spacing, health) over the full list of safeguards. */
export function SafetyInstruments() {
  const panel = useRef<HTMLDivElement>(null);
  const p = useScrollProgress(panel, { from: 0.9, to: 0.35 });
  const cells = [
    { key: "warmup", caption: "5 → 40 a day over 12 days", node: <RampBars p={p} className="h-[170px] w-full max-w-[300px]" /> },
    { key: "spacing", caption: "90 s to 7 min between sends", node: <PulseLine className="h-[150px] w-full" /> },
    { key: "health", caption: "Inbox health, checked daily", node: <HealthDial p={p} className="h-[170px] w-[180px]" /> },
  ];
  return (
    <section className="mx-auto max-w-[1144px] px-6 lg:px-0">
      <SafetyHeading />
      <div ref={panel} className="mt-[80px] grid border-y border-[#191919] md:grid-cols-3">
        {cells.map((c, i) => {
          const s = SAFEGUARDS.find((g) => g.key === c.key)!;
          return (
            <div key={c.key} className={`border-[#191919] ${i ? "border-t md:border-l md:border-t-0" : ""}`}>
              <div className="flex h-[260px] items-center justify-center px-8">{c.node}</div>
              <div className="px-8 pb-9">
                <p className="font-mono text-[11px] text-[#666]">{c.caption}</p>
                <h3 className="mt-3 text-[17px] font-medium tracking-[-0.03em] text-white">{s.title}</h3>
                <p className="mt-2 text-[13px] leading-[20px] text-[#a8a8a8]">{s.body}</p>
              </div>
            </div>
          );
        })}
      </div>
      <div className="grid border-b border-[#191919] md:grid-cols-3">
        {SAFEGUARDS.filter((s) => !["warmup", "spacing", "health"].includes(s.key)).map((s, i) => (
          <div key={s.key} className={`flex items-start gap-4 border-[#191919] px-8 py-7 ${i ? "border-t md:border-l md:border-t-0" : ""}`}>
            <span className="mt-[3px] flex size-[18px] shrink-0 items-center justify-center rounded-full border border-[#3a3a3a] text-[#e8e8e8]">
              <svg width="10" height="10" viewBox="0 0 12 12" fill="none" aria-hidden>
                <path d="M2.5 6.2 5 8.5l4.5-5" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
            </span>
            <div>
              <h3 className="text-[15px] font-medium tracking-[-0.02em] text-white">{s.title}</h3>
              <p className="mt-1.5 text-[13px] leading-[20px] text-[#a8a8a8]">{s.body}</p>
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}
