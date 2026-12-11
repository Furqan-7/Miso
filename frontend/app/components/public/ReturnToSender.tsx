"use client";

import { useEffect, useId, useState } from "react";

const W = 1000, H = 420;

/** Deterministic scatter for the worn patches in the rubber stamp's ink. */
function wear(count: number) {
  let s = 7;
  const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  return Array.from({ length: count }, () => ({ x: Math.round(rnd() * 560), y: Math.round(rnd() * 170), r: Math.round((0.7 + rnd() * 1.8) * 10) / 10 }));
}
const WEAR = wear(110);

/**
 * A word set huge in the landing's dot screen, with a rubber stamp thumped across it as the page
 * opens ("RETURN TO SENDER" on the 404). The dots under the pointer light up.
 */
export function ReturnToSender({ word, lines, fontSize = 400, className = "" }: { word: string; lines: [string, string]; fontSize?: number; className?: string }) {
  const id = useId().replace(/[^a-zA-Z0-9_-]/g, "");
  const [spot, setSpot] = useState<{ x: number; y: number } | null>(null);
  const [landed, setLanded] = useState(false);
  useEffect(() => {
    const t = setTimeout(() => setLanded(true), 350);
    return () => clearTimeout(t);
  }, []);

  const text = (props: React.SVGProps<SVGTextElement>) => (
    <text x={W / 2} y={H - 40} textAnchor="middle" fontSize={fontSize} fontWeight={600} letterSpacing={-14} {...props}>
      {word}
    </text>
  );

  return (
    <div className={`relative ${className}`}>
      <svg
        viewBox={`0 0 ${W} ${H}`}
        className="block w-full"
        role="img"
        aria-label={word}
        onPointerMove={(e) => {
          const r = e.currentTarget.getBoundingClientRect();
          setSpot({ x: ((e.clientX - r.left) / r.width) * W, y: ((e.clientY - r.top) / r.height) * H });
        }}
        onPointerLeave={() => setSpot(null)}
      >
        <defs>
          <pattern id={`${id}-dots`} width="6" height="6" patternUnits="userSpaceOnUse">
            <circle cx="3" cy="3" r="1.35" fill="#fff" />
          </pattern>
          <linearGradient id={`${id}-fade`} x1="0" y1="1" x2="0" y2="0">
            <stop offset="0" stopColor="#fff" stopOpacity="0.8" />
            <stop offset="0.75" stopColor="#fff" stopOpacity="0.32" />
            <stop offset="1" stopColor="#fff" stopOpacity="0.12" />
          </linearGradient>
          <mask id={`${id}-fade-mask`}>
            <rect width={W} height={H} fill={`url(#${id}-fade)`} />
          </mask>
          <radialGradient id={`${id}-spot`} gradientUnits="userSpaceOnUse" cx={spot?.x ?? -999} cy={spot?.y ?? -999} r="140">
            <stop offset="0" stopColor="#fff" stopOpacity="1" />
            <stop offset="1" stopColor="#fff" stopOpacity="0" />
          </radialGradient>
          <mask id={`${id}-spot-mask`}>
            <rect width={W} height={H} fill={`url(#${id}-spot)`} />
          </mask>
        </defs>
        {text({ fill: "none", stroke: "#262626", strokeWidth: 1.2 })}
        {text({ fill: `url(#${id}-dots)`, mask: `url(#${id}-fade-mask)` })}
        {text({ fill: `url(#${id}-dots)`, mask: `url(#${id}-spot-mask)` })}
      </svg>

      <svg
        viewBox="0 0 560 170"
        aria-hidden
        className={`absolute left-1/2 top-[52%] w-[56%] -translate-x-1/2 -translate-y-1/2 text-white mix-blend-difference transition-[opacity,scale,rotate] duration-[450ms] ease-[cubic-bezier(.2,.8,.2,1)] motion-reduce:transition-none ${
          landed ? "rotate-[-7deg] scale-100 opacity-100" : "rotate-[-13deg] scale-[1.3] opacity-0"
        }`}
      >
        <defs>
          <mask id={`${id}-ink`}>
            <rect width="560" height="170" fill="#fff" />
            {WEAR.map((p, i) => (
              <circle key={i} cx={p.x} cy={p.y} r={p.r} fill="#000" />
            ))}
          </mask>
        </defs>
        <g mask={`url(#${id}-ink)`} fill="none" stroke="currentColor">
          <rect x="6" y="6" width="548" height="158" rx="16" strokeWidth="5" />
          <rect x="17" y="17" width="526" height="136" rx="9" strokeWidth="1.5" />
          <text x="280" y="90" textAnchor="middle" fontSize="41" fontWeight={800} letterSpacing="4" fill="currentColor" stroke="none">
            {lines[0]}
          </text>
          <line x1="70" y1="108" x2="490" y2="108" strokeWidth="1.5" />
          <text x="280" y="135" textAnchor="middle" fontSize="16" fontWeight={700} letterSpacing="4.5" fill="currentColor" stroke="none">
            {lines[1]}
          </text>
        </g>
      </svg>
    </div>
  );
}
