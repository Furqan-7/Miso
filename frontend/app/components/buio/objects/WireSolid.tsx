"use client";

import { type Vec3, rotate, useCanvasLoop } from "./canvas";

/*
 * A slowly turning 3D wireframe drawn with hairlines: the outlined shapes of the feature cards,
 * taken into three dimensions. Edges at the back are fainter than edges at the front.
 */

export type Solid = "tetra" | "cube" | "octa" | "icosa" | "sphere" | "torus";

type Geo = { v: Vec3[]; e: [number, number][] };

const norm = (v: Vec3): Vec3 => {
  const l = Math.hypot(...v);
  return [v[0] / l, v[1] / l, v[2] / l];
};

/** Connect every pair of vertices at the shortest distance found: the edges of a regular solid. */
function byShortest(v: Vec3[]): Geo {
  let min = Infinity;
  const d = (a: Vec3, b: Vec3) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
  for (let i = 0; i < v.length; i++) for (let j = i + 1; j < v.length; j++) min = Math.min(min, d(v[i], v[j]));
  const e: [number, number][] = [];
  for (let i = 0; i < v.length; i++) for (let j = i + 1; j < v.length; j++) if (d(v[i], v[j]) < min * 1.01) e.push([i, j]);
  return { v, e };
}

function geometry(shape: Solid): Geo {
  if (shape === "tetra") return byShortest(([[1, 1, 1], [1, -1, -1], [-1, 1, -1], [-1, -1, 1]] as Vec3[]).map(norm));
  if (shape === "cube") {
    const v: Vec3[] = [];
    for (const x of [-1, 1]) for (const y of [-1, 1]) for (const z of [-1, 1]) v.push(norm([x, y, z]));
    return byShortest(v);
  }
  if (shape === "octa") return byShortest([[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]]);
  if (shape === "icosa") {
    const f = (1 + Math.sqrt(5)) / 2;
    const v: Vec3[] = [];
    for (const a of [-1, 1]) for (const b of [-f, f]) v.push([0, a, b], [a, b, 0], [b, 0, a]);
    return byShortest(v.map(norm));
  }
  const v: Vec3[] = [];
  const e: [number, number][] = [];
  if (shape === "sphere") {
    const seg = 28;
    // parallels
    for (const lat of [-60, -30, 0, 30, 60]) {
      const r = Math.cos((lat * Math.PI) / 180), y = Math.sin((lat * Math.PI) / 180);
      const base = v.length;
      for (let i = 0; i < seg; i++) {
        const a = (i / seg) * Math.PI * 2;
        v.push([r * Math.cos(a), y, r * Math.sin(a)]);
        e.push([base + i, base + ((i + 1) % seg)]);
      }
    }
    // meridians
    for (let m = 0; m < 6; m++) {
      const a = (m / 6) * Math.PI;
      const base = v.length;
      for (let i = 0; i <= seg; i++) {
        const t = (i / seg) * Math.PI * 2;
        v.push([Math.cos(t) * Math.cos(a), Math.sin(t), Math.cos(t) * Math.sin(a)]);
        if (i) e.push([base + i - 1, base + i]);
      }
    }
    return { v, e };
  }
  // torus
  const U = 26, V = 9, R = 0.72, r = 0.28;
  for (let i = 0; i < U; i++)
    for (let j = 0; j < V; j++) {
      const u = (i / U) * Math.PI * 2, w = (j / V) * Math.PI * 2;
      v.push([(R + r * Math.cos(w)) * Math.cos(u), r * Math.sin(w), (R + r * Math.cos(w)) * Math.sin(u)]);
      const k = i * V + j;
      e.push([k, i * V + ((j + 1) % V)], [k, ((i + 1) % U) * V + j]);
    }
  return { v, e };
}

const CACHE = new Map<Solid, Geo>();

export function drawSolid(
  ctx: CanvasRenderingContext2D,
  shape: Solid,
  cx: number,
  cy: number,
  radius: number,
  yaw: number,
  pitch: number,
  { alpha = 1, dashed = false } = {},
) {
  if (!CACHE.has(shape)) CACHE.set(shape, geometry(shape));
  const { v, e } = CACHE.get(shape)!;
  const D = 3.4;
  const pts = v.map((p) => {
    const [x, y, z] = rotate(p, yaw, pitch);
    const s = (radius * D) / (D - z);
    return { x: cx + x * s, y: cy + y * s, z };
  });
  ctx.lineWidth = 1;
  ctx.setLineDash(dashed ? [2, 3] : []);
  for (const [a, b] of e) {
    const depth = (pts[a].z + pts[b].z) / 2; // -1 back … 1 front
    ctx.strokeStyle = `rgba(235,235,235,${(0.16 + 0.7 * ((depth + 1) / 2)) * alpha})`;
    ctx.beginPath();
    ctx.moveTo(pts[a].x, pts[a].y);
    ctx.lineTo(pts[b].x, pts[b].y);
    ctx.stroke();
  }
  ctx.setLineDash([]);
}

export function WireSolid({
  shape,
  className,
  speed = 0.25,
  dim = false,
}: {
  shape: Solid;
  className?: string;
  speed?: number;
  dim?: boolean;
}) {
  const ref = useCanvasLoop((ctx, size, t) => {
    drawSolid(ctx, shape, size / 2, size / 2, size * 0.36, t * speed + 0.6, -0.42 + Math.sin(t * 0.3) * 0.06, {
      alpha: dim ? 0.45 : 1,
      dashed: dim,
    });
  });
  return <canvas ref={ref} aria-hidden className={className} />;
}
