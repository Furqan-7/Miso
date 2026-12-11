import type { Metadata } from "next";
import { SetupCards } from "@/app/components/buio/setup/OptionCards";
import { SetupClock } from "@/app/components/buio/setup/OptionClock";
import { SetupTrack } from "@/app/components/buio/setup/OptionTrack";

export const metadata: Metadata = { title: { absolute: "Section options" }, robots: { index: false } };

const OPTIONS = [
  { id: "a", label: "Section 6 · Option A: numbered track", C: SetupTrack },
  { id: "b", label: "Section 6 · Option B: three-minute clock", C: SetupClock },
  { id: "c", label: "Section 6 · Option C: cards with product views", C: SetupCards },
];

/** Review page for section designs. Not linked from the site. */
export default function SectionOptions() {
  return (
    <div className="min-h-screen bg-[#0f0f0f] font-sans antialiased [font-optical-sizing:none]">
      {OPTIONS.map(({ id, label, C }) => (
        <div key={id} id={`option-${id}`} className="border-b border-dashed border-[#2a2a2a] pb-[120px] pt-[60px]">
          <p className="mx-auto mb-[80px] max-w-[1144px] px-6 font-mono text-[12px] text-[#666] lg:px-0">{label}</p>
          <C />
        </div>
      ))}
    </div>
  );
}
