"use client";

import { useRef } from "react";
import { WireSolid } from "../objects/WireSolid";
import { useScrollProgress } from "../useScroll";
import { BEATS, FollowUpHeading, StateTag } from "./shared";

/** Option A: the sequence as a timeline, each beat marked by a turning wireframe solid. */
export function FollowUpsSolids() {
  const track = useRef<HTMLDivElement>(null);
  const p = useScrollProgress(track, { from: 0.8, to: 0.25 });
  const n = BEATS.length;
  return (
    <section className="mx-auto max-w-[1144px] px-6 lg:px-0">
      <FollowUpHeading />
      <div ref={track} className="mt-[80px] grid grid-cols-2 gap-y-12 md:grid-cols-5">
        {BEATS.map((b, i) => {
          const on = p >= i / n + 0.02 || p === 1;
          const cancelled = b.state === "cancelled";
          return (
            <div key={b.key} className="relative">
              <div className={`flex h-[170px] items-center justify-center transition-opacity duration-700 ${on ? "opacity-100" : "opacity-25"}`}>
                <WireSolid shape={b.solid} dim={cancelled} className="size-[150px]" speed={b.state === "reply" ? 0.45 : 0.25} />
              </div>
              {/* track segment for this beat */}
              <div className="relative mt-6 hidden h-[13px] md:block">
                <div className="absolute left-0 right-0 top-[6px] h-px bg-[repeating-linear-gradient(90deg,#2a2a2a_0_3px,transparent_3px_8px)]" />
                <div
                  className={`absolute left-0 top-[6px] h-px ${cancelled ? "bg-[repeating-linear-gradient(90deg,#555_0_3px,transparent_3px_8px)]" : "bg-[#d9d9d9] shadow-[0_0_8px_rgba(255,255,255,0.35)]"}`}
                  style={{ width: `${Math.min(1, Math.max(0, p * n - i)) * 100}%` }}
                />
                <span
                  className={`absolute left-0 top-0 size-[13px] rounded-full border bg-[#0f0f0f] ${cancelled ? "border-dashed border-[#444]" : "border-[#555]"}`}
                >
                  <span
                    className={`absolute inset-[3px] rounded-full transition-opacity duration-300 ${cancelled ? "bg-transparent" : "bg-white"} ${on ? "opacity-100" : "opacity-0"}`}
                  />
                </span>
              </div>
              <div
                className={`mt-6 pr-6 transition-[opacity,transform,filter] duration-700 ease-[cubic-bezier(0.22,1,0.36,1)] ${on ? "translate-y-0 opacity-100 blur-0" : "translate-y-4 opacity-0 blur-[3px]"}`}
              >
                <p className="flex items-center gap-2">
                  <span className="font-mono text-[11px] text-[#666]">{b.day}</span>
                  <StateTag state={b.state} />
                </p>
                <h3 className={`mt-3 text-[17px] font-medium tracking-[-0.03em] ${cancelled ? "text-[#6f6f6f] line-through decoration-[#444]" : "text-white"}`}>{b.title}</h3>
                <p className="mt-2 text-[13px] leading-[20px] text-[#a8a8a8]">{b.body}</p>
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
}
