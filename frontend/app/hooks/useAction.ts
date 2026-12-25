"use client";

import { useRef, useState } from "react";
import { useToast } from "../components/common";
import { errorMessage } from "../services/api";

/**
 * Runs what a screen's buttons do, one thing at a time, so a double click can't send twice.
 * `busy` names the one that's running; `error` keeps what went wrong until the next try, or shows it
 * in a toast where the screen has no room for it. `done` is the message to show afterwards. The result
 * is undefined when it failed.
 */
export function useAction({ toastErrors = false } = {}) {
  const toast = useToast();
  const running = useRef(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const run = async <T>(name: string, fn: () => Promise<T>, done?: string | ((result: T) => string | undefined)): Promise<T | undefined> => {
    if (running.current) return undefined;
    running.current = true;
    setBusy(name);
    setError(null);
    try {
      const result = await fn();
      const text = typeof done === "function" ? done(result) : done;
      if (text) toast(text);
      return result;
    } catch (e) {
      if (toastErrors) toast(errorMessage(e), "bad");
      else setError(errorMessage(e));
      return undefined;
    } finally {
      running.current = false;
      setBusy(null);
    }
  };
  return { busy, error, setError, run };
}
