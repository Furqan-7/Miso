"use client";

import { Check } from "lucide-react";
import { useState, type ReactNode } from "react";
import { cn } from "@/app/lib/utils";

/**
 * One row of a list of steps. The one to do `now` stands out and says what it's about. The others are only a title,
 * which opens with a click; `shown` keeps one open that has something to tell.
 */
export function Step({ n, done, now, shown = done || now, title, children, actions }: { n: number; done: boolean; now: boolean; shown?: boolean; title: string; children?: ReactNode; actions?: ReactNode }) {
  const [chosen, setChosen] = useState<boolean | null>(null);
  const open = chosen ?? shown;
  return (
    <li aria-current={now ? "step" : undefined} className={cn("flex gap-3 px-4 py-3.5", now && "bg-accent/40")}>
      <span className={cn("mt-0.5 flex size-5 shrink-0 items-center justify-center rounded-full border text-[11px] font-semibold tabular", done ? "border-success/40 bg-success/15 text-success" : now ? "border-foreground bg-foreground text-background" : "text-muted-foreground")}>{done ? <Check className="size-3" aria-label="Done" /> : n}</span>
      <div className="flex min-w-0 flex-1 flex-wrap items-start justify-between gap-2">
        <div className="min-w-0 flex-1 basis-52">
          {children ? (
            <button type="button" aria-expanded={open} onClick={() => setChosen(!open)} className={cn("text-left text-[13px] font-medium hover:text-foreground", now || done ? "text-foreground" : "text-secondary-foreground")}>
              {title}
            </button>
          ) : (
            <p className="text-[13px] font-medium text-secondary-foreground">{title}</p>
          )}
          {open && children && <div className="mt-0.5 text-xs leading-relaxed text-muted-foreground">{children}</div>}
        </div>
        {actions && <div className="flex shrink-0 flex-wrap gap-1.5">{actions}</div>}
      </div>
    </li>
  );
}
