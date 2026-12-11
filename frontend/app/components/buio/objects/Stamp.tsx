/*
 * A postage stamp with an engraved dawn scene, and a postmark that lands on it once `stamped` is
 * true. Engraving style: the picture is only horizontal lines, thicker where it is darker.
 */

const W = 300, H = 360;
const IMG = { x: 34, y: 66, w: 232, h: 210 };
const SUN = { cx: 150, cy: 236, r: 50 };
const HORIZON = 238;

// Rolling hills in front of the sun.
const HILLS =
  `M${IMG.x} 250 C 80 226, 118 232, 150 246 C 186 262, 222 228, ${IMG.x + IMG.w} 236 ` +
  `L ${IMG.x + IMG.w} ${IMG.y + IMG.h} L ${IMG.x} ${IMG.y + IMG.h} Z`;

const LINES = Array.from({ length: Math.floor(IMG.h / 4) }, (_, i) => IMG.y + 2 + i * 4);

function Perforations() {
  const holes: { x: number; y: number }[] = [];
  for (let x = 10; x <= W - 10; x += 20) holes.push({ x, y: 0 }, { x, y: H });
  for (let y = 10; y <= H - 10; y += 20) holes.push({ x: 0, y }, { x: W, y });
  return (
    <mask id="stamp-perf">
      <rect width={W} height={H} fill="#fff" />
      {holes.map((h) => (
        <circle key={`${h.x}-${h.y}`} cx={h.x} cy={h.y} r={6.5} fill="#000" />
      ))}
    </mask>
  );
}

export function Stamp({ className = "" }: { className?: string }) {
  const ink = "#1b1b1a";
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className={className} aria-hidden>
      <defs>
        <Perforations />
        <clipPath id="stamp-img">
          <rect x={IMG.x} y={IMG.y} width={IMG.w} height={IMG.h} />
        </clipPath>
        <mask id="stamp-sky">
          <rect x={IMG.x} y={IMG.y} width={IMG.w} height={IMG.h} fill="#fff" />
          <circle cx={SUN.cx} cy={SUN.cy} r={SUN.r + 6} fill="#000" />
          <path d={HILLS} fill="#000" />
        </mask>
        <clipPath id="stamp-hills">
          <path d={HILLS} />
        </clipPath>
      </defs>
      <g mask="url(#stamp-perf)">
        <rect width={W} height={H} fill="#ecebe6" />
        <rect x={18} y={18} width={W - 36} height={H - 36} fill="none" stroke={ink} strokeWidth={1.2} />

        <g clipPath="url(#stamp-img)">
          {/* Sky: darker (thicker lines) towards the top, almost white at the horizon. */}
          <g mask="url(#stamp-sky)">
            {LINES.map((y) => {
              const k = Math.max(0, (HORIZON - y) / (HORIZON - IMG.y));
              return <line key={y} x1={IMG.x} x2={IMG.x + IMG.w} y1={y} y2={y} stroke={ink} strokeWidth={Math.round((0.35 + k * 1.75) * 100) / 100} />;
            })}
          </g>
          {/* The sun: rings only, so it reads as light. */}
          {[SUN.r, SUN.r - 7].map((r) => (
            <circle key={r} cx={SUN.cx} cy={SUN.cy} r={r} fill="none" stroke={ink} strokeWidth={0.9} />
          ))}
          {/* Hills: dense, heavy lines. */}
          <g clipPath="url(#stamp-hills)">
            {LINES.map((y) => (
              <line key={y} x1={IMG.x} x2={IMG.x + IMG.w} y1={y} y2={y} stroke={ink} strokeWidth={2.6} />
            ))}
          </g>
          <path d={HILLS} fill="none" stroke={ink} strokeWidth={1.2} />
        </g>
        <rect x={IMG.x} y={IMG.y} width={IMG.w} height={IMG.h} fill="none" stroke={ink} strokeWidth={1.2} />

        <text x={IMG.x} y={50} fontSize={17} fontWeight={600} letterSpacing={5} fill={ink}>
          MISO
        </text>
        <text x={IMG.x + IMG.w} y={50} fontSize={13} fontWeight={600} textAnchor="end" fill={ink}>
          1 EMAIL
        </text>
        <text x={W / 2} y={310} fontSize={10.5} letterSpacing={2.2} textAnchor="middle" fill={ink}>
          FIRST CLASS · YOUR OWN INBOX
        </text>
      </g>
    </svg>
  );
}

/** A round postmark with wavy cancellation lines running off to the right. */
export function Postmark({ className = "", style }: { className?: string; style?: React.CSSProperties }) {
  const waves = [0, 1, 2, 3, 4].map((i) => {
    const y = 34 + i * 13;
    let d = `M 128 ${y}`;
    for (let x = 128; x < 340; x += 20) d += ` q 5 -6 10 0 t 10 0`;
    return { y, d };
  });
  return (
    <svg viewBox="0 0 340 130" className={className} style={style} aria-hidden>
      <defs>
        <path id="pm-ring" d="M 65 65 m -46 0 a 46 46 0 1 1 92 0 a 46 46 0 1 1 -92 0" />
      </defs>
      <g fill="none" stroke="currentColor">
        <circle cx={65} cy={65} r={58} strokeWidth={2.8} />
        <circle cx={65} cy={65} r={36} strokeWidth={1.8} />
        {waves.map((w) => (
          <path key={w.y} d={w.d} strokeWidth={2.2} strokeLinecap="round" />
        ))}
      </g>
      <text fontSize={11.5} fontWeight={800} letterSpacing={1.4} fill="currentColor">
        <textPath href="#pm-ring">SENT FROM YOUR OWN INBOX ·</textPath>
      </text>
      <text x={65} y={66} fontSize={16} fontWeight={700} textAnchor="middle" fill="currentColor">
        10:00
      </text>
      <text x={65} y={80} fontSize={7.5} fontWeight={600} textAnchor="middle" fill="currentColor" letterSpacing={1}>
        THEIR TIME
      </text>
    </svg>
  );
}
