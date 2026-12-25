"use client";

import type { ReplyCategory } from "shared";
import { Badge } from "@/app/components/common";

type Tone = "ok" | "bad" | "info" | "neutral" | "brand";
export const CATEGORY: Record<ReplyCategory, { tone: Tone; label: string }> = {
  interested: { tone: "ok", label: "Interested" },
  asked_for_resume: { tone: "brand", label: "Asked for resume" },
  referral: { tone: "info", label: "Referral" },
  out_of_office: { tone: "neutral", label: "Out of office" },
  rejected: { tone: "bad", label: "Not now" },
  opted_out: { tone: "bad", label: "Don't email" },
  other: { tone: "neutral", label: "Reply" },
};

export function CategoryBadge({ category }: { category: ReplyCategory }) {
  const c = CATEGORY[category];
  return <Badge tone={c.tone}>{c.label}</Badge>;
}
