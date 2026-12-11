"use client";

import { useRef } from "react";
import { Wordmark } from "../objects/Wordmark";
import { useScrollProgress } from "../useScroll";
import { CtaCopy, SiteFooter } from "./shared";

/** Option B: the call to action, the footer, and a giant dotted wordmark filling in at the very bottom. */
export function CtaWordmark() {
  const mark = useRef<HTMLDivElement>(null);
  const p = useScrollProgress(mark, { from: 1, to: 0.55 });
  return (
    <div>
      <section className="mx-auto max-w-[1144px] px-6 pb-[140px] lg:px-0">
        <CtaCopy center />
      </section>
      <SiteFooter />
      <div ref={mark} className="mx-auto -mb-[3%] max-w-[1144px] overflow-hidden px-6 lg:px-0">
        <Wordmark word="miso" p={p} className="block w-full translate-y-[9%]" />
      </div>
    </div>
  );
}
