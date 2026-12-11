/* A bitmap arrow cursor and a square pixel ripple for its click. Plain SVG with crisp edges. */

const ARROW = [
  "o",
  "oo",
  "ofo",
  "offo",
  "offfo",
  "offffo",
  "offfffo",
  "offffffo",
  "offfffffo",
  "offffffffo",
  "offfffooooo",
  "offoffo",
  "ofo offo",
  "oo  offo",
  "o    offo",
  "     offo",
  "      offo",
  "      offo",
  "       oo",
];

const CELLS = ARROW.flatMap((row, y) =>
  [...row].flatMap((c, x) => (c === " " ? [] : [{ x, y, fill: c === "f" ? ((x + y) % 2 ? "#2a2a2a" : "#6a6a6a") : "#ececec" }])),
);

/** The cursor, tip at the top-left corner. `px` is the size of one bitmap pixel. */
export function PixelCursor({ px = 3, className = "", style }: { px?: number; className?: string; style?: React.CSSProperties }) {
  return (
    <svg
      width={11 * px}
      height={19 * px}
      viewBox="0 0 11 19"
      shapeRendering="crispEdges"
      className={className}
      style={style}
      aria-hidden
    >
      {CELLS.map((c) => (
        <rect key={`${c.x}-${c.y}`} x={c.x} y={c.y} width={0.86} height={0.86} fill={c.fill} />
      ))}
    </svg>
  );
}

/** Square rings of pixels that grow and fade as `t` goes 0→1. Centered on its own box. */
export function PixelRipple({ t, className = "" }: { t: number; className?: string }) {
  if (t <= 0 || t >= 1) return null;
  return (
    <svg width="64" height="64" viewBox="-32 -32 64 64" shapeRendering="crispEdges" className={className} aria-hidden>
      {[0, 1, 2].map((k) => {
        const r = Math.round(4 + (t * 22 + k * 6) * (1 - k * 0.12));
        const a = Math.max(0, (1 - t) * (1 - k * 0.3));
        return <rect key={k} x={-r} y={-r} width={r * 2} height={r * 2} fill="none" stroke="#e8e8e8" strokeWidth={1.2} strokeDasharray="1.5 2.5" opacity={a} />;
      })}
    </svg>
  );
}
