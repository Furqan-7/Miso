"use client";

import { useRef } from "react";
import { OrbitRings } from "../objects/OrbitRings";
import { useScrollProgress } from "../useScroll";
import { BEATS, FollowUpHeading, StateTag } from "./shared";

/**
 * Option C: the person at the centre, each follow-up an orbit around them. Orbits light up as the
 * page scrolls; the reply cuts the last one.
 */
export function FollowUpsOrbits() {
  const panel = useRef<HTMLDivElement>(null);
  const p = useScrollProgress(panel, { from: 0.85, to: 0.2 });
  const n = BEATS.length;
  const reached = p === 1 ? n : Math.floor(p * n + 0.0001);
  // orbits: day 3, day 7, day 14. The reply (beat 4) cuts the day 14 orbit.
  const lit = Math.max(0, Math.min(3, reached - 1));
  const cut = reached >= 4 ? 2 : -1;
  return (
    <section className="mx-auto max-w-[1144px] px-6 lg:px-0">
      <FollowUpHeading center />
      <div
        ref={panel}
        className="mt-[80px] grid items-center border border-[#191919] md:grid-cols-[1fr_440px]"
        style={{
          backgroundImage:
            "radial-gradient(50% 60% at 30% 50%, rgba(255,255,255,0.05), rgba(255,255,255,0) 100%), radial-gradient(rgba(255,255,255,0.06) 1px, transparent 1px)",
          backgroundSize: "100% 100%, 8px 8px",
        }}
      >
        <div className="flex justify-center py-6">
          <OrbitRings lit={lit} cut={cut} className="size-[min(520px,80vw)]" />
        </div>
        <ol className="divide-y divide-[#1c1c1c] border-t border-[#191919] md:border-l md:border-t-0">
          {BEATS.map((b, i) => {
            const on = i < reached;
            const cancelled = b.state === "cancelled";
            return (
              <li key={b.key} className={`px-8 py-5 transition-opacity duration-500 ${on ? "opacity-100" : "opacity-30"}`}>
                <p className="flex items-center justify-between">
                  <span className="flex items-center gap-2.5">
                    <span className="font-mono text-[11px] text-[#666]">{b.day}</span>
                    <span className={`text-[14px] font-medium tracking-[-0.02em] ${cancelled ? "text-[#6f6f6f] line-through decoration-[#444]" : "text-white"}`}>{b.title}</span>
                  </span>
                  <StateTag state={b.state} />
                </p>
                <p className="mt-1.5 text-[12.5px] leading-[19px] text-[#8f8f8f]">{b.body}</p>
              </li>
            );
          })}
        </ol>
      </div>
    </section>
  );
}
