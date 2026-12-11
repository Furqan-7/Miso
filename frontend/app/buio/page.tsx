import type { Metadata } from "next";
import { BuioCustomers } from "@/app/components/buio/BuioCustomers";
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
      </main>
    </div>
  );
}
