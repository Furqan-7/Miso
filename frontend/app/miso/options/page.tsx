import type { Metadata } from "next";
import { MarkDots, MarkEngraved, MarkStamp } from "@/app/components/site/brand/Marks";
import { Nav } from "@/app/components/site/Nav";

export const metadata: Metadata = { title: { absolute: "Logo options" }, robots: { index: false } };

const OPTIONS = [
  { id: "a", label: "Logo · Option A: dot screen", Mark: MarkDots },
  { id: "b", label: "Logo · Option B: postage stamp", Mark: MarkStamp },
  { id: "c", label: "Logo · Option C: engraved M", Mark: MarkEngraved },
];

/** Review page for the logo. Not linked from the site. */
export default function LogoOptions() {
  return (
    <div className="min-h-screen bg-[#0f0f0f] font-sans antialiased [font-optical-sizing:none]">
      {OPTIONS.map(({ id, label, Mark }) => (
        <div key={id} id={`option-${id}`} className="border-b border-dashed border-[#2a2a2a] pb-[70px] pt-[44px]">
          <p className="mx-auto mb-[36px] max-w-[1144px] px-6 font-mono text-[12px] text-[#666] lg:px-0">{label}</p>
          <div className="mx-auto flex max-w-[1144px] flex-wrap items-end gap-14 px-6 lg:px-0">
            <Mark size={168} />
            <div className="flex items-end gap-7">
              {[64, 40, 28, 16].map((s) => (
                <div key={s} className="flex flex-col items-center gap-3">
                  <Mark size={s} />
                  <span className="font-mono text-[11px] text-[#555]">{s}px</span>
                </div>
              ))}
            </div>
            <div className="flex items-center gap-[14px] text-[56px] font-[450] leading-none tracking-[-0.04em] text-white">
              <Mark size={58} />
              miso
            </div>
          </div>
          <div className="mx-auto mt-[44px] max-w-[1144px] overflow-hidden rounded-[10px] border border-[#1d1d1d] lg:px-0">
            <Nav mark={<Mark size={26} />} />
          </div>
        </div>
      ))}
    </div>
  );
}
