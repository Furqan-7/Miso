"use client";

import { useCanvasLoop } from "./canvas";

/*
 * Three small instruments in hairlines and dots: a dot-matrix warm-up ramp, a pulse line of spaced
 * sends, and a ticked health dial. Each takes `p` (0→1) from the page's scroll.
 */

/** Warm-up: 14 days of dot columns, 5 a day growing 20% a day to a limit of 40. */
export function RampBars({ p, className }: { p: number; className?: string }) {
  const days = 14, rows = 16, gap = 9;
  const counts = Array.from({ length: days }, (_, d) => Math.min(40, Math.round(5 * 1.2 ** d)));
  const shown = p * days;
  return (
    <svg viewBox={`0 0 ${days * gap * 1.6} ${rows * gap + 18}`} className={className} aria-hidden>
      {counts.map((c, d) => {
        const lit = Math.round((c / 40) * rows);
        const x = d * gap * 1.6 + gap / 2;
        const on = d < shown;
        return (
          <g key={d}>
            {Array.from({ length: rows }, (_, r) => {
              const filled = r < lit;
              return (
                <rect
                  key={r}
                  x={x - 2}
                  y={rows * gap - r * gap - 4}
                  width={4}
                  height={4}
                  fill={filled && on ? "#e8e8e8" : "#262626"}
                  opacity={filled && on ? 0.45 + 0.55 * (r / rows) : 1}
                />
              );
            })}
            {(d === 0 || d === days - 1) && (
              <text x={x} y={rows * gap + 14} textAnchor="middle" className="fill-[#666] font-mono text-[8px]">
                {d === 0 ? "day 1" : `day ${days}`}
              </text>
            )}
          </g>
        );
      })}
    </svg>
  );
}

// Fixed, irregular gaps (in minutes) between sends: 90 s to 7 min.
const GAPS = [3.1, 1.6, 5.8, 2.4, 6.7, 1.9, 4.2, 2.9, 6.1, 1.5, 3.7, 5.2, 2.2, 4.8];

/** Spacing: a seismograph-like line that drifts left, with a spike for every send. */
export function PulseLine({ className }: { className?: string }) {
  const ref = useCanvasLoop((ctx, w, t) => {
    const h = ctx.canvas.clientHeight;
    const mid = h * 0.62;
    const pxPerMin = w / 22;
    const total = GAPS.reduce((a, b) => a + b, 0);
    const shift = ((t * 0.6) % total) * pxPerMin;
    const spikes: number[] = [];
    let acc = 0;
    for (let k = 0; k < 3; k++)
      for (const g of GAPS) {
        acc += g;
        spikes.push(acc * pxPerMin - shift);
      }
    ctx.lineWidth = 1;
    // baseline ticks every minute
    ctx.fillStyle = "rgba(255,255,255,0.08)";
    for (let m = 0; m < 24; m++) ctx.fillRect(m * pxPerMin - (shift % pxPerMin), mid + 18, 1, 4);
    ctx.strokeStyle = "rgba(235,235,235,0.75)";
    ctx.beginPath();
    ctx.moveTo(0, mid);
    for (const x of spikes) {
      if (x < -20 || x > w + 20) continue;
      const fade = Math.min(1, x / (w * 0.15), (w - x) / (w * 0.15));
      const a = h * 0.42 * Math.max(0.2, fade);
      ctx.lineTo(x - 6, mid);
      ctx.lineTo(x - 3, mid - a);
      ctx.lineTo(x + 1, mid + a * 0.35);
      ctx.lineTo(x + 4, mid);
    }
    ctx.lineTo(w, mid);
    ctx.stroke();
    // dots on each send
    for (const x of spikes) {
      if (x < 0 || x > w) continue;
      ctx.fillStyle = "rgba(255,255,255,0.9)";
      ctx.fillRect(x - 5, mid + 30, 3, 3);
    }
  });
  return <canvas ref={ref} aria-hidden className={className} />;
}

// Rounded so server and browser render identical numbers.
const round = (n: number) => Math.round(n * 100) / 100;

/** Health: a 270° ring of ticks lit up to the score, with the number in the middle. */
export function HealthDial({ p, score = 96, className }: { p: number; score?: number; className?: string }) {
  const ticks = 54, R = 70, cx = 90, cy = 90;
  const lit = Math.round((score / 100) * ticks * p);
  return (
    <svg viewBox="0 0 180 170" className={className} aria-hidden>
      {Array.from({ length: ticks }, (_, i) => {
        const a = (-225 + (i / (ticks - 1)) * 270) * (Math.PI / 180);
        const long = i % 9 === 0;
        const r1 = R - (long ? 9 : 5);
        return (
          <line
            key={i}
            x1={round(cx + Math.cos(a) * r1)}
            y1={round(cy + Math.sin(a) * r1)}
            x2={round(cx + Math.cos(a) * R)}
            y2={round(cy + Math.sin(a) * R)}
            stroke={i < lit ? "#e8e8e8" : "#2a2a2a"}
            strokeWidth={1}
          />
        );
      })}
      <text x={cx} y={cy + 8} textAnchor="middle" className="fill-white text-[30px] font-medium tracking-[-0.04em]">
        {Math.round(score * p)}
      </text>
      <text x={cx} y={cy + 26} textAnchor="middle" className="fill-[#666] font-mono text-[8px]">
        / 100
      </text>
    </svg>
  );
}
