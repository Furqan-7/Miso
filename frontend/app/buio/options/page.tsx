import type { Metadata } from "next";
import { ExtensionCursor } from "@/app/components/buio/extension/OptionCursor";
import { ExtensionLetters } from "@/app/components/buio/extension/OptionLetters";
import { ExtensionScan } from "@/app/components/buio/extension/OptionScan";

export const metadata: Metadata = { title: { absolute: "Section options" }, robots: { index: false } };

const OPTIONS = [
  { id: "a", label: "Section 9 · Option A: scan and lock", C: ExtensionScan },
  { id: "b", label: "Section 9 · Option B: letters from the page", C: ExtensionLetters },
  { id: "c", label: "Section 9 · Option C: pixel cursor", C: ExtensionCursor },
];

/** Review page for section designs. Not linked from the site. */
export default function SectionOptions() {
  return (
    <div className="min-h-screen bg-[#0f0f0f] font-sans antialiased [font-optical-sizing:none]">
      {OPTIONS.map(({ id, label, C }) => (
        <div key={id} id={`option-${id}`} className="border-b border-dashed border-[#2a2a2a] pb-[160px] pt-[60px]">
          <p className="mx-auto mb-[80px] max-w-[1144px] px-6 font-mono text-[12px] text-[#666] lg:px-0">{label}</p>
          <C />
        </div>
      ))}
      <div className="h-[60vh]" />
    </div>
  );
}
