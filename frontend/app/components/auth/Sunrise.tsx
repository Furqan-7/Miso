"use client";

import { useReducedMotion } from "motion/react";
import { useCanvasLoop } from "../site/objects/canvas";

/*
 * A sunrise in the landing's dithered dots: a sun coming up over a horizon, its light broken up by an
 * ordered (Bayer) threshold, with a column of glints on the water below. It rises once when the page
 * opens, then only the water moves. With reduced motion it is drawn already risen, and still.
 */

const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5].map((v) => (v + 0.5) / 16);
const LEVELS = 8;
const STYLES = Array.from({ length: LEVELS }, (_, k) => `rgba(255,255,255,${(0.22 + (0.7 * k) / (LEVELS - 1)).toFixed(3)})`);

const clamp = (x: number) => Math.min(1, Math.max(0, x));
const easeOut = (x: number) => 1 - Math.pow(1 - clamp(x), 3);

export function Sunrise({ className = "" }: { className?: string }) {
  const reduce = useReducedMotion();
  const ref = useCanvasLoop((ctx, w, t) => {
    const h = ctx.canvas.clientHeight;
    if (!w || !h) return;
    const pitch = Math.max(5, Math.round(w / 110));
    const dot = pitch * 0.6;
    const horizon = Math.round(h * 0.58);
    const R = Math.min(w * 0.21, h * 0.44);
    const rise = reduce ? 1 : easeOut((t - 0.15) / 2.8);
    const time = reduce ? 0 : t;
    const cx = w / 2;
    const cy = horizon + R * (1.02 - 0.78 * rise);

    // Bucket dots by brightness so the fill colour changes only a few times a frame.
    const buckets: number[][] = Array.from({ length: LEVELS }, () => []);
    for (let j = 0, y = pitch / 2; y < h; j++, y += pitch) {
      for (let i = 0, x = pitch / 2; x < w; i++, x += pitch) {
        let v: number;
        if (y < horizon) {
          const d = Math.hypot(x - cx, y - cy) / R;
          const up = (horizon - y) / R; // height above the horizon, in sun radii
          if (d <= 1) {
            // brighter towards the top of the disc, thinner where it meets the haze at the horizon
            v = 0.42 + 0.5 * clamp(up * 1.6) + 0.08 * (1 - d);
          } else {
            // halo around the disc, and a low glow along the horizon
            const halo = 0.34 * Math.exp(-(d - 1) * 4.2);
            const glow = 0.2 * Math.exp(-up * 3.2) * Math.exp(-Math.pow((x - cx) / (w * 0.42), 2));
            v = (halo + glow) * (0.35 + 0.65 * rise);
          }
        } else {
          // the water: a column of glints under the sun that narrows towards the horizon
          const below = (y - horizon) / (h - horizon);
          const spread = R * (0.55 + below * 0.9);
          const dx = (x - cx) / spread;
          const column = Math.max(0, 1 - dx * dx);
          const ripple = 0.5 + 0.5 * Math.sin(j * 1.9 + time * 1.4 + Math.sin(i * 0.23 + j * 0.7 + time * 0.6) * 2.2);
          v = rise * column * (0.78 - 0.5 * below) * ripple;
        }
        if (v > BAYER[(j & 3) * 4 + (i & 3)]) {
          const k = Math.min(LEVELS - 1, Math.floor(clamp(v) * LEVELS));
          buckets[k].push(x - dot / 2, y - dot / 2);
        }
      }
    }
    for (let k = 0; k < LEVELS; k++) {
      const b = buckets[k];
      if (!b.length) continue;
      ctx.fillStyle = STYLES[k];
      for (let n = 0; n < b.length; n += 2) ctx.fillRect(b[n], b[n + 1], dot, dot);
    }
    ctx.fillStyle = "rgba(255,255,255,0.16)";
    ctx.fillRect(0, horizon, w, 1);
  });
  return <canvas ref={ref} className={className} aria-hidden />;
}
