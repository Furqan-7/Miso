import { AsyncLocalStorage } from "node:async_hooks";

/** Whose work is being done, so costs are counted per person without passing it through every call. */
const current = new AsyncLocalStorage<string>();

export const actingFor = <T>(userId: string, work: () => T): T => current.run(userId, work);
export const actor = () => current.getStore();
/** File uploads continue from a socket event, which forgets who asked. */
export const keepActor = <T extends (...args: never[]) => unknown>(fn: T): T => AsyncLocalStorage.bind(fn) as unknown as T;
