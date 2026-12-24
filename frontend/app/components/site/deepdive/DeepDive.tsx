"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { DEEP_DIVE, DeepDiveHeading, STAGE_BG } from "./Mockups";

/*
 * Product deep-dive: one row per feature, text and visual swapping sides. A line snakes from one visual to
 * the next and draws itself as the page scrolls; each feature's text appears when the line reaches it.
 */

type Layout = { d: string; samples: { len: number; y: number }[]; tops: number[]; length: number };

const READ_LINE = 0.62; // the line's tip follows this point of the viewport

export function DeepDive() {
  const wrap = useRef<HTMLDivElement>(null);
  const panels = useRef<(HTMLDivElement | null)[]>([]);
  const measure = useRef<SVGPathElement>(null);
  const [layout, setLayout] = useState<Layout | null>(null);
  const [tip, setTip] = useState({ len: 0, x: 0, y: 0 });
  const [shown, setShown] = useState(0);

  // Build the snake through the panels: down the middle of each, then an S-curve to the next.
  const build = useCallback(() => {
    const box = wrap.current?.getBoundingClientRect();
    if (!box || !measure.current) return;
    const r = panels.current.map((p) => p!.getBoundingClientRect());
    const pts = r.map((p) => ({ x: p.left - box.left + p.width / 2, top: p.top - box.top, bottom: p.bottom - box.top }));
    let d = `M ${pts[0].x} ${pts[0].top - 90} L ${pts[0].x} ${pts[0].bottom}`;
    for (let i = 1; i < pts.length; i++) {
      const a = pts[i - 1], b = pts[i];
      const bend = (b.top - a.bottom) * 0.62;
      d += ` C ${a.x} ${a.bottom + bend} ${b.x} ${b.top - bend} ${b.x} ${b.top} L ${b.x} ${b.bottom}`;
    }
    d += ` L ${pts.at(-1)!.x} ${pts.at(-1)!.bottom + 70}`;
    measure.current.setAttribute("d", d);
    const length = measure.current.getTotalLength();
    const samples = Array.from({ length: 401 }, (_, i) => {
      const len = (length * i) / 400;
      return { len, y: measure.current!.getPointAtLength(len).y };
    });
    setLayout({ d, samples, tops: pts.map((p) => p.top), length });
  }, []);

  useEffect(() => {
    build();
    const ro = new ResizeObserver(build);
    if (wrap.current) ro.observe(wrap.current);
    return () => ro.disconnect();
  }, [build]);

  // Move the tip to where the reader is.
  useEffect(() => {
    if (!layout) return;
    const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    let raf = 0;
    const update = () => {
      raf = 0;
      const box = wrap.current!.getBoundingClientRect();
      const target = still ? Infinity : window.innerHeight * READ_LINE - box.top;
      const s = layout.samples;
      let len = layout.length;
      if (target <= s[0].y) len = 0;
      else {
        const k = s.findIndex((p) => p.y >= target);
        if (k > 0) {
          const a = s[k - 1], b = s[k];
          len = a.len + ((target - a.y) / Math.max(1e-6, b.y - a.y)) * (b.len - a.len);
        }
      }
      const pt = measure.current!.getPointAtLength(len);
      setTip({ len, x: pt.x, y: pt.y });
      const reached = layout.tops.filter((t) => pt.y >= t - 40).length;
      setShown((n) => Math.max(n, reached));
    };
    const onScroll = () => {
      if (!raf) raf = requestAnimationFrame(update);
    };
    update();
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", onScroll);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("resize", onScroll);
    };
  }, [layout]);

  const drawn = layout ? Math.min(tip.len, layout.length) : 0;
  const live = layout && drawn > 1 && drawn < layout.length - 1;

  return (
    <section className="mx-auto max-w-[1144px] px-6 lg:px-0">
      <DeepDiveHeading />
      <div ref={wrap} className="relative mt-[150px] space-y-[150px]">
        <svg className="pointer-events-none absolute inset-0 hidden size-full overflow-visible md:block" aria-hidden>
          <defs>
            <linearGradient id="snake-fade" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0" stopColor="#d9d9d9" stopOpacity="0" />
              <stop offset="0.04" stopColor="#d9d9d9" />
              <stop offset="0.96" stopColor="#d9d9d9" />
              <stop offset="1" stopColor="#d9d9d9" stopOpacity="0" />
            </linearGradient>
            <filter id="snake-glow" x="-50%" y="-50%" width="200%" height="200%">
              <feGaussianBlur stdDeviation="3" />
            </filter>
          </defs>
          <path ref={measure} d={layout?.d} fill="none" stroke="none" />
          {layout && (
            <>
              {/* the full route, faint and dashed */}
              <path d={layout.d} fill="none" stroke="#2a2a2a" strokeWidth="1" strokeDasharray="3 5" />
              {/* the part already travelled */}
              <path
                d={layout.d}
                fill="none"
                stroke="url(#snake-fade)"
                strokeWidth="1.25"
                strokeLinecap="round"
                strokeDasharray={`${drawn} ${layout.length}`}
              />
              <path
                d={layout.d}
                fill="none"
                stroke="#ffffff"
                strokeOpacity="0.35"
                strokeWidth="4"
                filter="url(#snake-glow)"
                strokeDasharray={`${drawn} ${layout.length}`}
              />
              {live && (
                <g transform={`translate(${tip.x} ${tip.y})`}>
                  <circle r="10" fill="#ffffff" opacity="0.12" filter="url(#snake-glow)" />
                  <circle r="3.5" fill="#ffffff" />
                </g>
              )}
            </>
          )}
        </svg>

        {DEEP_DIVE.map(({ key, eyebrow, title, body, Mock }, i) => {
          const on = shown > i;
          const step = `transition-[opacity,translate,filter] duration-700 ease-[cubic-bezier(0.22,1,0.36,1)] ${
            on ? "translate-y-0 opacity-100 blur-0" : "translate-y-4 opacity-0 blur-[3px]"
          }`;
          const delay = (n: number) => ({ transitionDelay: on ? `${n * 110}ms` : "0ms" });
          return (
            <div key={key} className="relative z-10 grid items-center gap-10 md:grid-cols-2 md:gap-[72px]">
              <div className={i % 2 ? "md:order-2" : ""}>
                <p className={`flex items-center gap-3 text-[12px] font-medium tracking-[-0.01em] text-[#7a7a7a] ${step}`} style={delay(0)}>
                  <span className="font-mono text-[11px] text-[#555]">0{i + 1}</span>
                  {eyebrow}
                </p>
                <h3 className={`mt-4 text-[26px] font-medium leading-[32px] tracking-[-0.04em] text-white ${step}`} style={delay(1)}>{title}</h3>
                <p className={`mt-3 max-w-[430px] text-[14.5px] leading-[22px] tracking-[-0.01em] text-[#a8a8a8] ${step}`} style={delay(2)}>{body}</p>
              </div>
              <div
                ref={(el) => {
                  panels.current[i] = el;
                }}
                className="h-[380px] min-w-0 border border-[#191919] bg-[#0f0f0f]"
              >
                <div className="flex size-full items-center justify-center px-5 sm:px-8" style={{ backgroundImage: STAGE_BG, backgroundSize: "100% 100%, 8px 8px" }}>
                  <div
                    className={`flex w-full justify-center transition-[opacity,scale] duration-700 ease-[cubic-bezier(0.22,1,0.36,1)] ${on ? "scale-100 opacity-100" : "scale-[0.97] opacity-40"}`}
                  >
                    <Mock />
                  </div>
                </div>
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
}
