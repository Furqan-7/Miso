"use client";

import { useRef } from "react";
import { DitherMoon } from "../objects/DitherMoon";
import { useScrollProgress } from "../useScroll";
import { BEATS, FollowUpHeading, StateTag } from "./shared";

/**
 * Option B: the thread on the left, written out as it happens; on the right a halftone moon that
 * waxes from new to full as the thread scrolls by, standing in for the two weeks.
 */
export function FollowUpsMoon() {
  const list = useRef<HTMLDivElement>(null);
  const p = useScrollProgress(list, { from: 0.7, through: true });
  const n = BEATS.length;
  const current = Math.min(n - 1, Math.floor(p * n));
  return (
    <section className="mx-auto max-w-[1144px] px-6 lg:px-0">
      <FollowUpHeading />
      <div className="mt-[80px] grid gap-16 md:grid-cols-[1fr_440px]">
        <div ref={list} className="space-y-4">
          {BEATS.map((b, i) => {
            const on = p >= i / n || p === 1;
            const cancelled = b.state === "cancelled";
            const reply = b.state === "reply";
            return (
              <div
                key={b.key}
                className={`rounded-[10px] border p-5 transition-[opacity,transform,filter,border-color] duration-700 ease-[cubic-bezier(0.22,1,0.36,1)] ${
                  on ? "translate-y-0 opacity-100 blur-0" : "translate-y-6 opacity-0 blur-[3px]"
                } ${cancelled ? "border-dashed border-[#2a2a2a]" : reply ? "ml-12 border-[#3a3a3a] bg-[#1a1a1a]" : "border-[#222] bg-[#141414]"}`}
              >
                <div className="flex items-center justify-between">
                  <p className="flex items-center gap-2.5">
                    <span className="font-mono text-[11px] text-[#666]">{b.day}</span>
                    <span className={`text-[13.5px] font-medium ${cancelled ? "text-[#6f6f6f] line-through decoration-[#444]" : "text-white"}`}>{b.title}</span>
                  </p>
                  <StateTag state={b.state} />
                </div>
                <p className="mt-2 text-[13px] leading-[20px] text-[#a8a8a8]">{b.body}</p>
              </div>
            );
          })}
        </div>
        <div className="hidden md:block">
          <div className="sticky top-[18vh] flex flex-col items-center">
            <DitherMoon phase={Math.min(1, 0.04 + p * 0.96)} className="size-[400px]" />
            <p className="mt-4 font-mono text-[11px] text-[#777]">
              {BEATS[current].day} · <span className="text-[#bdbdbd]">{BEATS[current].title}</span>
            </p>
          </div>
        </div>
      </div>
    </section>
  );
}
