import type { ReactNode } from "react";
import { LandingNav, OptionSwitcher } from "./shared";

/** Wraps one hero option with the landing nav and the review-only option switcher. */
export function OptionPage({ id, children }: { id: "a" | "b" | "c"; children: ReactNode }) {
  return (
    <div className="min-h-screen overflow-x-clip bg-background">
      <LandingNav />
      <main>
        {children}
        <section id="how" className="border-t border-border/70 py-24 text-center">
          <p className="text-[13px] text-subtle-foreground">Next sections go here once a hero option is picked.</p>
        </section>
      </main>
      <OptionSwitcher current={id} />
    </div>
  );
}
