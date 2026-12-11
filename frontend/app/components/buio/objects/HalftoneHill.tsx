"use client";

import { useCanvasLoop } from "./canvas";

const S = 10;

/**
 * A halftone screen: a grid of dots whose size follows a soft hill rising behind the middle, with
 * slow waves moving across it. `p` raises the hill from almost flat to full height.
 */
export function HalftoneHill({ p, className = "" }: { p: number; className?: string }) {
  const ref = useCanvasLoop((ctx, w, t) => {
    const h = ctx.canvas.clientHeight;
    const amp = 0.25 + 0.75 * p;
    const cols = Math.ceil(w / S), rows = Math.ceil(h / S);
    const ox = (w - (cols - 1) * S) / 2;
    const paths = [new Path2D(), new Path2D(), new Path2D(), new Path2D()];
    for (let r = 0; r < rows; r++) {
      const y = 4 + r * S;
      const v = y / h;
      for (let c = 0; c < cols; c++) {
        // Offset every other row, like a printed screen.
        const x = ox + c * S + (r % 2 ? S / 2 : 0);
        const u = x / w;
        const du = (u - 0.5) * (w / h) * 0.55;
        const dv = Math.max(0, 0.66 - v);
        const hill = Math.exp(-(du * du) / 0.14 - (dv * dv) / 0.1);
        const wave = Math.sin(u * 10 - t * 0.7 + v * 3) * Math.sin(v * 7 + t * 0.45 - u * 2);
        const val = Math.min(1, Math.max(0, amp * hill * (1 + 0.35 * wave)));
        const rad = val * S * 0.46;
        if (rad < 0.35) continue;
        const b = Math.min(3, Math.floor(val * 4));
        paths[b].moveTo(x + rad, y);
        paths[b].arc(x, y, rad, 0, Math.PI * 2);
      }
    }
    paths.forEach((path, b) => {
      ctx.fillStyle = `rgba(255,255,255,${(0.2 + b * 0.17).toFixed(2)})`;
      ctx.fill(path);
    });
  });
  return <canvas ref={ref} className={className} aria-hidden />;
}
