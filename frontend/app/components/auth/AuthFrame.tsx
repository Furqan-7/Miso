"use client";

import { motion } from "motion/react";
import Link from "next/link";
import type { ReactNode } from "react";
import { cn } from "@/app/lib/utils";
import { Wordmark } from "../public/Chrome";
import { PAGE, SECONDARY } from "../public/styles";
import { AuthShowcase } from "./AuthShowcase";

const EASE = [0.22, 1, 0.36, 1] as const;

/** The two halves of every page around signing in: the form on the left, the showcase on the right. */
export function AuthFrame({ title, sub, lead, other, children }: { title: string; sub?: string; lead?: ReactNode; other: { label: string; href: string }; children: ReactNode }) {
  return (
    <div className={cn("grid lg:grid-cols-[minmax(0,1fr)_minmax(0,1.05fr)]", PAGE)}>
      <div className="flex min-h-dvh flex-col px-6 sm:px-10">
        <div className="flex h-[62px] items-center justify-between">
          <Wordmark />
          <Link href={other.href} className={SECONDARY}>
            {other.label}
          </Link>
        </div>

        <motion.div
          className="mx-auto flex w-full max-w-[380px] flex-1 flex-col justify-center py-14"
          initial={{ opacity: 0, y: 14 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.7, ease: EASE }}
        >
          <h1 className="text-[34px] font-medium leading-[40px] tracking-[-0.045em]">
            <span className="block text-white">{title}</span>
            {sub && <span className="block text-[#a9a9a9]">{sub}</span>}
          </h1>
          {lead && <p className="mt-[18px] text-[14.5px] leading-5 tracking-[-0.01em] text-[#bcbcbc]">{lead}</p>}
          <div className="mt-9">{children}</div>
        </motion.div>

        <div className="flex flex-col items-center gap-2 pb-6 text-center text-[11.5px] text-[#5f5f5f] sm:flex-row sm:justify-between sm:text-left">
          <span>Emails are only ever sent from mailboxes you connect.</span>
          <span className="flex gap-4">
            <Link href="/terms" className="text-[#8a8a8a] transition-colors hover:text-white">
              Terms
            </Link>
            <Link href="/privacy" className="text-[#8a8a8a] transition-colors hover:text-white">
              Privacy
            </Link>
          </span>
        </div>
      </div>
      <AuthShowcase />
    </div>
  );
}
