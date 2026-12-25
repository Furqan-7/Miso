"use client";

import { LoaderCircle } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { safeNext } from "@/app/lib/next";
import { cn } from "@/app/lib/utils";
import { api, errorMessage, post } from "@/app/services/api";
import { Wordmark } from "../public/Chrome";
import { PAGE } from "../public/styles";
import { AuthError } from "./fields";

/** Into the app, on the page that was asked for. The app shows the first steps to somebody who is new. */
const enter = () => window.location.replace(safeNext(new URLSearchParams(window.location.search).get("next")) ?? "/dashboard");

/**
 * Miso on somebody's own computer opens the browser here with a code that works once, after the # in the address.
 * So the browser gets in without a password, and another person or program on that computer doesn't.
 */
export function OpenMiso() {
  const [state, setState] = useState<{ opening: boolean; error?: string }>({ opening: true });
  const started = useRef(false); // React runs effects twice in development, and a code works once
  useEffect(() => {
    if (started.current) return;
    started.current = true;
    const code = window.location.hash.slice(1);
    window.history.replaceState(null, "", window.location.pathname + window.location.search); // out of the address bar
    if (code) post("/auth/open", { code }).then(enter, (e) => setState({ opening: false, error: errorMessage(e) }));
    else api("/auth/me").then(enter, () => setState({ opening: false }));
  }, []);
  // It was opened from its icon, in another tab: this one goes on too
  useEffect(() => {
    if (state.opening) return;
    const look = () => void api("/auth/me").then(enter, () => undefined);
    window.addEventListener("focus", look);
    return () => window.removeEventListener("focus", look);
  }, [state.opening]);

  return (
    <div className={cn("flex flex-col items-center px-6 py-16", PAGE)}>
      <Wordmark />
      <main className="mt-12 w-full max-w-[400px] rounded-[12px] border border-[#232323] bg-[#141414] p-6">
        {state.opening ? (
          <p className="flex items-center gap-2 text-[13px] text-[#bcbcbc]">
            <LoaderCircle className="size-4 animate-spin" /> Opening Miso…
          </p>
        ) : (
          <>
            <h1 className="text-[20px] font-medium tracking-[-0.03em] text-white">Open Miso from its icon</h1>
            {state.error && (
              <div className="mt-4">
                <AuthError>{state.error}</AuthError>
              </div>
            )}
            <p className="mt-3 text-[13.5px] leading-[20px] text-[#a8a8a8]">Click the Miso icon next to the clock and choose “Open Miso”. That&apos;s how it knows it&apos;s you, so nobody else gets in, and you don&apos;t need a password.</p>
            <p className="mt-3 text-[13.5px] leading-[20px] text-[#a8a8a8]">Started it from a terminal? Press Enter there for a new link.</p>
          </>
        )}
      </main>
    </div>
  );
}
