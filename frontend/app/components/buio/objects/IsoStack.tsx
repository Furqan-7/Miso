/*
 * Isometric plates stacked on top of each other, outlined like the rest of the page. Each plate drops
 * into place as `p` goes 0→1. `grid` lays out several smaller stacks instead of one.
 */

type Plate = { cx: number; cy: number; a: number; t: number; i: number };

const DROP = 36;

function PlateShape({ cx, cy, a, t, top, featured }: Plate & { top: boolean; featured: boolean }) {
  const h = a / 2;
  const topFace = `${cx},${cy - h} ${cx + a},${cy} ${cx},${cy + h} ${cx - a},${cy}`;
  const left = `${cx - a},${cy} ${cx},${cy + h} ${cx},${cy + h + t} ${cx - a},${cy + t}`;
  const right = `${cx + a},${cy} ${cx},${cy + h} ${cx},${cy + h + t} ${cx + a},${cy + t}`;
  return (
    <g strokeWidth={1} strokeLinejoin="round">
      <polygon points={left} fill="#131313" stroke="#353535" />
      <polygon points={right} fill="#0f0f0f" stroke="#353535" />
      <polygon points={topFace} fill={top && featured ? "url(#iso-dots)" : "#151515"} stroke={top ? "#d8d8d8" : "#4a4a4a"} />
    </g>
  );
}

export function IsoStack({
  count,
  p,
  grid = 1,
  featured = false,
  className = "",
}: {
  count: number;
  p: number;
  grid?: number;
  featured?: boolean;
  className?: string;
}) {
  const W = 240, H = 190;
  const plates: Plate[] = [];
  if (grid === 1) {
    const a = 74, t = 9, gap = 15;
    for (let i = 0; i < count; i++) plates.push({ cx: W / 2, cy: H - 46 - i * gap, a, t, i });
  } else {
    // A diamond of small stacks, drawn back to front.
    const a = 19, t = 5, gap = 8;
    let i = 0;
    for (let r = 0; r < grid; r++)
      for (let c = 0; c < grid; c++) {
        const cx = W / 2 + (c - r) * a * 1.32;
        const base = H - 44 - (2 * (grid - 1) - r - c) * a * 0.66;
        for (let k = 0; k < count; k++) plates.push({ cx, cy: base - k * gap, a, t, i: i++ });
      }
  }
  const total = plates.length;
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className={className} aria-hidden>
      <defs>
        <pattern id="iso-dots" width="4" height="4" patternUnits="userSpaceOnUse">
          <rect width="4" height="4" fill="#161616" />
          <circle cx="2" cy="2" r="0.8" fill="#9a9a9a" />
        </pattern>
      </defs>
      {plates.map((pl) => {
        const start = (pl.i / Math.max(1, total)) * 0.7;
        const e = Math.min(1, Math.max(0, (p - start) / 0.3));
        const eased = 1 - Math.pow(1 - e, 3);
        const lastOfStack = grid === 1 ? pl.i === total - 1 : pl.i % count === count - 1;
        return (
          <g key={pl.i} style={{ opacity: e === 0 ? 0 : 0.35 + 0.65 * eased }} transform={`translate(0 ${Math.round(-(1 - eased) * DROP)})`}>
            <PlateShape {...pl} top={lastOfStack} featured={featured} />
          </g>
        );
      })}
    </svg>
  );
}
