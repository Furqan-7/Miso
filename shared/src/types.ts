export const EXPERIENCE_LEVELS = ["fresher", "experienced"] as const;
export type ExperienceLevel = (typeof EXPERIENCE_LEVELS)[number];

export const WORK_MODES = ["remote", "hybrid", "onsite"] as const;
export type WorkMode = (typeof WORK_MODES)[number];

export const EMPLOYMENT_TYPES = ["internship", "full_time", "freelance", "contract"] as const;
export type EmploymentType = (typeof EMPLOYMENT_TYPES)[number];

export const COMPANY_SIZES = ["startup", "scaleup", "mnc"] as const;
export type CompanySize = (typeof COMPANY_SIZES)[number];

export const TARGET_ROLES = [
  "sde",
  "frontend",
  "backend",
  "fullstack",
  "ai_engineer",
  "ml_engineer",
  "data_engineer",
  "devops",
  "mobile",
  "designer",
  "product",
] as const;
export type TargetRole = (typeof TARGET_ROLES)[number];

export const TONES = ["formal", "casual", "founder"] as const;
export type Tone = (typeof TONES)[number];

export const STAGES = ["found", "emailed", "replied", "interview", "offer", "rejected"] as const;
export type Stage = (typeof STAGES)[number];
/** What people see. "Closed" covers a no from them as well as one from the user. */
export const STAGE_LABEL: Record<Stage, string> = { found: "Found", emailed: "Emailed", replied: "Replied", interview: "Interview", offer: "Offer", rejected: "Closed" };

export const REPLY_CATEGORIES = [
  "interested",
  "rejected",
  "referral",
  "out_of_office",
  "asked_for_resume",
  "opted_out",
  "other",
] as const;
export type ReplyCategory = (typeof REPLY_CATEGORIES)[number];

export const CONTACT_ROLES = ["founder", "cto", "hiring_manager", "recruiter", "engineer", "other"] as const;
export type ContactRole = (typeof CONTACT_ROLES)[number];

export const EMAIL_STATUSES = ["unknown", "valid", "invalid", "risky", "catch_all"] as const;
export type EmailStatus = (typeof EMAIL_STATUSES)[number];

/**
 * planned = a follow-up with a date but no text yet (it's written close to the day it goes out)
 * held    = a check failed, waiting for the user
 * sending = handed to the mail provider, result not confirmed yet
 */
export const MESSAGE_STATUSES = [
  "draft",
  "planned",
  "pending_approval",
  "held",
  "scheduled",
  "sending",
  "sent",
  "bounced",
  "failed",
  "cancelled",
] as const;
export type MessageStatus = (typeof MESSAGE_STATUSES)[number];

/** Not sent yet, so it can still be stopped. */
export const OPEN_MESSAGE_STATUSES = ["draft", "planned", "pending_approval", "held", "scheduled"] as const satisfies readonly MessageStatus[];

/** cold = first email, followup = automatic nudge, reply = the user's own answer to someone who wrote back. */
export const MESSAGE_KINDS = ["cold", "followup", "reply"] as const;
export type MessageKind = (typeof MESSAGE_KINDS)[number];

export const PAY_PERIODS = ["hour", "day", "week", "month", "year"] as const;
export type PayPeriod = (typeof PAY_PERIODS)[number];

/** trial, pro and college are for people who sign up online; local is for Miso on somebody's own computer. */
export const PLANS = ["trial", "pro", "college", "local"] as const;
export type Plan = (typeof PLANS)[number];

export const JOB_SOURCES = [
  "greenhouse",
  "lever",
  "ashby",
  "workable",
  "remotive",
  "remoteok",
  "hn",
  "yc",
  "wellfound",
  "x",
  "linkedin",
  "manual",
  "extension",
] as const;
export type JobSource = (typeof JOB_SOURCES)[number];

export interface Project {
  name: string;
  description: string;
  technologies: string[];
  url?: string;
  highlights?: string[];
}

export interface ExperienceItem {
  company: string;
  title: string;
  start?: string;
  end?: string;
  description?: string;
  technologies?: string[];
}

export interface EducationItem {
  institution: string;
  degree?: string;
  field?: string;
  start?: string;
  end?: string;
  grade?: string;
}

export interface ParsedResume {
  name?: string;
  email?: string;
  phone?: string;
  headline?: string;
  summary?: string;
  skills: string[];
  projects: Project[];
  experience: ExperienceItem[];
  education: EducationItem[];
  links: { github?: string; linkedin?: string; portfolio?: string };
  yearsExperience: number;
}

export interface Preferences {
  workModes: WorkMode[];
  cities: string[];
  expectedComp?: { min?: number; max?: number; currency: string; period: "month" | "year" };
  companySizes: CompanySize[];
  industries: string[];
  employmentTypes: EmploymentType[];
  /** Country codes where the user can work without a visa. Empty: worked out from `cities`. */
  workCountries?: string[];
  /** Open to moving abroad (jobs elsewhere aren't ruled out unless they refuse to sponsor). */
  relocate?: boolean;
}

export interface ProfileForMatching {
  skills: string[];
  targetRoles: TargetRole[];
  experienceLevel: ExperienceLevel;
  yearsExperience: number;
  preferences: Preferences;
  projects: Project[];
}

export interface JobForMatching {
  title: string;
  company: string;
  description: string;
  location?: string | null;
  remote?: boolean | null;
  workMode?: WorkMode | null;
  employmentType?: EmploymentType | null;
  salaryMin?: number | null;
  salaryMax?: number | null;
  currency?: string | null;
  salaryPeriod?: PayPeriod | null;
  tags?: string[];
  companySize?: CompanySize | null;
  industry?: string | null;
}

export interface MatchResult {
  score: number;
  /** For and against, the most important first. */
  reasons: string[];
  /** Those of the reasons that speak against it. */
  concerns: string[];
  missingSkills: string[];
  matchedSkills: string[];
  breakdown: Record<string, number>;
  /** False when the job is closed to this person (country, visa or citizenship rules). */
  eligible: boolean;
  ineligibleReason?: string;
  /** Open to this person as far as we can tell, with something to check before applying. */
  headsUp?: string;
}

export interface SequenceStep {
  dayOffset: number;
  kind: "initial" | "followup";
}

export const DEFAULT_SEQUENCE: SequenceStep[] = [
  { dayOffset: 0, kind: "initial" },
  { dayOffset: 3, kind: "followup" },
  { dayOffset: 7, kind: "followup" },
  { dayOffset: 14, kind: "followup" },
];
