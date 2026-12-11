import type { Metadata } from "next";
import { DeepDiveGrid } from "@/app/components/buio/deepdive/OptionGrid";
import { DeepDiveRows } from "@/app/components/buio/deepdive/OptionRows";
import { DeepDiveTabs } from "@/app/components/buio/deepdive/OptionTabs";

export const metadata: Metadata = { title: { absolute: "Section options" }, robots: { index: false } };

const OPTIONS = [
  { id: "a", label: "Option A: alternating rows", C: DeepDiveRows },
  { id: "b", label: "Option B: feature list with one large stage", C: DeepDiveTabs },
  { id: "c", label: "Option C: 2×2 grid", C: DeepDiveGrid },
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
