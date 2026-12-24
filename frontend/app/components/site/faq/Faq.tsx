"use client";

import { useRef, useState } from "react";
import { useScrollProgress } from "../useScroll";
import { FAQS, FaqHeading } from "./shared";

const pad = (n: number) => String(n).padStart(2, "0");
const N = FAQS.length;

/** Where a card sits in the deck: 0 is on top, N-1 is the one just thrown off the top. */
function place(k: number, fan: number): React.CSSProperties {
  if (k === N - 1) return { transform: "translate(-62%, 30px) rotate(-14deg)", opacity: 0, zIndex: 0 };
  const shown = k < 4;
  const side = k % 2 ? -1 : 1;
  return {
    transform: `translateY(${k * 20 * fan}px) rotate(${k ? side * (1 + k) * 1.4 * fan : 0}deg) scale(${1 - k * 0.04})`,
    opacity: shown ? 1 : 0,
    filter: `brightness(${1 - k * 0.16})`,
    zIndex: N - k,
  };
}

/** FAQ: the questions as a fanned deck of cards. Flip the top card for the answer, then throw it. */
export function Faq() {
  const deck = useRef<HTMLDivElement>(null);
  const fan = useScrollProgress(deck, { from: 0.95, to: 0.5 });
  const [top, setTop] = useState(0);
  const [flipped, setFlipped] = useState(false);
  const go = (to: number) => {
    setTop((to + N) % N);
    setFlipped(false);
  };

  return (
    <section className="mx-auto max-w-[1144px] px-6 lg:px-0">
      <FaqHeading />
      <dl className="sr-only">
        {FAQS.map((f) => (
          <div key={f.q}>
            <dt>{f.q}</dt>
            <dd>{f.a}</dd>
          </div>
        ))}
      </dl>

      <div ref={deck} aria-hidden className="relative mx-auto mt-[72px] h-[372px] max-w-[580px]">
        {FAQS.map((f, i) => {
          const k = (i - top + N) % N;
          const isTop = k === 0;
          return (
            <div
              key={f.q}
              className={`absolute inset-x-0 top-0 h-[300px] transition-[transform,opacity] duration-500 ease-[cubic-bezier(.2,.8,.2,1)] ${isTop ? "" : "pointer-events-none"}`}
              style={place(k, fan)}
            >
              <button
                type="button"
                tabIndex={-1}
                onClick={() => isTop && setFlipped((v) => !v)}
                className={`relative size-full text-left transition-transform duration-[650ms] ease-[cubic-bezier(.2,.8,.2,1)] [transform-style:preserve-3d] ${isTop ? "cursor-pointer" : "pointer-events-none"}`}
                style={{ transform: `perspective(1400px) rotateY(${isTop && flipped ? 180 : 0}deg)` }}
              >
                <div className="absolute inset-0 flex flex-col rounded-[16px] border border-[#303030] bg-[#151515] p-6 sm:p-8 shadow-[0_30px_80px_-30px_rgba(0,0,0,0.95)] [backface-visibility:hidden]">
                  <div className="flex justify-between font-mono text-[11px] text-[#6b6b6b]">
                    <span>Q{pad(i + 1)}</span>
                    <span>
                      {pad(i + 1)} / {pad(N)}
                    </span>
                  </div>
                  <p className="mt-auto text-[23px] font-medium leading-[30px] tracking-[-0.035em] text-white sm:text-[27px] sm:leading-[34px]">{f.q}</p>
                  <p className="mt-auto font-mono text-[11px] text-[#6b6b6b]">Click to flip →</p>
                </div>
                <div className="absolute inset-0 flex flex-col rounded-[16px] border border-[#3a3a3a] bg-[#1a1a1a] p-6 sm:p-8 [backface-visibility:hidden] [transform:rotateY(180deg)]">
                  <div className="flex items-center justify-between">
                    <span className="rounded-full border border-[#444] px-2.5 py-[3px] font-mono text-[10.5px] tracking-[0.1em] text-[#e8e8e8]">{f.short}</span>
                    <span className="font-mono text-[11px] text-[#6b6b6b]">A{pad(i + 1)}</span>
                  </div>
                  <p className="mt-5 text-[15px] leading-[23px] tracking-[-0.01em] text-[#e0e0e0] sm:mt-6 sm:text-[17px] sm:leading-[27px]">{f.a}</p>
                </div>
              </button>
            </div>
          );
        })}
      </div>

      <div className="mx-auto mt-6 flex max-w-[580px] items-center justify-between">
        <button
          type="button"
          onClick={() => go(top - 1)}
          className="flex h-[36px] shrink-0 items-center whitespace-nowrap rounded-[7px] border border-[#2b2b2b] bg-[#1d1d1d] px-[14px] text-[11.5px] font-semibold text-[#ededed] hover:bg-[#252525]"
        >
          ← Back
        </button>
        <div className="hidden gap-1.5 sm:flex">
          {FAQS.map((f, i) => (
            <button
              key={f.q}
              type="button"
              aria-label={`Question ${i + 1}`}
              onClick={() => go(i)}
              className={`h-[3px] rounded-full transition-all ${i === top ? "w-[22px] bg-[#e8e8e8]" : "w-[10px] bg-[#333] hover:bg-[#555]"}`}
            />
          ))}
        </div>
        <div className="flex gap-2">
          <button
            type="button"
            onClick={() => setFlipped((v) => !v)}
            className="flex h-[36px] shrink-0 items-center whitespace-nowrap rounded-[7px] border border-[#2b2b2b] bg-[#1d1d1d] px-[14px] text-[11.5px] font-semibold text-[#ededed] hover:bg-[#252525]"
          >
            {flipped ? "Question" : "Answer"}
          </button>
          <button
            type="button"
            onClick={() => go(top + 1)}
            className="flex h-[36px] shrink-0 items-center whitespace-nowrap rounded-[7px] border border-white/70 bg-[linear-gradient(180deg,#ffffff_0%,#f1f1f1_40%,#d2d2d2_100%)] px-[16px] text-[11.5px] font-semibold text-[#161616] shadow-[0_2px_10px_rgba(0,0,0,0.55)] hover:brightness-105"
          >
            Next →
          </button>
        </div>
      </div>
    </section>
  );
}
