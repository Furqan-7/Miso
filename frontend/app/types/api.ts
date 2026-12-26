import type {
  AiProvider,
  AutopilotStatus,
  CheckLine,
  EducationItem,
  ExperienceItem,
  GateCode,
  GateIssue,
  GhostCheck,
  MessageKind,
  MessageStatus,
  PayPeriod,
  Plan,
  Preferences,
  Project,
  ReplyCategory,
  ReplyScore,
  SentenceCheck,
  Stage,
  TailoredResume,
} from "shared";

export interface User {
  id: string;
  email: string;
  name: string;
  plan: Plan;
  orgId: string | null;
  orgRole: "admin" | "member" | null;
  publicSlug: string | null;
  phone: string | null;
  sendingPaused: boolean;
  onboardedAt: string | null;
  notificationPrefs: { push: boolean; whatsapp: boolean; email: boolean };
  weeklyGoal: number;
  createdAt: string;
  emailVerified: boolean;
  twoStep: boolean;
  hasPassword: boolean;
  /** Signs in with Google. */
  google: boolean;
  /** Runs this Miso server. */
  admin: boolean;
}

/** Which Miso this is: the website, or the one on somebody's own computer. */
export type Edition = "cloud" | "local";

export interface AiModelChoice {
  id: string;
  name: string;
  about: string;
  emailUsd: number;
  /** False: the price is a careful guess. */
  priceKnown: boolean;
}
/** The AI page of a laptop. */
export interface AiState {
  provider: AiProvider | null;
  /** Null: nobody does the AI work. */
  model: string | null;
  fromFile: boolean;
  /** The last characters of each saved key. */
  keys: Partial<Record<AiProvider, string>>;
  models: Record<AiProvider, string>;
  dailyLimitUsd: number;
  spentTodayUsd: number;
  trouble: { provider: AiProvider; kind: string; advice: string; at: string } | null;
}

export interface Org {
  id: string;
  name: string;
  /** Only admins see it. */
  inviteCode: string | null;
  seats: number;
  approvedAt: string | null;
}

export interface Profile {
  userId: string;
  headline: string | null;
  summary: string | null;
  experienceLevel: "fresher" | "experienced";
  yearsExperience: number;
  targetRoles: string[];
  skills: string[];
  projects: Project[];
  experience: ExperienceItem[];
  education: EducationItem[];
  links: { github?: string; linkedin?: string; portfolio?: string };
  enrichment: Record<string, unknown>;
  preferences: Preferences;
  writingSample: string | null;
  college: string | null;
  timezone: string;
  availability: string | null;
  bookingUrl: string | null;
  publicVisible: boolean;
  resumeFileName: string | null;
  resumeUrl: string | null;
}

export interface Company {
  id: string;
  name: string;
  domain: string | null;
  website: string | null;
  description: string | null;
  product: string | null;
  techStack: string[];
  teamSize: number | null;
  size: "startup" | "scaleup" | "mnc" | null;
  industry: string | null;
  location: string | null;
  fundingStage: string | null;
  recentNews: { title: string; url?: string; date?: string }[];
  emailPattern: string | null;
  emailPatternConfidence: number;
  researchedAt: string | null;
}

export interface Match {
  score: number;
  reasons: string[];
  /** Those of the reasons that speak against it. */
  concerns: string[];
  matchedSkills: string[];
  missingSkills: string[];
  /** False when the job is closed to this person (country, visa or citizenship rules). */
  eligible: boolean;
  ineligibleReason: string | null;
  /** Something to check before applying that doesn't rule them out. */
  headsUp: string | null;
  status: "new" | "saved" | "dismissed" | "applied";
}

export interface Job {
  id: string;
  source: string;
  url: string;
  title: string;
  companyName: string;
  companyId: string | null;
  location: string | null;
  remote: boolean;
  workMode: string | null;
  employmentType: string | null;
  description: string;
  salaryMin: number | null;
  salaryMax: number | null;
  currency: string | null;
  salaryPeriod: PayPeriod | null;
  postedAt: string | null;
  sources: { source: string; url: string }[];
  scamScore: number;
  scamReasons: string[];
  isHiringPost: boolean;
  closedAt: string | null;
  createdAt: string;
  match?: Match | null;
  company?: Company | null;
  ghost?: Pick<GhostCheck, "level" | "summary">;
  replyScore?: ReplyScore;
  /** How many people the user knows at the company. */
  youKnow?: number;
}

/** Jobs left out of a list, and why. */
export interface HiddenJobs {
  ineligible: number;
  scams: number;
  closed: number;
}

export interface Contact {
  id: string;
  companyId: string;
  name: string;
  title: string | null;
  role: string;
  email: string | null;
  emailConfidence: number;
  emailStatus: string;
  emailCandidates: { email: string; confidence: number; status?: string }[];
  /** Where the address comes from. */
  emailSource: "smtp" | "published" | "api" | "reply" | "user" | "guess";
  leftAt: string | null;
  linkedinUrl: string | null;
  twitterUrl: string | null;
  githubUrl: string | null;
  college: string | null;
  recentPosts: { title: string; url?: string; date?: string; source: string }[];
  source: string;
  /** Set when the user typed this person in: nobody else sees them. */
  ownerUserId: string | null;
}

export interface HoldReason {
  code: GateCode | "no_mailbox" | "unconfirmed_send" | "send_failed" | "write_failed";
  message: string;
  canConfirm: boolean;
}

export interface Message {
  id: string;
  applicationId: string | null;
  campaignId: string | null;
  contactId: string | null;
  toEmail: string;
  step: number;
  subject: string;
  body: string;
  /** Online, a text leaves our database a day after it was sent. Then it only comes with one opened email. */
  textGoneAt: string | null;
  subjectVariants: string[];
  variant: string | null;
  tone: string;
  kind: MessageKind;
  textBy: "ai" | "template" | "user";
  status: MessageStatus;
  scheduledAt: string | null;
  sendNow: boolean;
  approvedAt: string | null;
  approvedBy: "user" | "autopilot" | null;
  /** Picked by autopilot for a look by the user. */
  sample: boolean;
  holdReasons: HoldReason[];
  checks: CheckLine[];
  evidence: SentenceCheck[];
  sentAt: string | null;
  openedAt: string | null;
  openCount: number;
  repliedAt: string | null;
  spamScore: number;
  spamHits: string[];
  attachResume: boolean;
  error: string | null;
  createdAt: string;
  contact?: Contact | null;
  company?: Company | null;
}

/** The text of an email. When there's none to show, `textNote` says why. */
export interface EmailBody {
  body: string;
  textNote?: string | null;
}

/** One email with the reasons behind it. */
export interface MessageDetail {
  message: Message & EmailBody;
  /** The page made for this company, where it goes along as a PDF. */
  page: { id: string; headline: string } | null;
  contact: Contact | null;
  company: Company | null;
  job: { id: string; title: string; url: string; closedAt: string | null } | null;
  mailbox: { id: string; email: string; status: string } | null;
  earlier: (EmailBody & { id: string; subject: string; sentAt: string | null; step: number; kind: MessageKind })[];
  checks: CheckLine[];
  issues: GateIssue[];
}

/** The answer to an approval: the email, and until when it can be taken back. */
export interface Approved {
  message: Message;
  undoUntil: string | null;
  note: string | null;
}

/** Something to say yes to before an email leaves. */
export interface Doubt {
  code: string;
  message: string;
}

export interface Reply {
  id: string;
  messageId: string | null;
  applicationId: string | null;
  fromEmail: string;
  subject: string;
  /** What it comes down to. The text itself comes with `OpenedReply`. */
  preview: string;
  receivedAt: string;
  category: ReplyCategory;
  confidence: number;
  angry: boolean;
  suggestedReply: string | null;
  handled: boolean;
  original: { id: string; subject: string; sentAt: string | null } | null;
  contact: Contact | null;
  company: Company | null;
  /** What the user wrote back and that hasn't left yet. */
  answer: Pick<Message, "id" | "status" | "body" | "scheduledAt" | "holdReasons"> | null;
}

/** What they wrote, and the email it answers. */
export type OpenedReply = EmailBody & { original: EmailBody | null };

export interface Campaign {
  id: string;
  name: string;
  status: "draft" | "active" | "paused" | "completed";
  mode: "approval" | "autopilot";
  tone: string;
  filters: { query?: string; minScore?: number; remoteOnly?: boolean; companySizes?: string[]; sources?: string[]; jobIds?: string[] };
  sequence: { dayOffset: number; kind: string }[];
  sendWindow: { startHour: number; endHour: number; weekdaysOnly: boolean; preferredHour?: number };
  abTest: boolean;
  launchStatus: "idle" | "running" | "done" | "failed";
  launchProgress: { done: number; total: number; created: number; skipped: { company: string; reason: string }[]; now?: string; error?: string };
  createdAt: string;
  stats?: { total: number; sent: number; pending: number; scheduled: number; planned: number; replied: number; opened: number };
}

export interface Application {
  id: string;
  stage: Stage;
  source: string;
  roleTitle: string | null;
  appliedAt: string | null;
  createdAt: string;
  updatedAt: string;
  company: { id: string; name: string; domain: string | null };
  job: { id: string; title: string; url: string; closedAt: string | null } | null;
  contact: { id: string; name: string; title: string | null } | null;
}

export interface EmailAccount {
  id: string;
  /** "imap" = with an app password, on somebody's own computer. */
  provider: "gmail" | "outlook" | "imap" | "dev";
  server: { imap: { host: string } } | null;
  email: string;
  dailyLimit: number;
  warmupEnabled: boolean;
  warmupStartedAt: string | null;
  healthScore: number;
  status: "active" | "paused" | "error";
  lastError: string | null;
  /** Why sending stopped on its own. */
  pauseReason: string | null;
  cooldownUntil: string | null;
  lastSyncedAt: string | null;
  syncError: string | null;
  scopes: string | null;
  sentToday: number;
  todayLimit: number;
  warmupDay: number | null;
  /** Emails that wait for this mailbox. */
  waiting: number;
}

export interface Mailboxes {
  items: EmailAccount[];
  /** Which sign-ins work here. */
  oauth: { google: boolean; microsoft: boolean; dev: boolean };
  /** On a laptop: the sign-in keys the user made, and the address Google and Microsoft have to know. */
  ownKeys?: Record<"google" | "microsoft", { id: string | null; returnTo: string }>;
}

export interface Notification {
  id: string;
  type: string;
  title: string;
  body: string;
  link: string | null;
  read: boolean;
  createdAt: string;
}

export interface RateRow {
  key: string;
  sent: number;
  opens: number;
  replies: number;
  positive: number;
  openRate: number;
  replyRate: number;
}

export interface DashboardActivity {
  id: string;
  type: string;
  payload: Record<string, unknown>;
  createdAt: string;
  applicationId: string;
  roleTitle: string | null;
  companyId: string;
  company: string;
  contact: string | null;
}

export interface DashboardData {
  days: number;
  /** The newest draft that waits, and whether they ever approved an email. */
  firstEmail: { draftId: string | null; approved: boolean };
  overview: {
    sent: { value: number; previous: number };
    replies: { value: number; previous: number; needAction: number };
    matches: { value: number; today: number };
  };
  workload: { stage: string; count: number; companies: string[]; updatedAt: string | null }[];
  activeApplications: number;
  /** Counts the last 24 hours. `resetsInHours`: when the oldest of those emails stops counting. */
  capacity: { limit: number; sent: number; scheduled: number; free: number; mailboxes: number; resetsInHours: number | null; paused: boolean };
  performance: { overallReplyRate: number; companySize: RateRow[]; contactRole: RateRow[]; tone: RateRow[]; step: RateRow[] };
  activity: DashboardActivity[];
  upcoming: { id: string; kind: "interview" | "reminder" | "send"; title: string; at: string | null; applicationId: string | null }[];
  weekly: { goal: number; sent: number };
  recap: { sent: number; replies: number; positive: number; interviews: number; insight: string | null };
}

export interface SendingState {
  paused: boolean;
  platformOff: boolean;
  platformReason: string | null;
  autopilot: AutopilotStatus;
}

// ---------------------------------------------------------------- people you know
export interface Connection {
  id: string;
  name: string;
  company: string;
  position: string;
  linkedinUrl: string | null;
  email: string | null;
  source: "linkedin" | "alumni" | "manual";
}

export interface Intro {
  id: string;
  connectionId: string | null;
  connectorName: string;
  companyId: string;
  contactId: string | null;
  jobId: string | null;
  text: string;
  status: "draft" | "asked" | "agreed" | "declined";
  createdAt: string;
}

export interface Network {
  total: number;
  /** Companies with a matching job where the user knows somebody. */
  warm: { companyId: string; company: string; jobs: number; people: number }[];
}

// ---------------------------------------------------------------- pages made for one company
export interface ProofContent {
  headline: string;
  noticed: string;
  idea: string;
  steps: string[];
  project?: { name: string; description: string; technologies: string[]; url?: string };
  demoUrl?: string;
}

export interface ProofPage {
  id: string;
  companyId: string;
  slug: string;
  /** Null on a laptop: there the page goes along with the email as a PDF. */
  url: string | null;
  kind: "idea" | "fix" | "demo";
  content: ProofContent;
  published: boolean;
  views: number;
  updatedAt: string;
}

// ---------------------------------------------------------------- applying
export interface JobTailoredResume {
  content: TailoredResume;
  source: "ai" | "fallback";
  /** The profile or the job changed after this was made. */
  stale: boolean;
  updatedAt: string;
}

export interface ApplyKit {
  job: { id: string; title: string; company: string; companyId: string | null; url: string; closedAt: string | null };
  ghost: GhostCheck;
  onCompanyBoard: boolean;
  application: { id: string; stage: string; appliedAt: string | null } | null;
  tailored: { source: "ai" | "fallback"; stale: boolean; changes: number; updatedAt: string } | null;
  resumeFile: string | null;
  coverLetter: { id: string; text: string } | null;
  contact: Contact | null;
  message: Pick<Message, "id" | "status" | "toEmail" | "subject" | "sentAt" | "scheduledAt"> | null;
  connections: Connection[];
  fields: Record<string, string>;
}

export interface JobDetail {
  job: Job;
  match: Match | null;
  company: Company | null;
  contacts: Contact[];
  application: Application | null;
  ghost: GhostCheck;
  replyScore: ReplyScore | null;
  yearlyPay: { min: number | null; max: number | null; currency: string | null } | null;
  connections: Connection[];
  intros: Intro[];
  proof: ProofPage | null;
}
