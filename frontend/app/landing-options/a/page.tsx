import { HeroA } from "@/app/components/landing-options/HeroA";
import { OptionPage } from "@/app/components/landing-options/OptionPage";

export const metadata = { title: "Landing option A", robots: { index: false } };

export default function Page() {
  return (
    <OptionPage id="a">
      <HeroA />
    </OptionPage>
  );
}
