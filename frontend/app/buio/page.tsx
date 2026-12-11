import type { Metadata } from "next";
import { BuioCustomers } from "@/app/components/buio/BuioCustomers";
import { Closing } from "@/app/components/buio/cta/Closing";
import { DeepDive } from "@/app/components/buio/deepdive/DeepDive";
import { Extension } from "@/app/components/buio/extension/Extension";
import { Faq } from "@/app/components/buio/faq/Faq";
import { FollowUps } from "@/app/components/buio/followups/FollowUps";
import { Safety } from "@/app/components/buio/safety/Safety";
import { Pricing } from "@/app/components/buio/pricing/Pricing";
import { HowItWorks } from "@/app/components/buio/setup/HowItWorks";
import { BuioFeatures } from "@/app/components/buio/BuioFeatures";
import { BuioHero } from "@/app/components/buio/BuioHero";
import { BuioNav } from "@/app/components/buio/BuioNav";

export const metadata: Metadata = { title: { absolute: "Buio" } };

export default function BuioLanding() {
  return (
    <div className="min-h-screen overflow-x-clip bg-[#0f0f0f] font-sans antialiased [font-optical-sizing:none]">
      <BuioNav />
      <main>
        <BuioHero />
        <BuioCustomers />
        <BuioFeatures />
        <div id="product" className="scroll-mt-[80px] pb-[160px] pt-[64px]">
          <DeepDive />
        </div>
        <div id="how" className="scroll-mt-[80px] pb-[160px]">
          <HowItWorks />
        </div>
        <div id="follow-ups" className="scroll-mt-[80px] pb-[160px]">
          <FollowUps />
        </div>
        <div id="safety" className="scroll-mt-[80px] pb-[160px]">
          <Safety />
        </div>
        <div id="extension" className="scroll-mt-[80px] pb-[160px]">
          <Extension />
        </div>
        <div id="pricing" className="scroll-mt-[80px] pb-[160px]">
          <Pricing />
        </div>
        <div id="faq" className="scroll-mt-[80px] pb-[160px]">
          <Faq />
        </div>
      </main>
      <Closing />
    </div>
  );
}
