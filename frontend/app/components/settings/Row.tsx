import type { ReactNode } from "react";

/** One line of a settings card: what it is on the left, the controls on the right. */
export function Row({ title, description, children }: { title: string; description?: ReactNode; children: ReactNode }) {
  return (
    <div className="grid gap-3 px-5 py-5 md:grid-cols-[220px_1fr] md:gap-8">
      <div>
        <p className="text-[13px] font-medium text-foreground">{title}</p>
        {description && <div className="mt-1 text-xs leading-relaxed text-muted-foreground">{description}</div>}
      </div>
      <div className="min-w-0 space-y-3">{children}</div>
    </div>
  );
}
