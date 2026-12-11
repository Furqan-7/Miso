import type { Metadata } from "next";
import { PricingHalftone } from "@/app/components/buio/pricing/OptionHalftone";
import { PricingReceipts } from "@/app/components/buio/pricing/OptionReceipts";
import { PricingStacks } from "@/app/components/buio/pricing/OptionStacks";

export const metadata: Metadata = { title: { absolute: "Section options" }, robots: { index: false } };

const OPTIONS = [
  { id: "a", label: "Section 10 · Option A: stacked plates", C: PricingStacks },
  { id: "b", label: "Section 10 · Option B: halftone hill", C: PricingHalftone },
  { id: "c", label: "Section 10 · Option C: receipts", C: PricingReceipts },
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
