import { HeroC } from "@/app/components/landing-options/HeroC";
import { OptionPage } from "@/app/components/landing-options/OptionPage";

export const metadata = { title: "Landing option C", robots: { index: false } };

export default function Page() {
  return (
    <OptionPage id="c">
      <HeroC />
    </OptionPage>
  );
}
