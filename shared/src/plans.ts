import type { Plan } from "./types";

export interface PlanLimits {
  label: string;
  priceMonthlyUsd: number;
  /** Cold emails and follow-ups in 24 hours, from all mailboxes together. */
  dailySends: number;
  /** Whatever the AI writes: emails, follow-ups, cover letters, LinkedIn notes, tailored resumes and company pages. */
  aiEmails: number;
  /** Other AI work: reading a resume, research, second opinions, prep packs. */
  aiActions: number;
  /** When those two start again. A trial's never do. */
  aiPer: "month" | "ever";
  /** The most one person's AI may cost in that time, in dollars. Far above the numbers here: it's for the day something goes wrong. */
  aiCostStopUsd: number;
  mailboxes: number;
  autopilot: boolean;
  bulkCampaigns: boolean;
  abTesting: boolean;
  emailVerificationsPerMonth: number;
  discoveriesPerDay: number;
  whatsappNotifications: boolean;
}

/** On somebody's own computer nothing is counted against a plan. */
const NO_LIMIT = 1_000_000_000;

export const PLAN_LIMITS: Record<Plan, PlanLimits> = {
  trial: {
    label: "Trial",
    priceMonthlyUsd: 0,
    dailySends: 15,
    aiEmails: 10,
    aiActions: 15,
    aiPer: "ever",
    aiCostStopUsd: 1.5,
    mailboxes: 1,
    autopilot: false,
    bulkCampaigns: false,
    abTesting: false,
    emailVerificationsPerMonth: 50,
    discoveriesPerDay: 10,
    whatsappNotifications: false,
  },
  pro: {
    label: "Pro",
    priceMonthlyUsd: 12,
    dailySends: 80,
    aiEmails: 200,
    aiActions: 100,
    aiPer: "month",
    aiCostStopUsd: 15,
    mailboxes: 3,
    autopilot: true,
    bulkCampaigns: true,
    abTesting: true,
    emailVerificationsPerMonth: 2000,
    discoveriesPerDay: 40,
    whatsappNotifications: true,
  },
  college: {
    label: "College",
    priceMonthlyUsd: 0, // billed per seat to the institution
    dailySends: 60,
    aiEmails: 200,
    aiActions: 100,
    aiPer: "month",
    aiCostStopUsd: 15,
    mailboxes: 2,
    autopilot: true,
    bulkCampaigns: true,
    abTesting: true,
    emailVerificationsPerMonth: 1000,
    discoveriesPerDay: 30,
    whatsappNotifications: true,
  },
  local: {
    label: "On your computer",
    priceMonthlyUsd: 0,
    // Not a plan limit but a safety one: a personal mailbox that sends more than this gets marked as spam
    dailySends: 100,
    aiEmails: NO_LIMIT,
    aiActions: NO_LIMIT,
    aiPer: "month",
    aiCostStopUsd: NO_LIMIT, // the daily limit in Settings does this job
    mailboxes: 5,
    autopilot: true,
    bulkCampaigns: true,
    abTesting: true,
    emailVerificationsPerMonth: NO_LIMIT,
    discoveriesPerDay: NO_LIMIT,
    whatsappNotifications: false,
  },
};

export type Feature = "autopilot" | "bulkCampaigns" | "abTesting" | "whatsappNotifications";

export function planAllows(plan: Plan, feature: Feature): boolean {
  return Boolean(PLAN_LIMITS[plan][feature]);
}
