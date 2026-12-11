import type { Metadata } from "next";
import { BuioCustomers } from "@/app/components/buio/BuioCustomers";
import { DeepDive } from "@/app/components/buio/deepdive/DeepDive";
import { Extension } from "@/app/components/buio/extension/Extension";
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
        <div className="pb-[160px] pt-[64px]">
          <DeepDive />
        </div>
        <div className="pb-[160px]">
          <HowItWorks />
        </div>
        <div className="pb-[160px]">
          <FollowUps />
        </div>
        <div className="pb-[160px]">
          <Safety />
        </div>
        <div className="pb-[160px]">
          <Extension />
        </div>
        <div className="pb-[160px]">
          <Pricing />
        </div>
      </main>
    </div>
  );
}
