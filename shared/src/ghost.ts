import { extractSkills } from "./skills";

export interface GhostInput {
  title: string;
  description: string;
  postedAt?: Date | null;
  firstSeenAt: Date;
  /** The last time their own page confirmed it. */
  seenOpenAt?: Date | null;
  closedAt?: Date | null;
  /** Found on the company's own hiring page the last time we looked. */
  onCompanyBoard: boolean;
  repostCount: number;
  salaryKnown: boolean;
  layoffNews?: string | null;
  goodNews?: string | null;
  now?: Date;
}

export interface GhostSignal {
  label: string;
  good: boolean;
}

export interface GhostCheck {
  level: "real" | "unsure" | "ghost" | "closed";
  score: number; // 0..100, higher = more likely a live opening
  summary: string;
  signals: GhostSignal[];
}

const EVERGREEN = /\b(talent (?:pool|community|pipeline|network)|always (?:looking|hiring|on the lookout)|future (?:openings?|opportunit\w+|roles?|positions?)|general application|expressions? of interest|speculative|open application|no (?:current|open) (?:openings?|positions?|vacanc\w+))\b/i;

const days = (a: Date, b: Date) => Math.max(0, Math.floor((a.getTime() - b.getTime()) / 86400000));
export const ageLabel = (n: number) => (n === 0 ? "today" : n === 1 ? "yesterday" : n < 45 ? `${n} days ago` : `${Math.round(n / 30)} months ago`);

/** Is this a live opening, or one of those listings that never get filled? Shows its reasons. */
export function checkGhost(j: GhostInput): GhostCheck {
  const now = j.now ?? new Date();
  const signals: GhostSignal[] = [];
  if (j.closedAt) {
    return { level: "closed", score: 0, summary: "This job is closed.", signals: [{ label: `No longer on their hiring page (checked ${ageLabel(days(now, j.closedAt))})`, good: false }] };
  }
  let score = 55;
  const add = (label: string, impact: number) => {
    score += impact;
    signals.push({ label, good: impact > 0 });
  };

  const age = days(now, j.postedAt ?? j.firstSeenAt);
  const when = `${j.postedAt ? "Posted" : "First seen"} ${ageLabel(age)}`;
  add(when, age <= 14 ? 15 : age <= 30 ? 5 : age <= 60 ? -10 : age <= 120 ? -25 : -40);

  if (j.onCompanyBoard && j.seenOpenAt && days(now, j.seenOpenAt) <= 3) add(`Still on their hiring page (checked ${ageLabel(days(now, j.seenOpenAt))})`, 15);
  else if (!j.onCompanyBoard) add("We can't check this one on the company's own hiring page", -5);

  if (j.repostCount > 0) add(`Posted again ${j.repostCount === 1 ? "once" : `${j.repostCount} times`} after it was taken down`, -Math.min(25, 12 * j.repostCount));
  if (EVERGREEN.test(`${j.title}\n${j.description}`)) add("Reads like a standing ad for future openings", -25);
  if (j.description.trim().length < 400 && extractSkills(j.description).length < 2) add("Says very little about the work", -10);
  if (j.salaryKnown) add("States the pay", 5);
  if (j.layoffNews) add(`Recent news: ${j.layoffNews}`, -25);
  if (j.goodNews) add(`Recent news: ${j.goodNews}`, 10);

  score = Math.max(0, Math.min(100, score));
  const level = score >= 60 ? "real" : score >= 35 ? "unsure" : "ghost";
  const summary = level === "real" ? "Looks like a live opening." : level === "unsure" ? "We can't tell if they're really hiring for this." : "This one may never be filled. Other jobs are a better use of your time.";
  return { level, score, summary, signals };
}
