/** How often a company answers cold emails, across everyone on Miso. Never shown for a handful of people. */
export const REPLY_SCORE_MIN = { emails: 10, senders: 3 } as const;

export interface ReplyScore {
  known: boolean;
  text: string;
  rate?: number;
}

export function replyScore(s: { sent: number; senders: number; replied: number; medianDays: number | null }): ReplyScore {
  if (s.sent < REPLY_SCORE_MIN.emails || s.senders < REPLY_SCORE_MIN.senders) return { known: false, text: "Not enough emails yet to say how often they reply." };
  const rate = s.replied / s.sent;
  if (s.replied === 0) return { known: true, rate: 0, text: `No replies to the last ${Math.floor(s.sent / 5) * 5}+ emails.` };
  const oneIn = Math.max(1, Math.round(1 / rate));
  const often = oneIn === 1 ? "Replies to almost everyone" : `Replies to 1 in ${oneIn}`;
  const d = s.medianDays;
  const fast = d == null ? "" : d < 1 ? ", usually the same day" : `, usually within ${Math.ceil(d)} ${Math.ceil(d) === 1 ? "day" : "days"}`;
  return { known: true, rate, text: `${often}${fast}.` };
}
