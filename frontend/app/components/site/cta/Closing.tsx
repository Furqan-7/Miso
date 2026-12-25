"use client";

import { useRef } from "react";
import { Postmark, Stamp } from "../objects/Stamp";
import { Wordmark } from "../objects/Wordmark";
import { useScrollProgress } from "../useScroll";
import { CtaCopy, SiteFooter } from "./shared";

/**
 * The end of the page: the call to action beside a postage stamp that a postmark thumps onto as you
 * scroll in, the footer, and a giant dotted wordmark filling in at the very bottom.
 */
export function Closing({ open }: { open: boolean }) {
  const area = useRef<HTMLDivElement>(null);
  const mark = useRef<HTMLDivElement>(null);
  const p = useScrollProgress(area, { from: 0.9, to: 0.45 });
  const fill = useScrollProgress(mark, { from: 1, to: 0.55 });
  const stamped = p > 0.7;
  return (
    <div className="overflow-x-clip">
      <section className="mx-auto grid max-w-[1144px] items-center gap-16 px-6 md:grid-cols-[1.1fr_1fr] lg:px-0">
        <CtaCopy open={open} />
        <div ref={area} className="relative mx-auto aspect-[460/440] w-full max-w-[460px]">
          <div
            className="absolute left-[8.7%] top-[4.5%] w-[65.2%] drop-shadow-[0_30px_50px_rgba(0,0,0,0.8)] transition-transform duration-700 ease-out"
            style={{ transform: `translateY(${(1 - p) * 60}px) rotate(${4 + (1 - p) * 10}deg)` }}
          >
            <Stamp className="block w-full" />
          </div>
          <div
            className={`absolute left-[51.3%] top-[17.7%] w-[73.9%] text-white mix-blend-difference transition-[opacity,scale] ease-out ${
              stamped ? "scale-100 opacity-90 duration-150" : "scale-[1.35] opacity-0 duration-300"
            }`}
            style={{ rotate: "-14deg" }}
          >
            <Postmark className="block w-full" />
          </div>
        </div>
      </section>
      <SiteFooter open={open} className="mt-[120px]" />
      <div ref={mark} className="mx-auto -mb-[3%] max-w-[1144px] overflow-hidden px-6 lg:px-0">
        <Wordmark word="miso" p={fill} className="block w-full translate-y-[9%]" />
      </div>
    </div>
  );
}
