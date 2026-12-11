"use client";

import { type RefObject, useEffect, useState } from "react";

/**
 * 0→1 as an element moves up the viewport: 0 while its top is below `from` (a fraction of the
 * viewport height), 1 once its top passes `to`. With `through`, it instead runs from the element's
 * top reaching `from` to its bottom reaching `from`, for tall elements. Reduced motion gives 1.
 */
export function useScrollProgress(ref: RefObject<Element | null>, { from = 0.85, to = 0.4, through = false } = {}) {
  const [p, setP] = useState(0);
  useEffect(() => {
    const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    let raf = 0;
    const update = () => {
      raf = 0;
      const el = ref.current;
      if (!el) return;
      if (still) return setP(1);
      const r = el.getBoundingClientRect();
      const vh = window.innerHeight;
      const raw = through ? (vh * from - r.top) / Math.max(1, r.height) : (vh * from - r.top) / (vh * (from - to));
      setP(Math.min(1, Math.max(0, raw)));
    };
    const onScroll = () => {
      if (!raf) raf = requestAnimationFrame(update);
    };
    raf = requestAnimationFrame(update);
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", onScroll);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("resize", onScroll);
    };
  }, [ref, from, to, through]);
  return p;
}
