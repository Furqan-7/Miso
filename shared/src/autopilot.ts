/** Autopilot is earned: the user approves emails first, and shows they don't need fixing. */
export const AUTOPILOT_RULES = { approvals: 10, maxEditedShare: 0.3, maxBounceShare: 0.05, sampleEvery: 10 } as const;

export interface AutopilotStats {
  /** First emails the user read and approved, and that went out. */
  approved: number;
  /** How many of those they had to change first. */
  edited: number;
  bounced: number;
}

export interface AutopilotStatus {
  unlocked: boolean;
  approved: number;
  needed: number;
  editedShare: number;
  message: string;
}

export function autopilotStatus(s: AutopilotStats): AutopilotStatus {
  const { approvals, maxEditedShare, maxBounceShare } = AUTOPILOT_RULES;
  const editedShare = s.approved ? s.edited / s.approved : 0;
  const base = { approved: s.approved, needed: approvals, editedShare };
  if (s.approved < approvals) return { ...base, unlocked: false, message: `Approve and send ${approvals - s.approved} more ${approvals - s.approved === 1 ? "email" : "emails"} to unlock autopilot.` };
  // One bounce in a small batch is bad luck; a pattern isn't
  if (s.bounced > 1 && s.bounced / s.approved > maxBounceShare) return { ...base, unlocked: false, message: `Too many of your emails came back (${s.bounced} of ${s.approved}). Autopilot unlocks again when fewer than 1 in 20 do.` };
  if (editedShare > maxEditedShare) return { ...base, unlocked: false, message: `You changed ${Math.round(editedShare * 100)}% of your last emails before sending. Autopilot unlocks when most drafts are right the first time.` };
  return { ...base, unlocked: true, message: "Autopilot is unlocked. You'll still review a sample." };
}

/** The first autopilot email and every tenth after it come to the user for a look. */
export const isReviewSample = (alreadyQueued: number) => alreadyQueued % AUTOPILOT_RULES.sampleEvery === 0;

export interface BrakeStats {
  /** Results of the latest sends from this mailbox since it was last resumed, newest first. */
  recentSent: number;
  recentBounced: number;
  /** Angry answers and spam reports. */
  complaints: number;
  /** Polite "please don't write again". One now and then is normal. */
  optOuts: number;
}

/** Should this mailbox stop on its own? Returns the reason in plain words, or null. */
export function brakeReason(s: BrakeStats): string | null {
  if (s.complaints >= 2) return `${s.complaints} people complained about your emails this week. Check who you're writing to and what you say, then resume.`;
  const unwanted = s.complaints + s.optOuts;
  if (unwanted >= 3 && unwanted / Math.max(1, s.recentSent) >= 0.05) return `${unwanted} people asked you to stop emailing them this week. Check who you're writing to and what you say, then resume.`;
  if (s.recentBounced >= 3 && s.recentBounced / Math.max(1, s.recentSent) >= 0.1) return `${s.recentBounced} of your last ${s.recentSent} emails came back. Writing to addresses that don't exist hurts your mailbox. Check your contacts' addresses, then resume.`;
  return null;
}
