"use client";

import { useState } from "react";

const STORE = "miso:typed";

/**
 * What was typed and isn't saved yet, by what it belongs to. The open tab keeps a copy, so a reload
 * or having to sign in again doesn't lose it either.
 */
const kept = new Map<string, object>(stored());

function stored(): [string, object][] {
  try {
    return JSON.parse(sessionStorage.getItem(STORE) ?? "[]") as [string, object][];
  } catch {
    return []; // on the server, or in a browser that stores nothing
  }
}

function store() {
  try {
    sessionStorage.setItem(STORE, JSON.stringify([...kept]));
  } catch {
    // Then it lasts until the page is loaded again
  }
}

function keep(key: string, edits: object) {
  if (Object.keys(edits).length) kept.set(key, edits);
  else kept.delete(key);
  store();
}

export const editsOf = (key: string) => kept.get(key);
export const forgetEdits = (key: string) => keep(key, {});
/** For signing out: the next person at this computer starts empty. */
export function forgetAllEdits() {
  kept.clear();
  store();
}

// An empty box and nothing saved are the same thing
const same = (a: unknown, b: unknown) => JSON.stringify(a ?? "") === JSON.stringify(b ?? "");

/**
 * A form over something that's saved: what's typed lies on top of it until it's saved as well. It's kept
 * outside the screen, so closing a row, changing tabs or looking something up elsewhere loses nothing.
 */
export function useEdits<T extends object>(key: string, saved: T) {
  const [edits, setEdits] = useState(() => (kept.get(key) ?? {}) as Partial<T>);
  const without = (e: Partial<T>, known: Partial<T>) => Object.fromEntries(Object.entries(e).filter(([k, v]) => !(k in known && same(v, known[k as keyof T])))) as Partial<T>;
  const now = () => (kept.get(key) ?? {}) as Partial<T>;
  const change = (next: Partial<T>) => {
    keep(key, next);
    setEdits(next);
  };
  return {
    value: { ...saved, ...edits },
    changed: Object.keys(without(edits, saved)).length > 0,
    set: (typed: Partial<T>) => change(without({ ...now(), ...typed }, saved)),
    /** After saving: forgets what was sent and keeps what was typed in the meantime. Without `sent`, forgets it all. */
    clear: (sent?: Partial<T>) => change(sent ? without(now(), sent) : {}),
  };
}
