import { cva, type VariantProps } from "class-variance-authority";
import { Slot } from "radix-ui";
import * as React from "react";
import { cn } from "@/app/lib/utils";

const buttonVariants = cva(
  // The landing page's buttons: 7px corners, semibold text with tight tracking, metal and dark fills.
  "inline-flex shrink-0 items-center justify-center gap-2 whitespace-nowrap rounded-[7px] border border-transparent text-[12px] font-semibold tracking-[-0.01em] transition-[color,background-color,border-color,box-shadow,opacity,filter] outline-none select-none disabled:pointer-events-none disabled:opacity-50 focus-visible:ring-[3px] focus-visible:ring-ring/40 [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4",
  {
    variants: {
      variant: {
        // white metal: the main action
        default:
          "border-white/70 bg-[linear-gradient(180deg,#ffffff_0%,#f1f1f1_40%,#d2d2d2_100%)] text-[#161616] shadow-[0_2px_10px_rgba(0,0,0,0.55),inset_0_-1px_0_rgba(0,0,0,0.12)] hover:brightness-105",
        // mid-grey metal: the nav's "Sign up", for an action that should stand out without competing
        brand:
          "border-[#5b5b5f] bg-[linear-gradient(180deg,#78787c_0%,#5a5a5e_45%,#434346_100%)] text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.22),0_1px_2px_rgba(0,0,0,0.6)] hover:brightness-110",
        destructive: "border-[#7a2a2d] bg-[linear-gradient(180deg,#e0565b_0%,#c4383d_100%)] text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.2),0_1px_2px_rgba(0,0,0,0.6)] hover:brightness-110",
        // dark with a 1px top highlight
        outline: "border-[#2b2b2b] bg-[#1d1d1d] text-[#ededed] shadow-[inset_0_1px_0_rgba(255,255,255,0.06)] hover:bg-[#252525]",
        secondary: "border-[#2b2b2b] bg-[#1d1d1d] text-[#ededed] shadow-[inset_0_1px_0_rgba(255,255,255,0.06)] hover:bg-[#252525]",
        ghost: "font-medium text-secondary-foreground hover:bg-accent hover:text-foreground",
        link: "font-medium text-foreground underline decoration-[#4a4a4a] underline-offset-[3px] hover:decoration-[#8a8a8a]",
      },
      size: {
        default: "h-8 px-3 has-[>svg]:px-2.5",
        sm: "h-7 gap-1.5 px-2.5 text-[11.5px] has-[>svg]:px-2",
        lg: "h-10 px-5 text-[13px] has-[>svg]:px-4",
        icon: "size-8",
        "icon-sm": "size-7",
      },
    },
    defaultVariants: { variant: "default", size: "default" },
  },
);

function Button({ className, variant, size, asChild = false, ...props }: React.ComponentProps<"button"> & VariantProps<typeof buttonVariants> & { asChild?: boolean }) {
  const Comp = asChild ? Slot.Root : "button";
  return <Comp data-slot="button" className={cn(buttonVariants({ variant, size, className }))} {...props} />;
}

export { Button, buttonVariants };
