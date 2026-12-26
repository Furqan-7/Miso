import type { Metadata } from "next";
import { Nav } from "@/app/components/site/Nav";
import { Hero } from "@/app/components/site/Hero";
import { Sources } from "@/app/components/site/Sources";
import { Features } from "@/app/components/site/Features";
import { DeepDive } from "@/app/components/site/deepdive/DeepDive";
import { HowItWorks } from "@/app/components/site/setup/HowItWorks";
import { FollowUps } from "@/app/components/site/followups/FollowUps";
import { Safety } from "@/app/components/site/safety/Safety";
import { Extension } from "@/app/components/site/extension/Extension";
import { Pricing } from "@/app/components/site/pricing/Pricing";
import { Faq } from "@/app/components/site/faq/Faq";
import { Closing } from "@/app/components/site/cta/Closing";
import { onlineNow } from "@/app/services/api";

export const metadata: Metadata = { title: { absolute: "Miso: don't just apply, email the person hiring" } };

export default async function MisoLanding() {
  const online = await onlineNow();
  return (
    <div className="min-h-screen overflow-x-clip bg-[#0f0f0f] font-sans antialiased [font-optical-sizing:none]">
      <Nav open={online.open} />
      <main>
        <Hero open={online.open} />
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
          <Pricing online={online} />
        </div>
        <div id="faq" className="scroll-mt-[80px] pb-[160px]">
          <Faq />
        </div>
      </main>
      <Closing open={online.open} />
    </div>
  );
}
