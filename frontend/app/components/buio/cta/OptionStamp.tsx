"use client";

import { useRef } from "react";
import { Postmark, Stamp } from "../objects/Stamp";
import { useScrollProgress } from "../useScroll";
import { CtaCopy, SiteFooter } from "./shared";

/** Option C: the call to action beside a postage stamp; a postmark thumps onto it as you scroll in. */
export function CtaStamp() {
  const area = useRef<HTMLDivElement>(null);
  const p = useScrollProgress(area, { from: 0.9, to: 0.45 });
  const stamped = p > 0.7;
  return (
    <div className="overflow-x-clip">
      <section className="mx-auto grid max-w-[1144px] items-center gap-16 px-6 md:grid-cols-[1.1fr_1fr] lg:px-0">
        <CtaCopy />
        <div ref={area} className="relative mx-auto h-[440px] w-full max-w-[460px]">
          <div
            className="absolute left-[40px] top-[20px] w-[300px] drop-shadow-[0_30px_50px_rgba(0,0,0,0.8)] transition-transform duration-700 ease-out"
            style={{ transform: `translateY(${(1 - p) * 60}px) rotate(${4 + (1 - p) * 10}deg)` }}
          >
            <Stamp className="block w-full" />
          </div>
          <div
            className={`absolute left-[236px] top-[78px] w-[340px] text-white mix-blend-difference transition-[opacity,transform] ease-out ${
              stamped ? "scale-100 opacity-90 duration-150" : "scale-[1.35] opacity-0 duration-300"
            }`}
            style={{ rotate: "-14deg" }}
          >
            <Postmark className="block w-full" />
          </div>
        </div>
      </section>
      <SiteFooter className="mt-[120px]" />
    </div>
  );
}
