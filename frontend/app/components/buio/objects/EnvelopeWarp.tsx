"use client";

import { useRef } from "react";
import { useCanvasLoop } from "./canvas";

type Env = { x: number; y: number; z: number; r: number };

const COUNT = 150;

function rng(seed: number) {
  return () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };
}

/**
 * Envelope outlines flying out of a vanishing point toward the viewer, like a slow warp. `p` speeds
 * them up a little. The middle is kept clear for text.
 */
export function EnvelopeWarp({ p, className = "" }: { p: number; className?: string }) {
  const state = useRef<{ envs: Env[]; last: number } | null>(null);
  const ref = useCanvasLoop((ctx, w, t) => {
    const h = ctx.canvas.clientHeight;
    if (!state.current) {
      const rand = rng(11);
      state.current = {
        last: t,
        envs: Array.from({ length: COUNT }, () => ({ x: rand() * 2 - 1, y: rand() * 2 - 1, z: 0.05 + rand() * 0.95, r: (rand() - 0.5) * 0.5 })),
      };
    }
    const s = state.current;
    const dt = Math.min(0.05, Math.max(0, t - s.last));
    s.last = t;
    const speed = 0.06 + 0.08 * p;
    const cx = w / 2, cy = h / 2;
    const rand = rng(Math.floor(t * 1000));

    ctx.lineJoin = "round";
    for (const e of s.envs) {
      e.z -= dt * speed;
      if (e.z < 0.03) {
        e.z = 1;
        e.x = rand() * 2 - 1;
        e.y = rand() * 2 - 1;
      }
      const sx = cx + (e.x / e.z) * w * 0.16;
      const sy = cy + (e.y / e.z) * h * 0.2;
      const size = 9 / e.z;
      if (sx < -size || sx > w + size || sy < -size || sy > h + size) continue;
      // Fade in from far away, and out as they pass the viewer.
      const a = Math.min(1, (1 - e.z) * 1.6) * Math.min(1, (e.z - 0.03) / 0.12) * 0.75;
      if (a <= 0.01) continue;
      const ew = size, eh = size * 0.64;
      ctx.save();
      ctx.translate(sx, sy);
      ctx.rotate(e.r);
      ctx.strokeStyle = `rgba(255,255,255,${a.toFixed(3)})`;
      ctx.lineWidth = Math.min(1.6, 0.5 + size / 60);
      ctx.strokeRect(-ew / 2, -eh / 2, ew, eh);
      ctx.beginPath();
      ctx.moveTo(-ew / 2, -eh / 2);
      ctx.lineTo(0, eh * 0.08);
      ctx.lineTo(ew / 2, -eh / 2);
      ctx.stroke();
      ctx.restore();
    }
  });
  return <canvas ref={ref} className={className} aria-hidden />;
}
