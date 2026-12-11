/*
 * A till receipt that prints out of a slot as `p` goes 0→1: monospaced rows with dotted leaders, a
 * total, a barcode and a torn zigzag edge. `light` prints it on white paper.
 */

export type ReceiptRow = [label: string, value: string];

const ZIGZAG: React.CSSProperties = {
  WebkitMask:
    "linear-gradient(#000 0 0) top / 100% calc(100% - 7px) no-repeat, conic-gradient(from -45deg at bottom, #0000, #000 1deg 89deg, #0000 90deg) bottom / 14px 7px repeat-x",
  mask: "linear-gradient(#000 0 0) top / 100% calc(100% - 7px) no-repeat, conic-gradient(from -45deg at bottom, #0000, #000 1deg 89deg, #0000 90deg) bottom / 14px 7px repeat-x",
};

/** Barcode bars as [x, width], the same for the same seed. */
function bars(seed: string) {
  let h = 2166136261;
  let x = 0;
  const out: [number, number][] = [];
  for (let i = 0; i < 46; i++) {
    h ^= seed.charCodeAt(i % seed.length) + i;
    h = Math.imul(h, 16777619);
    const w = (1 + ((h >>> 0) % 3)) * 0.9;
    if (i % 2 === 0) out.push([Math.round(x * 100) / 100, Math.round(w * 100) / 100]);
    x += w + 0.6;
  }
  return out;
}

export function Receipt({
  title,
  rows,
  total,
  light = false,
  p,
  className = "",
}: {
  title: string;
  rows: ReceiptRow[];
  total: string;
  light?: boolean;
  p: number;
  className?: string;
}) {
  const e = 1 - Math.pow(1 - Math.min(1, Math.max(0, p)), 2);
  const ink = light ? "text-[#141414]" : "text-[#ededed]";
  const label = light ? "text-[#3d3d3a]" : "text-[#b5b5b5]";
  const faint = light ? "text-[#6a6a66]" : "text-[#7a7a7a]";
  const rule = light ? "border-[#c9c8c2]" : "border-[#383838]";
  return (
    <div className={className}>
      <div className="relative z-10 mx-auto h-[10px] rounded-full border border-[#2a2a2a] bg-[#070707] shadow-[inset_0_2px_4px_rgba(0,0,0,0.9)]" />
      <div className="-mt-[5px] overflow-hidden px-[12px]">
        <div
          className={`px-6 pb-9 pt-6 font-mono text-[13px] leading-[26px] ${light ? "bg-[#efeee9]" : "border-x border-[#262626] bg-[#171717]"} ${ink}`}
          style={{ ...ZIGZAG, transform: `translateY(${(-(1 - e) * 100).toFixed(2)}%)` }}
        >
          <div className="flex items-baseline justify-between">
            <span className="text-[12px] tracking-[0.25em]">MISO</span>
            <span className={`text-[11.5px] ${faint}`}>{title}</span>
          </div>
          <div className={`mb-2 mt-3 border-t border-dashed ${rule}`} />
          {rows.map(([k, v]) => {
            const off = v === "No";
            return (
              <div key={k} className="flex items-baseline gap-2">
                <span className={label}>{k}</span>
                <span className={`mb-[6px] flex-1 border-b border-dotted ${rule}`} />
                <span className={`font-semibold ${off ? faint : ""}`}>{v}</span>
              </div>
            );
          })}
          <div className={`mb-3 mt-2 border-t border-dashed ${rule}`} />
          <div className="flex items-baseline justify-between">
            <span className={`text-[12px] tracking-[0.15em] ${label}`}>TOTAL</span>
            <span className="text-[20px] font-semibold tracking-[-0.02em]">{total}</span>
          </div>
          <svg viewBox="0 0 111 26" className="mt-5 h-[22px] w-full opacity-70" preserveAspectRatio="none" aria-hidden>
            {bars(title).map(([bx, bw]) => (
              <rect key={bx} x={bx} y={0} width={bw} height={26} fill="currentColor" />
            ))}
          </svg>
          <p className={`mt-2 text-center text-[11px] ${faint}`}>Sent from your own inbox.</p>
        </div>
      </div>
    </div>
  );
}
