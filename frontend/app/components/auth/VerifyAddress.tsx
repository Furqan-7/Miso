"use client";

import Link from "next/link";
import { useState } from "react";
import { useAction } from "@/app/hooks/useAction";
import { cn } from "@/app/lib/utils";
import { post } from "@/app/services/api";
import { PRIMARY } from "../public/styles";
import { AuthFrame } from "./AuthFrame";
import { AuthError, AuthSubmit } from "./fields";

/** One press confirms the address. Opening the link isn't enough: mail scanners open links too. */
export function VerifyAddress({ token }: { token: string }) {
  const { busy, error, run } = useAction();
  const [done, setDone] = useState(false);
  if (done)
    return (
      <AuthFrame title="That's confirmed." sub="Thank you." lead="We can now reach you when somebody replies, and get you back in if you ever lose your password." other={{ label: "Sign in", href: "/auth/signin" }}>
        <Link href="/dashboard" className={cn(PRIMARY, "h-[40px] w-full text-[12px]")}>
          Open Miso
        </Link>
      </AuthFrame>
    );
  return (
    <AuthFrame title="Confirm your email." sub="One press." lead="Press the button if you created a Miso account with this address. If you didn't, close this page and nothing happens." other={{ label: "Sign in", href: "/auth/signin" }}>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void run("verify", () => post("/auth/verify", { token })).then((r) => r !== undefined && setDone(true));
        }}
        className="grid gap-4"
      >
        {(error || !token) && <AuthError>{error ?? "This link isn't complete."} Sign in and ask for a new one from the bar at the top.</AuthError>}
        <AuthSubmit busy={busy === "verify"} disabled={!token}>
          Yes, this is my address
        </AuthSubmit>
      </form>
    </AuthFrame>
  );
}
