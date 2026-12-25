/** Run `fn` over `items`, at most `limit` at a time, keeping the order of the results. */
export async function mapLimit<T, R>(items: readonly T[], limit: number, fn: (item: T, index: number) => Promise<R>): Promise<R[]> {
  const out = new Array<R>(items.length);
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(limit, items.length) }, async () => {
      while (next < items.length) {
        const i = next++;
        out[i] = await fn(items[i], i);
      }
    }),
  );
  return out;
}

/** Lets `limit` pieces of work run at a time. The others wait their turn. */
export function lanes(limit: number) {
  let free = limit;
  const waiting: (() => void)[] = [];
  return async <T>(work: () => Promise<T>): Promise<T> => {
    if (free > 0) free--;
    else await new Promise<void>((go) => waiting.push(go));
    try {
      return await work();
    } finally {
      const next = waiting.shift();
      if (next) next();
      else free++;
    }
  };
}

/** A long list in pieces of at most `size`. */
export const chunks = <T>(list: readonly T[], size: number) => Array.from({ length: Math.ceil(list.length / size) }, (_, i) => list.slice(i * size, (i + 1) * size));

/** A long calculation in small steps, so that everybody else gets an answer in between. */
export async function inSteps<T, R>(items: readonly T[], fn: (item: T) => R, stepMs = 10): Promise<R[]> {
  const out: R[] = [];
  let pause = performance.now() + stepMs;
  for (const item of items) {
    out.push(fn(item));
    if (performance.now() < pause) continue;
    await new Promise((r) => setImmediate(r));
    pause = performance.now() + stepMs;
  }
  return out;
}

/** Try again a few times with growing pauses. For writes that must land, such as "this email was sent". */
export async function retry<T>(fn: () => Promise<T>, tries = 5, firstDelayMs = 100): Promise<T> {
  for (let i = 1; ; i++) {
    try {
      return await fn();
    } catch (e) {
      if (i >= tries) throw e;
      await new Promise((r) => setTimeout(r, firstDelayMs * 3 ** (i - 1)));
    }
  }
}
