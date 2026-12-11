"use client";

import { useCanvasLoop } from "./canvas";

/*
 * A small halftone moon in the same dithered dots as the hero globe. `phase` runs 0 (new) to
 * 1 (full); the craters drift slowly.
 */

const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5].map((v) => (v + 0.5) / 16);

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

export function DitherMoon({ phase, className }: { phase: number; className?: string }) {
  const ref = useCanvasLoop((ctx, size, t) => {
    const pitch = Math.max(3, size / 110);
    const dot = pitch * 0.7;
    const R = size * 0.42, c = size / 2;
    const a = Math.PI * (1 - phase); // light angle: π = behind, 0 = in front
    const L = [Math.sin(a), -0.12, Math.cos(a)];
    const drift = t * 0.04;

    // faint limb so the new moon is still visible
    ctx.strokeStyle = "rgba(255,255,255,0.12)";
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.arc(c, c, R, 0, Math.PI * 2);
    ctx.stroke();

    for (let j = 0, y = pitch / 2; y < size; j++, y += pitch) {
      for (let i = 0, x = pitch / 2; x < size; i++, x += pitch) {
        const nx = (x - c) / R, ny = (y - c) / R;
        const rr = nx * nx + ny * ny;
        if (rr > 1) continue;
        const nz = Math.sqrt(1 - rr);
        const lit = Math.max(0, nx * L[0] + ny * L[1] + nz * L[2]);
        // maria and craters, wrapped onto the sphere by longitude
        const lon = Math.atan2(nx, nz) + drift, lat = ny;
        const n = noise(lon * 2.4 + 5, lat * 2.6 + 3) * 0.65 + noise(lon * 7, lat * 7) * 0.35;
        const sea = Math.min(1, Math.max(0, (n - 0.5) / 0.1)); // dark maria
        const albedo = 1 - 0.55 * sea * sea * (3 - 2 * sea) - 0.18 * noise(lon * 15, lat * 15);
        const limb = Math.pow(1 - nz, 3) * 0.25 * Math.min(1, lit * 4);
        const b = Math.pow(lit, 0.8) * albedo * 0.95 + limb + 0.02;
        if (b <= BAYER[(j % 4) * 4 + (i % 4)]) continue;
        ctx.fillStyle = `rgba(255,255,255,${0.35 + 0.6 * Math.min(1, b)})`;
        ctx.fillRect(x - dot / 2, y - dot / 2, dot, dot);
      }
    }
  });
  return <canvas ref={ref} aria-hidden className={className} />;
}
