"use client";

import { Check, LoaderCircle } from "lucide-react";
import { useAction } from "@/app/hooks/useAction";
import { useApi } from "@/app/hooks/useApi";
import { cn } from "@/app/lib/utils";
import { post } from "@/app/services/api";
import type { User } from "@/app/types/api";
import { Wordmark } from "../public/Chrome";
import { PAGE, PRIMARY, SECONDARY } from "../public/styles";
import { AuthError } from "./fields";

const CAN = ["Save the job or person on the page you're looking at", "Fill in application forms with your details and resume", "Write draft emails for you to check"];
const CANT = "It can't send emails, read your inbox or change your settings.";

/** The user says yes here, signed in on our own site. The extension never sees a password. */
export function ConnectExtension({ request }: { request: { id: string; challenge: string } | null }) {
  const { data, error: loadError } = useApi<{ user: User; local: boolean }>(request ? "/auth/me" : null);
  const { busy, error, run } = useAction();
  const leave = (url: string) => {
    window.location.assign(url);
    return new Promise(() => undefined); // this window closes; keep the button busy until then
  };
  const connect = () => run("connect", async () => leave((await post<{ redirect: string }>("/auth/extension/authorize", { extensionId: request!.id, challenge: request!.challenge })).redirect));

  return (
    <div className={cn("flex flex-col items-center px-6 py-16", PAGE)}>
      <Wordmark />
      <main className="mt-12 w-full max-w-[400px] rounded-[12px] border border-[#232323] bg-[#141414] p-6">
        {!request ? (
          <>
            <h1 className="text-[20px] font-medium tracking-[-0.03em] text-white">Open this from the extension</h1>
            <p className="mt-3 text-[13.5px] leading-[20px] text-[#a8a8a8]">Click the Miso icon in your browser&apos;s toolbar and choose Sign in. That brings you back here.</p>
          </>
        ) : !data ? (
          loadError ? (
            <AuthError>{loadError}</AuthError>
          ) : (
            <p className="flex items-center gap-2 text-[13px] text-[#bcbcbc]">
              <LoaderCircle className="size-4 animate-spin" /> One moment…
            </p>
          )
        ) : (
          <>
            <h1 className="text-[20px] font-medium tracking-[-0.03em] text-white">Connect the Miso extension?</h1>
            <p className="mt-2 text-[13px] text-[#8a8a8a]">
              {data.local ? "To the Miso on this computer, for" : "Signed in as"} <span className="text-[#ededed]">{(data.local && data.user.name) || data.user.email}</span>
            </p>
            <ul className="mt-5 grid gap-2.5 text-[13.5px] leading-[20px] text-[#bcbcbc]">
              {CAN.map((t) => (
                <li key={t} className="flex gap-2.5">
                  <Check className="mt-1 size-3.5 shrink-0 text-[#7fc79a]" /> {t}
                </li>
              ))}
            </ul>
            <p className="mt-4 text-[12.5px] leading-[18px] text-[#8a8a8a]">{CANT}</p>
            {error && (
              <div className="mt-4">
                <AuthError>{error}</AuthError>
              </div>
            )}
            <div className="mt-6 flex gap-2">
              <button className={cn(PRIMARY, "flex-1")} disabled={busy !== null} onClick={connect}>
                {busy === "connect" && <LoaderCircle className="size-3.5 animate-spin" />} Connect
              </button>
              <button className={SECONDARY} disabled={busy !== null} onClick={() => run("no", () => leave(`https://${request.id}.chromiumapp.org/?error=denied`))}>
                Not now
              </button>
            </div>
          </>
        )}
      </main>
    </div>
  );
}
