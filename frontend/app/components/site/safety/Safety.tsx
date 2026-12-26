"use client";

import { useRef } from "react";
import { HealthDial, PulseLine, RampBars } from "../objects/Instruments";
import { useScrollProgress } from "../useScroll";
import { SAFEGUARDS, SafetyHeading } from "./shared";

/** Inbox safety: three live instruments, one for each safeguard. */
export function Safety() {
  const panel = useRef<HTMLDivElement>(null);
  const p = useScrollProgress(panel, { from: 0.9, to: 0.35 });
  const cells = [
    { ...SAFEGUARDS.start, caption: "5 → 40 a day over 12 days", node: <RampBars p={p} className="h-[170px] w-full max-w-[300px]" /> },
    { ...SAFEGUARDS.spacing, caption: "90 s to 7 min between emails", node: <PulseLine className="h-[150px] w-full" /> },
    { ...SAFEGUARDS.health, caption: "Health score, checked daily", node: <HealthDial p={p} className="h-[170px] w-[180px]" /> },
  ];
  return (
    <section className="mx-auto max-w-[1144px] px-6 lg:px-0">
      <SafetyHeading />
      <div ref={panel} className="mt-[80px] grid border-y border-[#191919] md:grid-cols-3">
        {cells.map((c, i) => (
          <div key={c.title} className={`border-[#191919] ${i ? "border-t md:border-l md:border-t-0" : ""}`}>
            <div className="flex h-[260px] items-center justify-center px-8">{c.node}</div>
            <div className="px-8 pb-9">
              <p className="font-mono text-[11px] text-[#666]">{c.caption}</p>
              <h3 className="mt-3 text-[17px] font-medium tracking-[-0.03em] text-white">{c.title}</h3>
              <p className="mt-2 text-[13px] leading-[20px] text-[#a8a8a8]">{c.body}</p>
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}
