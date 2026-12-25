"use client";

import { AlertCircle, ArrowRight, CircleCheck, Eye, EyeOff, LoaderCircle } from "lucide-react";
import { useState, type ReactNode } from "react";
import { cn } from "@/app/lib/utils";
import { FIELD, LABEL, PRIMARY } from "../public/styles";

/** A labelled field in the look of the pages around signing in. */
export function AuthField({ id, label, aside, hint, className, ...rest }: React.ComponentProps<"input"> & { id: string; label: ReactNode; aside?: ReactNode; hint?: ReactNode }) {
  return (
    <div className="grid gap-2">
      <div className="flex items-baseline justify-between gap-3">
        <label htmlFor={id} className={LABEL}>
          {label}
        </label>
        {aside}
      </div>
      <input id={id} {...rest} className={cn(FIELD, className)} />
      {hint && <p className="font-mono text-[10.5px] text-[#666]">{hint}</p>}
    </div>
  );
}

export function PasswordField({ id = "password", label = "Password", aside, isNew, value, onChange }: { id?: string; label?: string; aside?: ReactNode; isNew?: boolean; value: string; onChange: (v: string) => void }) {
  const [show, setShow] = useState(false);
  return (
    <div className="grid gap-2">
      <div className="flex items-baseline justify-between gap-3">
        <label htmlFor={id} className={LABEL}>
          {label}
        </label>
        {aside}
      </div>
      <div className="relative">
        <input id={id} type={show ? "text" : "password"} required minLength={isNew ? 8 : undefined} autoComplete={isNew ? "new-password" : "current-password"} value={value} onChange={(e) => onChange(e.target.value)} className={cn(FIELD, "pr-10")} />
        <button type="button" onClick={() => setShow(!show)} aria-label={show ? "Hide password" : "Show password"} className="absolute inset-y-0 right-0 flex w-10 items-center justify-center text-[#6b6b6b] transition-colors hover:text-[#ededed]">
          {show ? <EyeOff className="size-4" strokeWidth={1.75} /> : <Eye className="size-4" strokeWidth={1.75} />}
        </button>
      </div>
      {isNew && <p className="font-mono text-[10.5px] text-[#666]">At least 8 characters</p>}
    </div>
  );
}

export function AuthError({ children }: { children: ReactNode }) {
  return (
    <p role="alert" className="flex items-start gap-2 rounded-[7px] border border-[#3a2424] bg-[#1a1313] px-3 py-2.5 text-[12.5px] leading-[18px] text-[#efa7a7]">
      <AlertCircle className="mt-px size-3.5 shrink-0" />
      {children}
    </p>
  );
}

export function AuthDone({ children }: { children: ReactNode }) {
  return (
    <p role="status" className="flex items-start gap-2 rounded-[7px] border border-[#22362a] bg-[#121a15] px-3 py-2.5 text-[12.5px] leading-[18px] text-[#a9dcbb]">
      <CircleCheck className="mt-px size-3.5 shrink-0" />
      {children}
    </p>
  );
}

export function AuthSubmit({ busy, children, ...rest }: React.ComponentProps<"button"> & { busy: boolean }) {
  return (
    <button type="submit" {...rest} disabled={busy || rest.disabled} className={cn(PRIMARY, "mt-2 h-[40px] w-full text-[12px]")}>
      {busy && <LoaderCircle className="size-3.5 animate-spin" />}
      {children}
      {!busy && <ArrowRight className="size-3.5" />}
    </button>
  );
}
