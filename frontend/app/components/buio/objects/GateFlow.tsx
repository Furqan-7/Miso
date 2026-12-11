"use client";

import { useCanvasLoop } from "./canvas";

/*
 * Drafts flow left to right through checkpoints. Some are stopped at the address and spam gates and
 * drop away; the rest queue at the spacing gate and leave one at a time, evenly apart, into the inbox.
 */

export const GATES = [
  { x: 0.24, label: "Address verified" },
  { x: 0.44, label: "Spam check" },
  { x: 0.64, label: "Daily limit and spacing" },
] as const;

const BURST = 4; // drafts come in small bursts…
const BURST_EVERY = 2.6; // …every few seconds
const SPEED = 0.11; // fraction of width per second
const RELEASE = 0.72; // seconds between releases at the spacing gate

const bornAt = (i: number) => Math.floor(i / BURST) * BURST_EVERY + (i % BURST) * 0.16;

function rand(n: number) {
  const x = Math.sin(n * 127.1) * 43758.5453;
  return x - Math.floor(x);
}

export function GateFlow({ className }: { className?: string }) {
  const ref = useCanvasLoop((ctx, w, t) => {
    const h = ctx.canvas.clientHeight;
    const mid = h * 0.5;
    const lane = h * 0.22;

    // gates
    for (const g of GATES) {
      const x = g.x * w;
      ctx.strokeStyle = "rgba(255,255,255,0.14)";
      ctx.setLineDash([2, 4]);
      ctx.beginPath();
      ctx.moveTo(x, mid - lane - 26);
      ctx.lineTo(x, mid + lane + 26);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.strokeStyle = "rgba(255,255,255,0.5)";
      ctx.strokeRect(x - 3, mid - lane - 30, 6, 6);
      ctx.strokeRect(x - 3, mid + lane + 24, 6, 6);
    }
    // inbox at the end
    const ix = w * 0.9;
    ctx.strokeStyle = "rgba(255,255,255,0.55)";
    ctx.strokeRect(ix - 16, mid - 12, 32, 24);
    ctx.beginPath();
    ctx.moveTo(ix - 16, mid - 12);
    ctx.lineTo(ix, mid + 2);
    ctx.lineTo(ix + 16, mid - 12);
    ctx.stroke();

    // Each draft i is born at i*SPAWN. Its fate and lane are fixed by i.
    const first = Math.max(0, Math.floor((t - 16) / BURST_EVERY) * BURST);
    const gateX = GATES.map((g) => g.x * w);
    const travel = (dx: number) => dx / (SPEED * w);

    // the spacing gate releases passing drafts one at a time, in arrival order
    let nextFree = 0;
    for (let i = 0; bornAt(i) <= t; i++) {
      const fail = rand(i) < 0.08 ? 0 : rand(i + 0.5) < 0.1 ? 1 : -1;
      const born = bornAt(i);
      const y = mid + (rand(i + 0.25) - 0.5) * 2 * lane;
      const startX = -10;
      if (fail >= 0) {
        if (i < first) continue;
        const reach = born + travel(gateX[fail] - startX);
        const age = t - born;
        let x: number, yy = y, alpha = 0.85;
        if (t < reach) x = startX + age * SPEED * w;
        else {
          const k = t - reach;
          x = gateX[fail] - 2;
          yy = y + k * k * 60;
          alpha = Math.max(0, 0.85 - k * 0.9);
          if (alpha <= 0) continue;
          ctx.strokeStyle = `rgba(255,255,255,${alpha})`;
          ctx.beginPath();
          ctx.moveTo(x - 4, yy - 4); ctx.lineTo(x + 4, yy + 4);
          ctx.moveTo(x + 4, yy - 4); ctx.lineTo(x - 4, yy + 4);
          ctx.stroke();
          continue;
        }
        ctx.fillStyle = `rgba(255,255,255,${alpha})`;
        ctx.fillRect(x - 2.5, yy - 2.5, 5, 5);
        continue;
      }
      const arrive = born + travel(gateX[2] - startX);
      const release = Math.max(arrive, nextFree);
      nextFree = release + RELEASE;
      if (i < first && t > release + travel(ix - gateX[2]) + 1) continue;
      let x: number, yy: number;
      if (t < arrive) {
        x = startX + (t - born) * SPEED * w;
        yy = y;
      } else if (t < release) {
        // waiting in line before the gate
        const ahead = Math.round((release - t) / RELEASE);
        x = gateX[2] - 10 - ahead * 9;
        yy = mid;
      } else {
        const k = (t - release) / travel(ix - gateX[2]);
        if (k > 1) continue;
        x = gateX[2] + k * (ix - gateX[2]);
        yy = mid;
      }
      ctx.fillStyle = "rgba(255,255,255,0.95)";
      ctx.fillRect(x - 2.5, yy - 2.5, 5, 5);
    }
  });
  return <canvas ref={ref} aria-hidden className={className} />;
}
