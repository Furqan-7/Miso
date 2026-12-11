"use client";

import { useCanvasLoop } from "./canvas";

/*
 * A topographic map: contour lines around one peak (your inbox), slowly shifting. `p` (0→1)
 * draws the rings outward from the peak as the page scrolls.
 */

function hash(x: number, y: number) {
  let h = (x * 374761393 + y * 668265263) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
}
function noise(x: number, y: number) {
  const xi = Math.floor(x), yi = Math.floor(y), xf = x - xi, yf = y - yi;
  const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf);
  const a = hash(xi, yi), b = hash(xi + 1, yi), c = hash(xi, yi + 1), d = hash(xi + 1, yi + 1);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}

export const PEAK = { x: 0.62, y: 0.48 };

export function Contours({ p, className }: { p: number; className?: string }) {
  const ref = useCanvasLoop((ctx, w, t) => {
    const h = ctx.canvas.clientHeight;
    const cell = 7;
    const nx = Math.ceil(w / cell) + 1, ny = Math.ceil(h / cell) + 1;
    const f = new Float32Array(nx * ny);
    const drift = t * 0.05;
    for (let j = 0; j < ny; j++)
      for (let i = 0; i < nx; i++) {
        const x = (i * cell) / w, y = (j * cell) / h;
        const dx = (x - PEAK.x) * (w / h), dy = y - PEAK.y;
        const peak = Math.exp(-(dx * dx + dy * dy) / 0.09);
        const n = noise(x * 4 + drift, y * 3 - drift * 0.6) * 0.5 + noise(x * 9 - drift, y * 7) * 0.25;
        f[j * nx + i] = peak * 0.85 + n * 0.45;
      }
    const levels = 14;
    const shown = Math.max(1, Math.round(p * levels));
    ctx.lineWidth = 1;
    for (let L = 0; L < levels; L++) {
      // count from the top: the highest rings appear first
      const fromTop = levels - 1 - L;
      if (fromTop >= shown) continue;
      const lv = 0.12 + (L / levels) * 0.95;
      const top = fromTop === 0;
      ctx.strokeStyle = top ? "rgba(255,255,255,0.85)" : `rgba(235,235,235,${0.1 + 0.32 * (L / levels)})`;
      ctx.beginPath();
      for (let j = 0; j < ny - 1; j++)
        for (let i = 0; i < nx - 1; i++) {
          const a = f[j * nx + i], b = f[j * nx + i + 1], c = f[(j + 1) * nx + i + 1], d = f[(j + 1) * nx + i];
          const idx = (a > lv ? 8 : 0) | (b > lv ? 4 : 0) | (c > lv ? 2 : 0) | (d > lv ? 1 : 0);
          if (idx === 0 || idx === 15) continue;
          const x0 = i * cell, y0 = j * cell;
          const lerp = (p1: number, p2: number) => (lv - p1) / (p2 - p1);
          const T: [number, number] = [x0 + cell * lerp(a, b), y0];
          const R: [number, number] = [x0 + cell, y0 + cell * lerp(b, c)];
          const B: [number, number] = [x0 + cell * lerp(d, c), y0 + cell];
          const Lf: [number, number] = [x0, y0 + cell * lerp(a, d)];
          const seg = (p1: [number, number], p2: [number, number]) => {
            ctx.moveTo(p1[0], p1[1]);
            ctx.lineTo(p2[0], p2[1]);
          };
          switch (idx) {
            case 1: case 14: seg(Lf, B); break;
            case 2: case 13: seg(B, R); break;
            case 3: case 12: seg(Lf, R); break;
            case 4: case 11: seg(T, R); break;
            case 5: seg(Lf, T); seg(B, R); break;
            case 6: case 9: seg(T, B); break;
            case 7: case 8: seg(Lf, T); break;
            case 10: seg(T, R); seg(Lf, B); break;
          }
        }
      ctx.stroke();
    }
    // the peak marker
    const px = PEAK.x * w, py = PEAK.y * h;
    ctx.fillStyle = "rgba(255,255,255,0.12)";
    ctx.beginPath();
    ctx.arc(px, py, 14, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "#fff";
    ctx.fillRect(px - 3, py - 3, 6, 6);
  });
  return <canvas ref={ref} aria-hidden className={className} />;
}
