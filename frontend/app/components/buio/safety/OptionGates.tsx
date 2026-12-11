"use client";

import { GATES, GateFlow } from "../objects/GateFlow";
import { PANEL_BG, SafeguardGrid, SafetyHeading } from "./shared";

/** Option B: drafts flow through checkpoints; bad ones drop out, good ones leave evenly spaced. */
export function SafetyGates() {
  return (
    <section className="mx-auto max-w-[1144px] px-6 lg:px-0">
      <SafetyHeading />
      <div className="relative mt-[80px] border border-[#191919]" style={PANEL_BG}>
        <GateFlow className="block h-[340px] w-full" />
        {GATES.map((g) => (
          <p
            key={g.label}
            className="absolute top-5 -translate-x-1/2 whitespace-nowrap font-mono text-[11px] text-[#8a8a8a]"
            style={{ left: `${g.x * 100}%` }}
          >
            {g.label}
          </p>
        ))}
        <p className="absolute left-6 top-5 font-mono text-[11px] text-[#555]">Drafts</p>
        <p className="absolute top-5 -translate-x-1/2 font-mono text-[11px] text-[#bdbdbd]" style={{ left: "90%" }}>
          Their inbox
        </p>
      </div>
      <div className="mt-px">
        <SafeguardGrid />
      </div>
    </section>
  );
}
