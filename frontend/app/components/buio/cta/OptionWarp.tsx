"use client";

import { useRef } from "react";
import { EnvelopeWarp } from "../objects/EnvelopeWarp";
import { useScrollProgress } from "../useScroll";
import { CtaCopy, SiteFooter } from "./shared";

/** Option A: envelopes fly out of the dark toward you, behind the call to action. */
export function CtaWarp() {
  const panel = useRef<HTMLDivElement>(null);
  const p = useScrollProgress(panel, { from: 1, to: 0.3 });
  return (
    <div>
      <section className="mx-auto max-w-[1144px] px-6 lg:px-0">
        <div ref={panel} className="relative overflow-hidden rounded-[16px] border border-[#1c1c1c] bg-[#0c0c0c]">
          <EnvelopeWarp p={p} className="absolute inset-0 block size-full" />
          <div
            aria-hidden
            className="pointer-events-none absolute inset-0 bg-[radial-gradient(38%_42%_at_50%_50%,rgba(12,12,12,0.96),rgba(12,12,12,0.75)_55%,rgba(12,12,12,0)_100%)]"
          />
          <div className="relative flex min-h-[560px] items-center justify-center px-6 py-24">
            <CtaCopy center />
          </div>
        </div>
      </section>
      <SiteFooter className="mt-[120px]" />
    </div>
  );
}
