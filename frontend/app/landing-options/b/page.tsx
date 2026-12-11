import { HeroB } from "@/app/components/landing-options/HeroB";
import { OptionPage } from "@/app/components/landing-options/OptionPage";

export const metadata = { title: "Landing option B", robots: { index: false } };

export default function Page() {
  return (
    <OptionPage id="b">
      <HeroB />
    </OptionPage>
  );
}
