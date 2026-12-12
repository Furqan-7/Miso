"use client";

import { useEffect, useRef } from "react";

/*
 * The halftone planet behind the hero: the top cap of a sphere, drawn as a grid of square dots
 * with ordered (Bayer) dithering. Geometry is laid out on a 1440px-wide frame and scales down
 * below that width; a slow spin moves the continents under the bright atmosphere rim.
 */

const FRAME = 1440;
const HEIGHT = 346; // canvas height on the 1440 frame
const CY = 1472; // centre of the rim ellipse, far below the canvas
const RX = 1081;
const RY = 1406;
const PITCH = 3.6;

const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5].map((v) => (v + 0.5) / 16);

function hash(x: number, y: number, z: number) {
  let h = (x * 374761393 + y * 668265263 + z * 2147483647) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967295;
}

function noise(x: number, y: number, z: number) {
  const xi = Math.floor(x), yi = Math.floor(y), zi = Math.floor(z);
  const xf = x - xi, yf = y - yi, zf = z - zi;
  const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf), w = zf * zf * (3 - 2 * zf);
  const l = (a: number, b: number, t: number) => a + (b - a) * t;
  const c = (dx: number, dy: number, dz: number) => hash(xi + dx, yi + dy, zi + dz);
  return l(
    l(l(c(0, 0, 0), c(1, 0, 0), u), l(c(0, 1, 0), c(1, 1, 0), u), v),
    l(l(c(0, 0, 1), c(1, 0, 1), u), l(c(0, 1, 1), c(1, 1, 1), u), v),
    w,
  );
}

function fbm(x: number, y: number, z: number) {
  let sum = 0, amp = 0.5, f = 1;
  for (let o = 0; o < 4; o++) {
    sum += amp * noise(x * f, y * f, z * f);
    f *= 2.03;
    amp *= 0.5;
  }
  return sum / 0.9375;
}

const smooth = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

type Cell = { x: number; y: number; X: number; Y: number; Z: number; fixed: number; land: number; t: number };

export function DitherGlobe({ className }: { className?: string }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    let cells: Cell[] = [];
    let width = 0, height = 0, scale = 1, dot = 2;

    const layout = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      width = canvas.clientWidth;
      scale = Math.min(1, width / FRAME);
      height = HEIGHT * scale;
      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(height * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

      const pitch = Math.max(2.6, PITCH * scale);
      dot = pitch;
      const cx = width / 2, cy = CY * scale, rx = RX * scale, ry = RY * scale;
      cells = [];
      for (let j = 0, y = pitch / 2; y < height; j++, y += pitch) {
        for (let i = 0, x = pitch / 2; x < width; i++, x += pitch) {
          const nx = (x - cx) / rx, ny = (y - cy) / ry;
          const r = Math.hypot(nx, ny);
          // distance from the rim in frame pixels (positive = outside)
          const g = Math.hypot(nx / rx, ny / ry) / r;
          const d = (r - 1) / g / scale;
          if (d > 60) continue;
          const t = BAYER[(j % 4) * 4 + (i % 4)];
          const dx = Math.abs(x - cx) / scale;
          const yFrac = y / height;
          const side = 1 - smooth(380, 660, dx) * 0.78; // rim dies out toward the bottom corners
          const shoulder = 1 + 0.18 * Math.exp(-(((dx - 360) / 130) ** 2));
          const band = Math.exp(-((d / 9) ** 2)) * 0.5;
          const fringe = d > 0 ? 0.3 * Math.exp(-d / (14 + 26 * yFrac)) : 0;
          const rim = (band + fringe) * side * shoulder;
          if (d > 0) {
            cells.push({ x, y, X: 0, Y: 0, Z: 0, fixed: rim, land: 0, t });
            continue;
          }
          // interior: dim gap under the band, then texture that fades to the sides and the bottom
          const depth = 0.35 + 0.65 * smooth(4, 36, -d);
          const body = depth * (1 - smooth(330, 660, dx) * 0.8) * (1 - smooth(0.55, 1, yFrac) * 0.3);
          // map the visible cap onto a sphere for the spinning texture
          const sx = (x - cx) / (RX * scale), sy = (y - cy) / (RX * scale);
          const Z = Math.sqrt(Math.max(0, 1 - sx * sx - sy * sy * 0.25));
          cells.push({ x, y, X: sx, Y: sy, Z, fixed: rim, land: body, t });
        }
      }
    };

    const draw = (angle: number) => {
      ctx.clearRect(0, 0, width, height);

      // soft glow along the atmosphere rim, under the dots
      ctx.save();
      ctx.filter = `blur(${14 * scale}px)`;
      ctx.strokeStyle = "rgba(255,255,255,0.12)";
      ctx.lineWidth = 34 * scale;
      ctx.beginPath();
      ctx.ellipse(width / 2, CY * scale, RX * scale, RY * scale, 0, Math.PI * 1.25, Math.PI * 1.75);
      ctx.stroke();
      ctx.restore();

      const cos = Math.cos(angle), sin = Math.sin(angle);
      for (const c of cells) {
        let b = c.fixed;
        if (c.land > 0) {
          const X = c.X * cos + c.Z * sin;
          const Z = -c.X * sin + c.Z * cos;
          const n = fbm(X * 4.6 + 11.3, c.Y * 9 + 3.1, Z * 4.6 + 7.7);
          const land = smooth(0.44, 0.6, n);
          const detail = fbm(X * 16 + 2, c.Y * 34, Z * 16);
          b += (0.36 + 0.24 * land + 0.22 * (detail - 0.5)) * c.land;
        }
        if (b <= c.t * 0.8) continue;
        const v = Math.min(1, b);
        const s = dot * (0.58 + 0.42 * v);
        ctx.fillStyle = `rgba(255,255,255,${0.3 + 0.62 * v})`;
        ctx.fillRect(c.x - s / 2, c.y - s / 2, s, s);
      }
    };

    layout();
    const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    let angle = 0.6;
    let raf = 0, last = 0, visible = true;
    draw(angle);

    const tick = (now: number) => {
      raf = requestAnimationFrame(tick);
      if (!visible || now - last < 50) return;
      if (last) angle += ((now - last) / 1000) * 0.025;
      last = now;
      draw(angle);
    };
    if (!still) raf = requestAnimationFrame(tick);

    const ro = new ResizeObserver(() => {
      layout();
      draw(angle);
    });
    ro.observe(canvas);
    const io = new IntersectionObserver(([e]) => {
      visible = e.isIntersecting;
      last = 0;
    });
    io.observe(canvas);

    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
      io.disconnect();
    };
  }, []);

  return <canvas ref={canvasRef} aria-hidden className={className} />;
}
