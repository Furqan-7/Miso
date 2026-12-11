"use client";

import { useState } from "react";

const W = 1000, H = 340;

/**
 * The wordmark set huge and filled with a dot screen. `p` fills it from the bottom up; the dots under
 * the pointer light up brighter.
 */
export function Wordmark({ word, p, className = "" }: { word: string; p: number; className?: string }) {
  const [spot, setSpot] = useState<{ x: number; y: number } | null>(null);
  const lit = Math.min(1, Math.max(0, p));
  const text = (props: React.SVGProps<SVGTextElement>) => (
    <text
      x={W / 2}
      y={H - 6}
      textAnchor="middle"
      fontSize={410}
      fontWeight={600}
      letterSpacing={-18}
      textLength={W - 10}
      lengthAdjust="spacing"
      {...props}
    >
      {word}
    </text>
  );
  return (
    <svg
      viewBox={`0 0 ${W} ${H}`}
      className={className}
      aria-label={word}
      role="img"
      onPointerMove={(e) => {
        const r = e.currentTarget.getBoundingClientRect();
        setSpot({ x: ((e.clientX - r.left) / r.width) * W, y: ((e.clientY - r.top) / r.height) * H });
      }}
      onPointerLeave={() => setSpot(null)}
    >
      <defs>
        <pattern id="wm-dots" width="6" height="6" patternUnits="userSpaceOnUse">
          <circle cx="3" cy="3" r="1.35" fill="#fff" />
        </pattern>
        <linearGradient id="wm-rise" x1="0" y1="1" x2="0" y2="0">
          <stop offset="0" stopColor="#fff" stopOpacity="0.85" />
          <stop offset={lit * 0.9} stopColor="#fff" stopOpacity="0.55" />
          <stop offset={Math.min(1, lit * 0.9 + 0.3)} stopColor="#fff" stopOpacity="0.06" />
        </linearGradient>
        <mask id="wm-rise-mask">
          <rect width={W} height={H} fill="url(#wm-rise)" />
        </mask>
        <radialGradient id="wm-spot" gradientUnits="userSpaceOnUse" cx={spot?.x ?? -999} cy={spot?.y ?? -999} r="150">
          <stop offset="0" stopColor="#fff" stopOpacity="1" />
          <stop offset="1" stopColor="#fff" stopOpacity="0" />
        </radialGradient>
        <mask id="wm-spot-mask">
          <rect width={W} height={H} fill="url(#wm-spot)" />
        </mask>
      </defs>
      {text({ fill: "none", stroke: "#262626", strokeWidth: 1.2 })}
      {text({ fill: "url(#wm-dots)", mask: "url(#wm-rise-mask)" })}
      {text({ fill: "url(#wm-dots)", mask: "url(#wm-spot-mask)" })}
    </svg>
  );
}
