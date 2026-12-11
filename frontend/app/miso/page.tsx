import type { Metadata } from "next";
import { Sources } from "@/app/components/site/Sources";
import { Closing } from "@/app/components/site/cta/Closing";
import { DeepDive } from "@/app/components/site/deepdive/DeepDive";
import { Extension } from "@/app/components/site/extension/Extension";
import { Faq } from "@/app/components/site/faq/Faq";
import { FollowUps } from "@/app/components/site/followups/FollowUps";
import { Safety } from "@/app/components/site/safety/Safety";
import { Pricing } from "@/app/components/site/pricing/Pricing";
import { HowItWorks } from "@/app/components/site/setup/HowItWorks";
import { Features } from "@/app/components/site/Features";
import { Hero } from "@/app/components/site/Hero";
import { Nav } from "@/app/components/site/Nav";

export const metadata: Metadata = { title: { absolute: "Miso: stop sending forms, start conversations" } };

export default function MisoLanding() {
  return (
    <div className="min-h-screen overflow-x-clip bg-[#0f0f0f] font-sans antialiased [font-optical-sizing:none]">
      <Nav />
      <main>
        <Hero />
        <Sources />
        <Features />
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
