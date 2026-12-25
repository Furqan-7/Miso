"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { useAction } from "@/app/hooks/useAction";
import { post } from "@/app/services/api";
import { TEXT_LINK } from "../public/styles";
import { AuthFrame } from "./AuthFrame";
import { AuthDone, AuthError, AuthField, AuthSubmit, PasswordField } from "./fields";

const SIGN_IN = { label: "Sign in", href: "/auth/signin" };

/** Asks for the address and sends a link to it. The answer is the same whether or not there's an account. */
export function ForgotForm() {
  const { busy, error, run } = useAction();
  const [email, setEmail] = useState("");
  const [sentTo, setSentTo] = useState<string | null>(null);
  return (
    <AuthFrame title="Forgot your password?" sub="It happens." lead="Tell us your email address and we send you a link to choose a new one." other={SIGN_IN}>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void run("send", () => post("/auth/forgot", { email })).then((r) => r !== undefined && setSentTo(email));
        }}
        className="grid gap-4"
      >
        <AuthField id="email" label="Email" type="email" required autoComplete="email" placeholder="you@example.com" value={email} onChange={(e) => setEmail(e.target.value)} />
        {error && <AuthError>{error}</AuthError>}
        {sentTo && <AuthDone>If {sentTo} has a Miso account, the link is on its way. It works for one hour. Not there? Look in your spam folder.</AuthDone>}
        <AuthSubmit busy={busy === "send"}>{sentTo ? "Send it again" : "Send the link"}</AuthSubmit>
      </form>
      <p className="mt-7 text-[13px] text-[#8a8a8a]">
        Remembered it?{" "}
        <Link href="/auth/signin" className={TEXT_LINK}>
          Sign in
        </Link>
      </p>
    </AuthFrame>
  );
}

export function ResetForm({ token }: { token: string }) {
  const router = useRouter();
  const { busy, error, run } = useAction();
  const [password, setPassword] = useState("");
  return (
    <AuthFrame title="Choose a new password." lead="Everyone who is signed in to your account now, you included, has to sign in again with it." other={SIGN_IN}>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void run("save", () => post("/auth/reset", { token, password })).then((r) => r !== undefined && router.push("/auth/signin?reset=done"));
        }}
        className="grid gap-4"
      >
        <PasswordField isNew label="New password" value={password} onChange={setPassword} />
        {(error || !token) && (
          <AuthError>
            <span>
              {error ?? "This link isn't complete."}{" "}
              <Link href="/auth/forgot" className="underline underline-offset-2">
                Get a new link
              </Link>
            </span>
          </AuthError>
        )}
        <AuthSubmit busy={busy === "save"} disabled={!token}>
          Save the new password
        </AuthSubmit>
      </form>
    </AuthFrame>
  );
}
