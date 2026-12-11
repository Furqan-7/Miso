/* Three candidate "M" marks for Miso. Each is a 64×64 tile that reads down to favicon size. */

import { useId } from "react";

type MarkProps = { size?: number; className?: string };

/** SVG ids must be unique per instance and safe inside url(#…). */
function useSvgId() {
  return useId().replace(/[^a-zA-Z0-9_-]/g, "");
}

const TILE = { x: 0.5, y: 0.5, width: 63, height: 63, rx: 15 };

/** A heavy geometric M, centred on (32, 32). */
const M_SHAPE = "M13 49V15h10l9 17 9-17h10v34h-9V31l-7 13h-6l-7-13v18Z";

/* A: the M on a 5×5 dot screen, dots growing toward the bottom like the dithered globe. */
const GRID = ["X...X", "XX.XX", "X.X.X", "X...X", "X...X"];
const AT = [12, 22, 32, 42, 52];

export function MarkDots({ size = 64, className = "" }: MarkProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 64 64" className={className} aria-hidden>
      <rect {...TILE} fill="#151515" stroke="#2c2c2c" />
      {GRID.map((row, r) =>
        [...row].map((c, k) =>
          c === "X" ? (
            <circle key={`${r}-${k}`} cx={AT[k]} cy={AT[r]} r={3.3 + r * 0.32} fill="#f4f4f4" />
          ) : (
            <circle key={`${r}-${k}`} cx={AT[k]} cy={AT[r]} r={1.25} fill="#3d3d3d" />
          ),
        ),
      )}
    </svg>
  );
}

/* B: a postage stamp, like the one at the end of the page, with a solid M printed inside its frame. */
const HOLES = Array.from({ length: 8 }, (_, k) => 5.75 + k * 7.5);

export function MarkStamp({ size = 64, className = "" }: MarkProps) {
  const id = useSvgId();
  return (
    <svg width={size} height={size} viewBox="0 0 64 64" className={className} aria-hidden>
      <defs>
        <mask id={`${id}-perf`}>
          <rect width={64} height={64} fill="#fff" />
          {HOLES.flatMap((t) => [
            <circle key={`t${t}`} cx={t} cy={2} r={2.1} fill="#000" />,
            <circle key={`b${t}`} cx={t} cy={62} r={2.1} fill="#000" />,
            <circle key={`l${t}`} cx={2} cy={t} r={2.1} fill="#000" />,
            <circle key={`r${t}`} cx={62} cy={t} r={2.1} fill="#000" />,
          ])}
        </mask>
      </defs>
      <g mask={`url(#${id}-perf)`}>
        <rect x={2} y={2} width={60} height={60} fill="#ecebe6" />
        <rect x={9} y={9} width={46} height={46} fill="none" stroke="#1b1b1a" strokeWidth={1.3} />
        <path d={M_SHAPE} fill="#1b1b1a" transform="translate(32 32) scale(0.74) translate(-32 -32)" />
      </g>
    </svg>
  );
}

/* C: a heavy M cut from engraving lines: hairlines at the top that thicken into an almost solid base. */
const LINES = Array.from({ length: 17 }, (_, i) => ({ y: 15.6 + i * 2.05, h: 0.35 + Math.pow(i / 16, 1.2) * 1.6 }));

export function MarkEngraved({ size = 64, className = "" }: MarkProps) {
  const id = useSvgId();
  return (
    <svg width={size} height={size} viewBox="0 0 64 64" className={className} aria-hidden>
      <defs>
        <clipPath id={`${id}-m`}>
          <path d={M_SHAPE} />
        </clipPath>
      </defs>
      <rect {...TILE} fill="#151515" stroke="#2c2c2c" />
      <g clipPath={`url(#${id}-m)`} fill="#f4f4f4">
        {LINES.map((l) => (
          <rect key={l.y} x={12} y={Math.round((l.y - l.h / 2) * 100) / 100} width={40} height={Math.round(l.h * 100) / 100} />
        ))}
      </g>
      <path d={M_SHAPE} fill="none" stroke="#f4f4f4" strokeWidth={0.8} strokeLinejoin="round" />
    </svg>
  );
}
