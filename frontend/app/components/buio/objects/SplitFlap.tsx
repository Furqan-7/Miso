"use client";

import { useEffect, useRef, useState } from "react";

const CHARS = " ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789$@.-";
const STEP_MS = 34;

/** Centre `text` in `cells` characters, upper case, keeping only characters the board has. */
function fit(text: string, cells: number) {
  const t = [...text.toUpperCase()].filter((c) => CHARS.includes(c)).join("").slice(0, cells);
  const left = Math.floor((cells - t.length) / 2);
  return (" ".repeat(left) + t).padEnd(cells);
}

/**
 * A split-flap board, like an old departures sign. When `text` changes, each cell flips through the
 * alphabet until it reaches its new letter, left to right. It starts blank and runs once on screen.
 */
export function SplitFlap({ text, cells = 11, className = "" }: { text: string; cells?: number; className?: string }) {
  const box = useRef<HTMLDivElement>(null);
  const [onScreen, setOnScreen] = useState(false);
  const [shown, setShown] = useState(() => " ".repeat(cells));
  const target = fit(onScreen ? text : "", cells);

  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const io = new IntersectionObserver(([e]) => e.isIntersecting && setOnScreen(true), { threshold: 0.4 });
    io.observe(el);
    return () => io.disconnect();
  }, []);

  useEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      const id = setTimeout(() => setShown(target), 0);
      return () => clearTimeout(id);
    }
    let tick = 0;
    const id = setInterval(() => {
      tick++;
      setShown((prev) => {
        const next = [...prev]
          .map((c, i) => {
            if (c === target[i] || tick < i * 1.5) return c;
            return CHARS[(CHARS.indexOf(c) + 1) % CHARS.length];
          })
          .join("");
        if (next === target) clearInterval(id);
        return next;
      });
    }, STEP_MS);
    return () => clearInterval(id);
  }, [target]);

  return (
    <div ref={box} className={`flex gap-[4px] ${className}`} aria-label={text} role="img">
      <style>{`@keyframes miso-flap{from{transform:scaleY(1)}to{transform:scaleY(0)}}`}</style>
      {[...shown].map((c, i) => (
        <span
          key={i}
          className="relative flex h-[50px] w-[34px] items-center justify-center overflow-hidden rounded-[5px] bg-[#1b1b1b] font-mono text-[27px] font-semibold leading-none text-[#f2f2f2] shadow-[inset_0_1px_0_rgba(255,255,255,0.07),0_3px_6px_rgba(0,0,0,0.7)]"
        >
          <span className="absolute inset-x-0 top-0 h-1/2 bg-white/[0.035]" />
          <span className="relative">{c === " " ? " " : c}</span>
          <span
            key={c}
            className="absolute inset-x-0 top-0 h-1/2 origin-bottom bg-[#262626]"
            style={{ animation: "miso-flap 90ms ease-in forwards" }}
          />
          <span className="absolute inset-x-0 top-1/2 h-px bg-black" />
        </span>
      ))}
    </div>
  );
}
