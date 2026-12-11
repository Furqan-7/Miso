import { Mark } from "@/app/components/site/brand/Mark";
import { cn } from "@/app/lib/utils";

/** The Miso mark (an engraved M), shared with the landing page. `size` picks the detail level. */
export function LogoMark({ className, size = 28 }: { className?: string; size?: number }) {
  return <Mark size={size} className={cn("size-7", className)} />;
}

export function Logo({ className }: { className?: string }) {
  return (
    <span className={cn("inline-flex items-center gap-2", className)}>
      <LogoMark />
      <span className="text-[15px] font-semibold tracking-tight text-foreground">Miso</span>
    </span>
  );
}
