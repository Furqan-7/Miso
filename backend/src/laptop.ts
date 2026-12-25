import { logger } from "./lib/logger";
import { isOnline } from "./lib/online";
import { heartbeats, type Heartbeats } from "./services/platform";
import { runTask, type TaskName } from "./tasks";

/**
 * The background work on somebody's own computer, inside the one program that runs there. A laptop sleeps, is
 * switched off for a weekend and loses its connection, so nothing goes by what time it is: whatever is overdue
 * runs, and work that needs the internet waits for it.
 */

const MINUTE = 60_000;

/** The last time this computer's clock said eight in the morning: today or yesterday, or the last Monday. */
function lastEight(now: Date, monday = false): Date {
  const at = new Date(now);
  at.setHours(8, 0, 0, 0);
  while (at > now || (monday && at.getDay() !== 1)) at.setDate(at.getDate() - 1);
  return at;
}

/** Every so many minutes, or since a certain moment. Left out is what only a server on the internet can do. */
const DUE: Partial<Record<TaskName, number | ((now: Date) => Date)>> = {
  dispatch: 1,
  launches: 3,
  reminders: 5,
  sync: 5,
  followups: 10,
  jobChecks: 2 * 60,
  discovery: 6 * 60,
  health: 24 * 60,
  tidy: 24 * 60,
  dailyDigest: (now) => lastEight(now),
  weeklyReports: (now) => lastEight(now, true),
};
/** These work with what's already here. */
const WITHOUT_INTERNET: TaskName[] = ["reminders", "health", "tidy", "dailyDigest", "weeklyReports"];
/** Something that failed gets another try soon, not half a day later. */
const RETRY_MINUTES = 15;

export function dueTasks(now: Date, beats: Heartbeats): TaskName[] {
  return (Object.keys(DUE) as TaskName[]).filter((name) => {
    const last = Date.parse(beats[name]?.at ?? "") || 0;
    if (last > now.getTime() + MINUTE) return true; // the clock was wrong, then or now
    const due = DUE[name]!;
    const minutes = beats[name]?.ok === false ? Math.min(RETRY_MINUTES, typeof due === "number" ? due : RETRY_MINUTES) : due;
    return typeof minutes === "number" ? now.getTime() - last >= minutes * MINUTE - 5000 : last < minutes(now).getTime();
  });
}

/** Start whatever is overdue. Nobody waits for it: a long job search doesn't hold up an email. */
async function tick(underWay: Map<TaskName, Promise<unknown>>) {
  const due = dueTasks(new Date(), await heartbeats()).filter((name) => !underWay.has(name));
  const online = due.some((name) => !WITHOUT_INTERNET.includes(name)) && (await isOnline());
  for (const name of due) {
    if (!online && !WITHOUT_INTERNET.includes(name)) continue;
    const run = runTask(name)
      .catch((e) => logger.warn(`${name} failed`, { error: String(e) }))
      .finally(() => underWay.delete(name));
    underWay.set(name, run);
  }
}

/** Looks twice a minute. `stop` waits a moment for emails that are just leaving. */
export function startClock(everyMs = MINUTE / 2) {
  const underWay = new Map<TaskName, Promise<unknown>>();
  const look = () => tick(underWay).catch((e) => logger.warn("could not look for work", { error: String(e) }));
  const first = look();
  const timer = setInterval(() => void look(), everyMs);
  return {
    first,
    async stop(waitMs = 8000) {
      clearInterval(timer);
      await Promise.race([underWay.get("dispatch"), new Promise((r) => setTimeout(r, waitMs).unref())]);
    },
  };
}
