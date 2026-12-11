"use client";

import { useRef } from "react";
import { useCanvasLoop } from "./canvas";

const MONO = 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
const LINE = 17;
const BASE = 11.5;

export type LetterTarget = { text: string; size: number; tone: number };

type Glyph = { ch: string; sx: number; sy: number; tx: number; ty: number; size: number; tone: number; delay: number; arc: number };
type Layout = { w: number; h: number; cw: number; cols: number; rows: number; ox: number; oy: number; grid: string[]; taken: Set<number>; glyphs: Glyph[] };

function rng(seed: number) {
  return () => {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const ease = (x: number) => (x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2);
const clamp = (x: number) => Math.min(1, Math.max(0, x));

function build(ctx: CanvasRenderingContext2D, w: number, h: number, source: string, targets: LetterTarget[]): Layout {
  const rand = rng(7);
  ctx.font = `${BASE}px ${MONO}`;
  const cw = ctx.measureText("M").width;
  const cols = Math.max(1, Math.floor((w - 32) / cw));
  const rows = Math.max(1, Math.floor((h - 32) / LINE));
  const ox = (w - cols * cw) / 2;
  const oy = (h - rows * LINE) / 2;
  const grid = Array.from({ length: cols * rows }, (_, i) => source[i % source.length]);
  const taken = new Set<number>();
  const glyphs: Glyph[] = [];

  const gap = 14;
  const total = targets.reduce((a, t) => a + t.size * 1.25, 0) + gap * (targets.length - 1);
  let ty = h / 2 - total / 2;
  for (const t of targets) {
    ctx.font = `${t.size}px ${MONO}`;
    const adv = ctx.measureText("M").width;
    let tx = w / 2 - (t.text.length * adv) / 2;
    for (const ch of t.text) {
      if (ch !== " ") {
        let k = -1;
        for (let tries = 0; tries < 600 && k < 0; tries++) {
          const c = Math.floor(rand() * grid.length);
          if (!taken.has(c) && grid[c].toLowerCase() === ch.toLowerCase()) k = c;
        }
        if (k < 0) {
          do k = Math.floor(rand() * grid.length);
          while (taken.has(k));
          grid[k] = ch;
        }
        taken.add(k);
        glyphs.push({
          ch,
          sx: ox + (k % cols) * cw,
          sy: oy + Math.floor(k / cols) * LINE,
          tx,
          ty: ty + (t.size * 1.25 - t.size) / 2,
          size: t.size,
          tone: t.tone,
          delay: rand() * 0.28,
          arc: 10 + rand() * 30,
        });
      }
      tx += adv;
    }
    ty += t.size * 1.25 + gap;
  }
  return { w, h, cw, cols, rows, ox, oy, grid, taken, glyphs };
}

/**
 * The page's own text as a dim field of letters. As `p` goes 0→1, the letters needed for the result
 * lift out of the text and settle into the target lines.
 */
export function LetterField({ p, source, targets, className = "" }: { p: number; source: string; targets: LetterTarget[]; className?: string }) {
  const layout = useRef<Layout | null>(null);
  const ref = useCanvasLoop((ctx, w, t) => {
    const h = ctx.canvas.clientHeight;
    if (!layout.current || layout.current.w !== w || layout.current.h !== h) layout.current = build(ctx, w, h, source, targets);
    const L = layout.current;
    ctx.textBaseline = "top";

    // The field, in four brightness levels so each level is one fillStyle.
    const dim = 1 - 0.55 * clamp(p * 1.3);
    const buckets: number[][] = [[], [], [], []];
    for (let k = 0; k < L.grid.length; k++) {
      if (L.taken.has(k)) continue;
      const c = k % L.cols, r = (k / L.cols) | 0;
      const s = Math.sin(t * 0.9 + c * 0.11 - r * 0.37) + Math.sin(t * 0.6 - c * 0.05 + r * 0.21);
      buckets[Math.min(3, Math.max(0, Math.round(s + 1.5)))].push(k);
    }
    ctx.font = `${BASE}px ${MONO}`;
    buckets.forEach((list, lv) => {
      ctx.fillStyle = `rgba(255,255,255,${((0.07 + lv * 0.03) * dim).toFixed(3)})`;
      for (const k of list) ctx.fillText(L.grid[k], L.ox + (k % L.cols) * L.cw, L.oy + ((k / L.cols) | 0) * LINE);
    });

    // A soft veil so the result reads over the text once it has formed.
    const veil = clamp((p - 0.35) / 0.45);
    if (veil > 0) {
      const g = ctx.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, Math.min(w, 900) * 0.42);
      g.addColorStop(0, `rgba(15,15,15,${(0.92 * veil).toFixed(3)})`);
      g.addColorStop(0.55, `rgba(15,15,15,${(0.7 * veil).toFixed(3)})`);
      g.addColorStop(1, "rgba(15,15,15,0)");
      ctx.save();
      ctx.translate(w / 2, h / 2);
      ctx.scale(1, 0.42);
      ctx.translate(-w / 2, -h / 2);
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, w, h);
      ctx.restore();
    }

    // The letters that leave the text.
    for (const g of L.glyphs) {
      const e = ease(clamp((p - 0.1 - g.delay) / 0.45));
      const x = g.sx + (g.tx - g.sx) * e;
      const y = g.sy + (g.ty - g.sy) * e - Math.sin(Math.PI * e) * g.arc;
      const size = BASE + (g.size - BASE) * e;
      const picked = clamp(p * 12);
      const a = e > 0 ? 0.45 + 0.55 * e : 0.12 + 0.4 * picked;
      const v = Math.round(255 + (g.tone - 255) * e);
      ctx.font = `${size.toFixed(2)}px ${MONO}`;
      ctx.fillStyle = `rgba(${v},${v},${v},${a.toFixed(3)})`;
      ctx.fillText(g.ch, x, y);
    }
  });
  return <canvas ref={ref} className={className} aria-hidden />;
}
