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
  const ink = light ? "text-[#1a1a1a]" : "text-[#bdbdbd]";
  const faint = light ? "text-[#6a6a66]" : "text-[#5f5f5f]";
  const rule = light ? "border-[#b9b8b2]" : "border-[#333]";
  return (
    <div className={className}>
      <div className="relative z-10 mx-auto h-[10px] rounded-full border border-[#2a2a2a] bg-[#070707] shadow-[inset_0_2px_4px_rgba(0,0,0,0.9)]" />
      <div className="-mt-[5px] overflow-hidden px-[14px]">
        <div
          className={`px-5 pb-8 pt-6 font-mono text-[11px] leading-[19px] ${light ? "bg-[#ecebe7]" : "border-x border-[#232323] bg-[#151515]"} ${ink}`}
          style={{ ...ZIGZAG, transform: `translateY(${(-(1 - e) * 100).toFixed(2)}%)` }}
        >
          <p className="text-center tracking-[0.2em]">MISO</p>
          <p className={`text-center text-[10px] ${faint}`}>{title}</p>
          <div className={`my-3 border-t border-dashed ${rule}`} />
          {rows.map(([k, v]) => (
            <div key={k} className="flex items-baseline gap-1.5">
              <span>{k}</span>
              <span className={`mb-[4px] flex-1 border-b border-dotted ${rule}`} />
              <span>{v}</span>
            </div>
          ))}
          <div className={`my-3 border-t border-dashed ${rule}`} />
          <div className="flex justify-between text-[13px] font-semibold">
            <span>TOTAL</span>
            <span>{total}</span>
          </div>
          <svg viewBox="0 0 111 26" className="mt-5 h-[26px] w-full" preserveAspectRatio="none" aria-hidden>
            {bars(title).map(([bx, bw]) => (
              <rect key={bx} x={bx} y={0} width={bw} height={26} fill="currentColor" />
            ))}
          </svg>
          <p className={`mt-2 text-center text-[9.5px] ${faint}`}>Sent from your own inbox.</p>
        </div>
      </div>
    </div>
  );
}
