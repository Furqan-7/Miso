"use client";

import { useCanvasLoop, rotate, type Vec3 } from "./canvas";
import { drawSolid } from "./WireSolid";

/*
 * A wireframe sphere with tilted orbits around it, one per follow-up. `lit` says how many orbits
 * are active; an orbit marked `cut` is drawn dashed with a hollow satellite.
 */

export function OrbitRings({ lit, cut = -1, className }: { lit: number; cut?: number; className?: string }) {
  const ref = useCanvasLoop((ctx, size, t) => {
    const c = size / 2;
    const orbits = [0.5, 0.7, 0.9];
    const pitch = -1.15;
    const tilt = 0.32;

    // the person at the centre
    drawSolid(ctx, "sphere", c, c, size * 0.13, t * 0.2, -0.35, { alpha: 0.9 });

    orbits.forEach((r, k) => {
      const R = (size / 2) * r * 0.95;
      const on = k < lit;
      const isCut = k === cut;
      const pts: Vec3[] = [];
      for (let i = 0; i <= 120; i++) {
        const a = (i / 120) * Math.PI * 2;
        const p = rotate([Math.cos(a), 0, Math.sin(a)], tilt * (k - 1) * 0.6, pitch);
        pts.push(p);
      }
      ctx.lineWidth = 1;
      ctx.setLineDash(isCut ? [2, 4] : on ? [] : [1, 4]);
      for (let i = 1; i < pts.length; i++) {
        const z = (pts[i][2] + pts[i - 1][2]) / 2;
        const base = isCut ? 0.22 : on ? 0.55 : 0.16;
        ctx.strokeStyle = `rgba(235,235,235,${base * (0.45 + 0.55 * ((z + 1) / 2))})`;
        ctx.beginPath();
        ctx.moveTo(c + pts[i - 1][0] * R, c + pts[i - 1][1] * R);
        ctx.lineTo(c + pts[i][0] * R, c + pts[i][1] * R);
        ctx.stroke();
      }
      ctx.setLineDash([]);

      // satellite
      const a = t * (0.5 - k * 0.12) + k * 2.1;
      const s = rotate([Math.cos(a), 0, Math.sin(a)], tilt * (k - 1) * 0.6, pitch);
      const x = c + s[0] * R, y = c + s[1] * R;
      const front = (s[2] + 1) / 2;
      if (on && !isCut) {
        ctx.fillStyle = `rgba(255,255,255,${0.12 * front})`;
        ctx.beginPath();
        ctx.arc(x, y, 11, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = `rgba(255,255,255,${0.55 + 0.45 * front})`;
        ctx.fillRect(x - 3.5, y - 3.5, 7, 7);
      } else {
        ctx.strokeStyle = `rgba(255,255,255,${isCut ? 0.35 : 0.25})`;
        ctx.strokeRect(x - 3.5, y - 3.5, 7, 7);
      }
    });
  });
  return <canvas ref={ref} aria-hidden className={className} />;
}
