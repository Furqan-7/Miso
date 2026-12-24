"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { api, CHANGED, errorMessage } from "../services/api";

interface Result<T> {
  path: string | null;
  data: T | null;
  error: string | null;
}

/**
 * Loads `path` from the API: { data, error, loading, reload, setData }.
 * The previous data stays visible while a new path loads, so filters don't flash empty.
 * `live` loads it again after anything was saved, for numbers that other screens change.
 * `reload` never throws: it says whether the new data arrived.
 */
export function useApi<T>(path: string | null, { live = false } = {}) {
  const [result, setResult] = useState<Result<T>>({ path: null, data: null, error: null });
  // The newest request wins: an older answer that arrives later is dropped
  const latest = useRef(0);
  const drop = useCallback(() => void latest.current++, []);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);

  const reload = useCallback(async (): Promise<boolean> => {
    if (!path) return false;
    clearTimeout(timer.current); // this one already brings what was saved
    const mine = ++latest.current;
    try {
      const data = await api<T>(path);
      if (mine === latest.current) setResult({ path, data, error: null });
      return true;
    } catch (e) {
      if (mine === latest.current) setResult((r) => ({ path, data: r.data, error: errorMessage(e) }));
      return false;
    }
  }, [path]);

  useEffect(() => {
    void reload();
    return drop;
  }, [reload, drop]);

  useEffect(() => {
    if (!live) return;
    const soon = () => {
      clearTimeout(timer.current);
      timer.current = setTimeout(() => void reload(), 400);
    };
    window.addEventListener(CHANGED, soon);
    return () => {
      clearTimeout(timer.current);
      window.removeEventListener(CHANGED, soon);
    };
  }, [live, reload]);

  const setData = useCallback((data: T | null) => setResult((r) => ({ ...r, data })), []);

  return { data: result.data, error: result.error, loading: Boolean(path) && result.path !== path, reload, setData };
}
