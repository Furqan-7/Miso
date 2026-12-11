/*
 * The Miso mark: a heavy M cut from engraving lines on a dark tile. The lines are hairlines at the
 * top and thicken into an almost solid base, like the engraving on the stamp at the end of the page.
 * Below 40px it switches to fewer, heavier lines so it stays sharp down to favicon size.
 */

import { useId } from "react";

/** A heavy geometric M on a 64×64 grid, centred on (32, 32). */
export const M_SHAPE = "M13 49V15h10l9 17 9-17h10v34h-9V31l-7 13h-6l-7-13v18Z";

type Line = { y: number; h: number };

const round = (n: number) => Math.round(n * 100) / 100;

/** `count` lines across the M (y 15→49), growing from `thin` to `thick`. */
function engraving(count: number, thin: number, thick: number): Line[] {
  const step = 34 / count;
  return Array.from({ length: count }, (_, i) => {
    const h = thin + Math.pow(i / (count - 1), 1.2) * (thick - thin);
    const y = 15 + step * (i + 0.5);
    return { y: round(y - h / 2), h: round(h) };
  });
}

export const MARK_LINES = { full: engraving(17, 0.35, 1.95), small: engraving(8, 1.4, 3.9) };

export function Mark({ size = 64, className = "" }: { size?: number; className?: string }) {
  const id = useId().replace(/[^a-zA-Z0-9_-]/g, "");
  const small = size < 40;
  const lines = small ? MARK_LINES.small : MARK_LINES.full;
  return (
    <svg width={size} height={size} viewBox="0 0 64 64" className={className} aria-hidden>
      <defs>
        <clipPath id={`${id}-m`}>
          <path d={M_SHAPE} />
        </clipPath>
      </defs>
      <rect x={0.5} y={0.5} width={63} height={63} rx={15} fill="#151515" stroke="#2c2c2c" />
      <g clipPath={`url(#${id}-m)`} fill="#f4f4f4">
        {lines.map((l) => (
          <rect key={l.y} x={12} y={l.y} width={40} height={l.h} />
        ))}
      </g>
      <path d={M_SHAPE} fill="none" stroke="#f4f4f4" strokeWidth={small ? 1.6 : 0.8} strokeLinejoin="round" />
    </svg>
  );
}
