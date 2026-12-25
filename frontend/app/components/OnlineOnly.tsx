import { notFound } from "next/navigation";
import type { ReactNode } from "react";

/** The layout of pages that a Miso on somebody's own computer doesn't have. */
export function OnlineOnly({ children }: { children: ReactNode }) {
  if (process.env.MISO_EDITION === "local") notFound();
  return children;
}
