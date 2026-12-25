import { sql } from "drizzle-orm";
import {
  boolean,
  doublePrecision,
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  real,
  text,
  timestamp,
  unique,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import type {
  CheckLine,
  CompanySize,
  EducationItem,
  ExperienceItem,
  GateCode,
  MessageKind,
  MessageStatus,
  PayPeriod,
  Plan,
  Preferences,
  Project,
  SentenceCheck,
  SequenceStep,
  TailoredResume,
} from "shared";
import { secretJson, secretText } from "./secret";

const id = () => uuid("id").primaryKey().defaultRandom();
const createdAt = () => timestamp("created_at", { withTimezone: true }).notNull().defaultNow();
const updatedAt = () => timestamp("updated_at", { withTimezone: true }).notNull().defaultNow();

// ---------- Organizations (college / placement cell plan) ----------
export const organizations = pgTable("organizations", {
  id: id(),
  name: text("name").notNull(),
  kind: text("kind").notNull().default("college"),
  seats: integer("seats").notNull().default(100),
  inviteCode: text("invite_code").notNull().unique(),
  /** Empty until we've checked it's a real college. Until then nobody gets the college plan through it. */
  approvedAt: timestamp("approved_at", { withTimezone: true }),
  requestedByUserId: uuid("requested_by_user_id"),
  createdAt: createdAt(),
});

// ---------- Users ----------
export const users = pgTable("users", {
  id: id(),
  email: text("email").notNull().unique(),
  passwordHash: text("password_hash").notNull(),
  name: text("name").notNull(),
  plan: text("plan").$type<Plan>().notNull().default("trial"),
  orgId: uuid("org_id").references(() => organizations.id, { onDelete: "set null" }),
  orgRole: text("org_role").$type<"admin" | "member">(),
  publicSlug: text("public_slug").unique(),
  phone: text("phone"),
  notificationPrefs: jsonb("notification_prefs").$type<{ push: boolean; whatsapp: boolean; email: boolean }>().notNull().default({ push: true, whatsapp: false, email: false }),
  pushSubscriptions: jsonb("push_subscriptions").$type<unknown[]>().notNull().default([]),
  sendingPaused: boolean("sending_paused").notNull().default(false),
  weeklyGoal: integer("weekly_goal").notNull().default(25),
  onboardedAt: timestamp("onboarded_at", { withTimezone: true }),
  /** Goes up on password change and "log out everywhere"; older sessions stop working. */
  sessionVersion: integer("session_version").notNull().default(1),
  emailVerifiedAt: timestamp("email_verified_at", { withTimezone: true }),
  googleSub: text("google_sub").unique(),
  totpSecret: text("totp_secret"), // encrypted
  totpEnabledAt: timestamp("totp_enabled_at", { withTimezone: true }),
  totpLastStep: integer("totp_last_step"), // a code works once
  backupCodes: jsonb("backup_codes").$type<string[]>().notNull().default([]), // hashed
  createdAt: createdAt(),
});

/** What Stripe says about somebody's Pro plan. Their card and address stay at Stripe. */
export const billing = pgTable("billing", {
  userId: uuid("user_id").primaryKey().references(() => users.id, { onDelete: "cascade" }),
  customerId: text("customer_id").notNull().unique(),
  subscriptionId: text("subscription_id"),
  /** Stripe's own word: active, past_due, canceled… Empty until they paid for the first time. */
  status: text("status"),
  /** Until when the last payment counts. */
  periodEnd: timestamp("period_end", { withTimezone: true }),
  /** They cancelled: Pro stays until then. */
  endsAt: timestamp("ends_at", { withTimezone: true }),
  /** Since when a payment has been failing. */
  pastDueSince: timestamp("past_due_since", { withTimezone: true }),
  /** When they last went to Stripe to pay, in case its message about it never arrives. */
  checkoutAt: timestamp("checkout_at", { withTimezone: true }),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

/** One-use links and codes (password reset, email confirmation, extension sign-in, opening Miso on a laptop). Only the hash is stored. */
export const authTokens = pgTable(
  "auth_tokens",
  {
    id: id(),
    userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    kind: text("kind").$type<"password_reset" | "verify_email" | "extension" | "two_step" | "open">().notNull(),
    tokenHash: text("token_hash").notNull().unique(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    usedAt: timestamp("used_at", { withTimezone: true }),
    createdAt: createdAt(),
  },
  (t) => [index("auth_tokens_user_idx").on(t.userId, t.kind)],
);

// ---------- Profile ----------
export const profiles = pgTable("profiles", {
  userId: uuid("user_id").primaryKey().references(() => users.id, { onDelete: "cascade" }),
  headline: text("headline"),
  summary: secretText("summary"),
  experienceLevel: text("experience_level").$type<"fresher" | "experienced">().notNull().default("fresher"),
  yearsExperience: real("years_experience").notNull().default(0),
  targetRoles: text("target_roles").array().notNull().default(sql`'{}'::text[]`),
  skills: text("skills").array().notNull().default(sql`'{}'::text[]`),
  projects: secretJson("projects").$type<Project[]>().notNull().default(sql`'[]'::jsonb`),
  experience: secretJson("experience").$type<ExperienceItem[]>().notNull().default(sql`'[]'::jsonb`),
  education: secretJson("education").$type<EducationItem[]>().notNull().default(sql`'[]'::jsonb`),
  links: jsonb("links").$type<{ github?: string; linkedin?: string; portfolio?: string }>().notNull().default({}),
  enrichment: secretJson("enrichment").$type<Record<string, unknown>>().notNull().default(sql`'{}'::jsonb`),
  preferences: jsonb("preferences").$type<Preferences>().notNull().default({ workModes: [], cities: [], companySizes: [], industries: [], employmentTypes: [] }),
  writingSample: secretText("writing_sample"),
  writingStyle: jsonb("writing_style").$type<Record<string, unknown>>(),
  resumeFileName: text("resume_file_name"),
  resumeUrl: text("resume_url"),
  college: text("college"),
  timezone: text("timezone").notNull().default("UTC"),
  /** When they can talk, in their own words. Emails never name a time that isn't in here. */
  availability: text("availability"),
  bookingUrl: text("booking_url"),
  publicVisible: boolean("public_visible").notNull().default(false),
  updatedAt: updatedAt(),
});

// ---------- Companies ----------
export const companies = pgTable(
  "companies",
  {
    id: id(),
    name: text("name").notNull(),
    domain: text("domain"),
    website: text("website"),
    description: text("description"),
    product: text("product"),
    techStack: text("tech_stack").array().notNull().default(sql`'{}'::text[]`),
    teamSize: integer("team_size"),
    size: text("size").$type<CompanySize>(),
    industry: text("industry"),
    location: text("location"),
    timezone: text("timezone"),
    fundingStage: text("funding_stage"),
    recentNews: jsonb("recent_news").$type<{ title: string; url?: string; date?: string }[]>().notNull().default([]),
    emailPattern: text("email_pattern"),
    emailPatternConfidence: real("email_pattern_confidence").notNull().default(0),
    mxOk: boolean("mx_ok"),
    catchAll: boolean("catch_all"),
    atsType: text("ats_type"),
    atsToken: text("ats_token"),
    careersUrl: text("careers_url"),
    researchedAt: timestamp("researched_at", { withTimezone: true }),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex("companies_domain_idx").on(t.domain), index("companies_name_idx").on(t.name)],
);

// ---------- Jobs ----------
export const jobs = pgTable(
  "jobs",
  {
    id: id(),
    source: text("source").notNull(),
    /** The posting's number at the source, like "gh:acme:123". One posting is one job for everybody. */
    externalId: text("external_id"),
    url: text("url").notNull(),
    title: text("title").notNull(),
    companyName: text("company_name").notNull(),
    companyId: uuid("company_id").references(() => companies.id, { onDelete: "set null" }),
    location: text("location"),
    remote: boolean("remote").notNull().default(false),
    workMode: text("work_mode"),
    employmentType: text("employment_type"),
    description: text("description").notNull().default(""),
    salaryMin: doublePrecision("salary_min"),
    salaryMax: doublePrecision("salary_max"),
    currency: text("currency"),
    salaryPeriod: text("salary_period").$type<PayPeriod>(),
    tags: text("tags").array().notNull().default(sql`'{}'::text[]`),
    postedAt: timestamp("posted_at", { withTimezone: true }),
    /** Company, title and place, the same on every site. When two postings share all three, the second one's goes on after a "#". */
    dedupeKey: text("dedupe_key").notNull(),
    sources: jsonb("sources").$type<{ source: string; url: string }[]>().notNull().default([]),
    /** Whoever typed it in or captured it, and the only one who sees it. Empty = we read it at the source ourselves, and it's the same for everybody. */
    addedByUserId: uuid("added_by_user_id").references(() => users.id, { onDelete: "cascade" }),
    scamScore: integer("scam_score").notNull().default(0),
    scamReasons: jsonb("scam_reasons").$type<string[]>().notNull().default([]),
    isHiringPost: boolean("is_hiring_post").notNull().default(false),
    lastSeenAt: timestamp("last_seen_at", { withTimezone: true }).notNull().defaultNow(),
    /** Last time we asked the source if it's still open. */
    checkedAt: timestamp("checked_at", { withTimezone: true }),
    /** Last time the source said yes. Older than checkedAt when their site didn't answer. */
    openAt: timestamp("open_at", { withTimezone: true }),
    closedAt: timestamp("closed_at", { withTimezone: true }),
    repostCount: integer("repost_count").notNull().default(0),
    createdAt: createdAt(),
  },
  (t) => [
    uniqueIndex("jobs_dedupe_idx").on(t.dedupeKey).where(sql`${t.addedByUserId} is null`),
    uniqueIndex("jobs_own_dedupe_idx").on(t.dedupeKey, t.addedByUserId),
    uniqueIndex("jobs_number_idx").on(sql`lower(${t.externalId})`).where(sql`${t.addedByUserId} is null`),
    // What a posting is recognised by, whoever added the job
    index("jobs_external_idx").on(sql`lower(${t.externalId})`),
    index("jobs_key_idx").on(sql`split_part(${t.dedupeKey}, '#', 1)`),
    // Without fastupdate a new link is found as fast as an old one, not only after the next vacuum
    index("jobs_sources_idx").using("gin", t.sources.op("jsonb_path_ops")).with({ fastupdate: false }),
    index("jobs_created_idx").on(t.createdAt),
    index("jobs_company_idx").on(t.companyId),
    index("jobs_open_idx").on(t.closedAt, t.checkedAt),
  ],
);

export const jobMatches = pgTable(
  "job_matches",
  {
    userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    jobId: uuid("job_id").notNull().references(() => jobs.id, { onDelete: "cascade" }),
    score: integer("score").notNull(),
    reasons: jsonb("reasons").$type<string[]>().notNull().default([]),
    /** Those of the reasons that speak against it. */
    concerns: jsonb("concerns").$type<string[]>().notNull().default([]),
    matchedSkills: text("matched_skills").array().notNull().default(sql`'{}'::text[]`),
    missingSkills: text("missing_skills").array().notNull().default(sql`'{}'::text[]`),
    /** The AI's own score and reasons, kept apart so asking twice doesn't push the score around. */
    aiScore: integer("ai_score"),
    aiReasons: jsonb("ai_reasons").$type<string[]>().notNull().default([]),
    eligible: boolean("eligible").notNull().default(true),
    ineligibleReason: text("ineligible_reason"),
    /** Something to check before applying that doesn't rule them out, like an office in another country. */
    headsUp: text("heads_up"),
    status: text("status").$type<"new" | "saved" | "dismissed" | "applied">().notNull().default("new"),
    /** Other pages where this user came across the job, so the extension knows it there too. */
    ownUrls: text("own_urls").array().notNull().default(sql`'{}'::text[]`),
    createdAt: createdAt(),
  },
  (t) => [primaryKey({ columns: [t.userId, t.jobId] }), index("job_matches_score_idx").on(t.userId, t.score)],
);

export const fundingEvents = pgTable(
  "funding_events",
  {
    id: id(),
    companyName: text("company_name").notNull(),
    companyId: uuid("company_id").references(() => companies.id, { onDelete: "set null" }),
    amount: text("amount"),
    round: text("round"),
    title: text("title").notNull(),
    url: text("url").notNull(),
    announcedAt: timestamp("announced_at", { withTimezone: true }),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex("funding_url_idx").on(t.url)],
);

// ---------- Contacts ----------
export const contacts = pgTable(
  "contacts",
  {
    id: id(),
    companyId: uuid("company_id").notNull().references(() => companies.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    title: text("title"),
    role: text("role").notNull().default("other"),
    email: text("email"),
    emailConfidence: integer("email_confidence").notNull().default(0),
    emailStatus: text("email_status").notNull().default("unknown"),
    emailCandidates: jsonb("email_candidates").$type<{ email: string; confidence: number; status?: string }[]>().notNull().default([]),
    verifiedAt: timestamp("verified_at", { withTimezone: true }),
    /** smtp = the mail server confirmed it · published = on the company's site or job post · api = people database · reply = they wrote from it or a colleague gave it · user = typed in · guess = built from the usual pattern */
    emailSource: text("email_source").$type<"smtp" | "published" | "api" | "reply" | "user" | "guess">().notNull().default("guess"),
    leftAt: timestamp("left_at", { withTimezone: true }),
    linkedinUrl: text("linkedin_url"),
    twitterUrl: text("twitter_url"),
    githubUrl: text("github_url"),
    college: text("college"),
    timezone: text("timezone"),
    recentPosts: jsonb("recent_posts").$type<{ title: string; url?: string; date?: string; source: string }[]>().notNull().default([]),
    source: text("source").notNull().default("manual"),
    createdByUserId: uuid("created_by_user_id").references(() => users.id, { onDelete: "set null" }),
    /** Set when one user typed this person in: only they see it, and nobody else's contacts change. */
    ownerUserId: uuid("owner_user_id").references(() => users.id, { onDelete: "cascade" }),
    createdAt: createdAt(),
  },
  (t) => [index("contacts_company_idx").on(t.companyId), uniqueIndex("contacts_company_name_idx").on(t.companyId, t.name).where(sql`${t.ownerUserId} is null`), uniqueIndex("contacts_own_name_idx").on(t.companyId, t.ownerUserId, t.name).where(sql`${t.ownerUserId} is not null`)],
);

// ---------- Email accounts ----------
/** Where a mailbox without a Google or Microsoft sign-in is read (IMAP) and sent from (SMTP). */
export interface MailServer {
  user: string;
  /** A few servers want another name for reading than for sending. */
  imap: { host: string; port: number; user?: string };
  smtp: { host: string; port: number };
  /** Do emails turn up in the Sent folder by themselves? Miso finds out with each one it sends. */
  keepsCopy?: boolean;
}

export const emailAccounts = pgTable(
  "email_accounts",
  {
    id: id(),
    userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    /** "imap" = with a password made for Miso, on somebody's own computer. */
    provider: text("provider").$type<"gmail" | "outlook" | "imap" | "dev">().notNull(),
    email: text("email").notNull(),
    server: jsonb("server").$type<MailServer>(),
    /** Encrypted. For "imap" it's the password. */
    accessToken: text("access_token"),
    refreshToken: text("refresh_token"),
    tokenExpiresAt: timestamp("token_expires_at", { withTimezone: true }),
    dailyLimit: integer("daily_limit").notNull().default(40),
    warmupEnabled: boolean("warmup_enabled").notNull().default(true),
    warmupStartedAt: timestamp("warmup_started_at", { withTimezone: true }).defaultNow(),
    healthScore: integer("health_score").notNull().default(100),
    status: text("status").$type<"active" | "paused" | "error">().notNull().default("active"),
    lastError: text("last_error"),
    /** Why sending stopped on its own (bounces, complaints); cleared when the user resumes. */
    pauseReason: text("pause_reason"),
    resumedAt: timestamp("resumed_at", { withTimezone: true }),
    /** The provider asked us to slow down. */
    cooldownUntil: timestamp("cooldown_until", { withTimezone: true }),
    cooldownCount: integer("cooldown_count").notNull().default(0),
    /** Earliest time for the next automatic email (random gap after the last one). */
    nextSendAt: timestamp("next_send_at", { withTimezone: true }),
    syncCursor: text("sync_cursor"), // Gmail: its historyId, always a number. "imap": a place in every folder, as JSON
    subscriptionId: text("subscription_id"), // Microsoft Graph subscription
    subscriptionExpiresAt: timestamp("subscription_expires_at", { withTimezone: true }),
    lastSyncedAt: timestamp("last_synced_at", { withTimezone: true }),
    syncError: text("sync_error"),
    scopes: text("scopes"),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex("email_accounts_user_email_idx").on(t.userId, t.provider, t.email), index("email_accounts_subscription_idx").on(t.subscriptionId), index("email_accounts_email_idx").on(t.email)],
);

// ---------- Campaigns ----------
export const campaigns = pgTable("campaigns", {
  id: id(),
  userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  name: text("name").notNull(),
  status: text("status").$type<"draft" | "active" | "paused" | "completed">().notNull().default("draft"),
  mode: text("mode").$type<"approval" | "autopilot">().notNull().default("approval"),
  tone: text("tone").notNull().default("casual"),
  filters: jsonb("filters").$type<{ query?: string; minScore?: number; roles?: string[]; companySizes?: string[]; sources?: string[]; remoteOnly?: boolean; jobIds?: string[] }>().notNull().default({}),
  sequence: jsonb("sequence").$type<SequenceStep[]>().notNull(),
  sendWindow: jsonb("send_window").$type<{ startHour: number; endHour: number; weekdaysOnly: boolean; preferredHour?: number }>().notNull(),
  abTest: boolean("ab_test").notNull().default(false),
  emailAccountId: uuid("email_account_id").references(() => emailAccounts.id, { onDelete: "set null" }),
  includeResume: boolean("include_resume").notNull().default(true),
  launchStatus: text("launch_status").$type<"idle" | "running" | "done" | "failed">().notNull().default("idle"),
  launchProgress: jsonb("launch_progress").$type<LaunchProgress>().notNull().default({ done: 0, total: 0, created: 0, skipped: [] }),
  launchHeartbeatAt: timestamp("launch_heartbeat_at", { withTimezone: true }),
  launchedAt: timestamp("launched_at", { withTimezone: true }),
  createdAt: createdAt(),
});

export interface LaunchProgress {
  done: number;
  total: number;
  created: number;
  skipped: { company: string; reason: string }[];
  now?: string; // company being worked on
  error?: string;
  options?: { maxCompanies?: number; findMissingContacts?: boolean };
  restarts?: number;
}

// ---------- Applications (CRM) ----------
export const applications = pgTable(
  "applications",
  {
    id: id(),
    userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    companyId: uuid("company_id").notNull().references(() => companies.id, { onDelete: "cascade" }),
    jobId: uuid("job_id").references(() => jobs.id, { onDelete: "set null" }),
    contactId: uuid("contact_id").references(() => contacts.id, { onDelete: "set null" }),
    campaignId: uuid("campaign_id").references(() => campaigns.id, { onDelete: "set null" }),
    stage: text("stage").$type<"found" | "emailed" | "replied" | "interview" | "offer" | "rejected">().notNull().default("found"),
    source: text("source").$type<"auto" | "manual">().notNull().default("auto"),
    roleTitle: text("role_title"),
    appliedVia: text("applied_via"),
    /** The user told us they sent the company's own form. Emails say "I applied" only when this is set. */
    appliedAt: timestamp("applied_at", { withTimezone: true }),
    position: integer("position").notNull().default(0),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index("applications_user_idx").on(t.userId, t.stage), index("applications_company_idx").on(t.companyId), unique("applications_one_per_role").on(t.userId, t.companyId, t.jobId, t.roleTitle).nullsNotDistinct()],
);

export const applicationEvents = pgTable(
  "application_events",
  {
    id: id(),
    applicationId: uuid("application_id").notNull().references(() => applications.id, { onDelete: "cascade" }),
    type: text("type").notNull(), // stage_changed | note | email_sent | reply | reminder | interview_scheduled | manual_apply
    payload: jsonb("payload").$type<Record<string, unknown>>().notNull().default({}),
    createdAt: createdAt(),
  },
  (t) => [index("application_events_app_idx").on(t.applicationId, t.createdAt)],
);

export const reminders = pgTable("reminders", {
  id: id(),
  userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  applicationId: uuid("application_id").references(() => applications.id, { onDelete: "cascade" }),
  /** "interview" ones are replaced when the interview moves. */
  kind: text("kind").$type<"custom" | "interview">().notNull().default("custom"),
  text: text("text").notNull(),
  dueAt: timestamp("due_at", { withTimezone: true }).notNull(),
  done: boolean("done").notNull().default(false),
  notifiedAt: timestamp("notified_at", { withTimezone: true }),
  createdAt: createdAt(),
});

// ---------- Messages (outbound emails) ----------
export const messages = pgTable(
  "messages",
  {
    id: id(),
    userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    /** Emails outlive the application: who was written to must stay known, or somebody gets a "first" email twice. */
    applicationId: uuid("application_id").references(() => applications.id, { onDelete: "set null" }),
    campaignId: uuid("campaign_id").references(() => campaigns.id, { onDelete: "set null" }),
    contactId: uuid("contact_id").references(() => contacts.id, { onDelete: "set null" }),
    emailAccountId: uuid("email_account_id").references(() => emailAccounts.id, { onDelete: "set null" }),
    toEmail: text("to_email").notNull(),
    step: integer("step").notNull().default(0),
    subject: text("subject").notNull(),
    /** Empty once `textGoneAt` is set: online, texts don't stay here for long (services/texts.ts). */
    body: secretText("body").notNull(),
    textGoneAt: timestamp("text_gone_at", { withTimezone: true }),
    subjectVariants: jsonb("subject_variants").$type<string[]>().notNull().default([]),
    variant: text("variant"),
    tone: text("tone").notNull().default("casual"),
    templateKey: text("template_key").notNull().default("ai"),
    status: text("status").$type<MessageStatus>().notNull().default("draft"),
    /** cold = first email · followup = automatic nudge · reply = the user's own answer */
    kind: text("kind").$type<MessageKind>().notNull().default("cold"),
    /** The email this one follows up on. */
    parentId: uuid("parent_id"),
    textBy: text("text_by").$type<"ai" | "template" | "user">().notNull().default("ai"),
    scheduledAt: timestamp("scheduled_at", { withTimezone: true }),
    sendNow: boolean("send_now").notNull().default(false),
    approvedAt: timestamp("approved_at", { withTimezone: true }),
    approvedBy: text("approved_by").$type<"user" | "autopilot">(),
    /** The user changed the text before approving it. */
    edited: boolean("edited").notNull().default(false),
    /** An autopilot email picked for a look by the user. */
    sample: boolean("sample").notNull().default(false),
    /** Doubts the user answered with "send anyway", for this exact text. */
    confirmed: jsonb("confirmed").$type<GateCode[]>().notNull().default([]),
    holdReasons: jsonb("hold_reasons").$type<HoldReason[]>().notNull().default([]),
    /** The checks as they stood when the email left. */
    checks: jsonb("checks").$type<CheckLine[]>().notNull().default([]),
    /** Every sentence with the resume line or page that backs it. */
    evidence: secretJson("evidence").$type<SentenceCheck[]>().notNull().default(sql`'[]'::jsonb`),
    /** Set just before handing the email to the provider; cleared up by the next run if we never hear back. */
    claimedAt: timestamp("claimed_at", { withTimezone: true }),
    attempts: integer("attempts").notNull().default(0),
    providerDraftId: text("provider_draft_id"),
    sentAt: timestamp("sent_at", { withTimezone: true }),
    providerMessageId: text("provider_message_id"),
    providerThreadId: text("provider_thread_id"),
    rfcMessageId: text("rfc_message_id"),
    trackingId: text("tracking_id").notNull().unique(),
    openedAt: timestamp("opened_at", { withTimezone: true }),
    openCount: integer("open_count").notNull().default(0),
    clickedAt: timestamp("clicked_at", { withTimezone: true }),
    repliedAt: timestamp("replied_at", { withTimezone: true }),
    spamScore: integer("spam_score").notNull().default(0),
    spamHits: jsonb("spam_hits").$type<string[]>().notNull().default([]),
    attachResume: boolean("attach_resume").notNull().default(false),
    /** The page the user made for this company goes along as a PDF. Only on a laptop, where it has no web address. */
    attachProof: boolean("attach_proof").notNull().default(false),
    /** The page this email links to, so we still know it when the text is gone. */
    proofSlug: text("proof_slug"),
    error: text("error"),
    createdAt: createdAt(),
  },
  (t) => [
    index("messages_due_idx").on(t.status, t.scheduledAt),
    index("messages_user_idx").on(t.userId, t.createdAt),
    index("messages_thread_idx").on(t.providerThreadId),
    index("messages_to_idx").on(t.toEmail, t.sentAt),
    index("messages_app_idx").on(t.applicationId),
    index("messages_account_idx").on(t.emailAccountId, t.sentAt),
    // One live follow-up per email, whatever crashes or runs twice
    uniqueIndex("messages_one_followup_idx").on(t.parentId).where(sql`${t.kind} = 'followup' and ${t.status} <> 'cancelled'`),
  ],
);

export interface HoldReason {
  code: GateCode | "no_mailbox" | "unconfirmed_send" | "send_failed" | "write_failed";
  message: string;
  /** True when "send anyway" is allowed. */
  canConfirm: boolean;
}

export const replies = pgTable(
  "replies",
  {
    id: id(),
    userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    messageId: uuid("message_id").references(() => messages.id, { onDelete: "set null" }),
    applicationId: uuid("application_id").references(() => applications.id, { onDelete: "set null" }),
    fromEmail: text("from_email").notNull(),
    subject: text("subject").notNull().default(""),
    body: secretText("body").notNull(),
    textGoneAt: timestamp("text_gone_at", { withTimezone: true }),
    /** When the user first had it on their screen. */
    readAt: timestamp("read_at", { withTimezone: true }),
    receivedAt: timestamp("received_at", { withTimezone: true }).notNull().defaultNow(),
    category: text("category").notNull().default("other"),
    confidence: real("confidence").notNull().default(0),
    summary: secretText("summary"),
    /** They were upset (called it spam, threatened to report). */
    angry: boolean("angry").notNull().default(false),
    suggestedReply: secretText("suggested_reply"),
    emailAccountId: uuid("email_account_id").references(() => emailAccounts.id, { onDelete: "set null" }),
    providerMessageId: text("provider_message_id"),
    rfcMessageId: text("rfc_message_id"),
    handled: boolean("handled").notNull().default(false),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex("replies_account_provider_idx").on(t.emailAccountId, t.providerMessageId), index("replies_user_idx").on(t.userId, t.receivedAt), index("replies_app_idx").on(t.applicationId)],
);

// ---------- Other generated content ----------
export const outreachDrafts = pgTable("outreach_drafts", {
  id: id(),
  userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  applicationId: uuid("application_id").references(() => applications.id, { onDelete: "cascade" }),
  contactId: uuid("contact_id").references(() => contacts.id, { onDelete: "set null" }),
  kind: text("kind").$type<"linkedin_note" | "linkedin_dm" | "cover_letter">().notNull(),
  content: secretText("content").notNull(),
  createdAt: createdAt(),
});

export const prepPacks = pgTable("prep_packs", {
  id: id(),
  userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  applicationId: uuid("application_id").notNull().references(() => applications.id, { onDelete: "cascade" }),
  content: secretJson("content").$type<PrepPackContent>().notNull(),
  createdAt: createdAt(),
});

export interface PrepPackContent {
  companyBrief: string;
  likelyQuestions: { question: string; why: string; category: "technical" | "behavioral" | "company" }[];
  yourStories: { prompt: string; story: string; project?: string }[];
  questionsToAsk: string[];
  negotiation: string[];
  checklist: string[];
}

export const notifications = pgTable(
  "notifications",
  {
    id: id(),
    userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    type: text("type").notNull(),
    title: text("title").notNull(),
    body: secretText("body").notNull().default(sql`''`),
    link: text("link"),
    read: boolean("read").notNull().default(false),
    channels: text("channels").array().notNull().default(sql`'{}'::text[]`),
    createdAt: createdAt(),
  },
  (t) => [index("notifications_user_idx").on(t.userId, t.createdAt)],
);

// ---------- Warm introductions ----------
export const connections = pgTable(
  "connections",
  {
    id: id(),
    userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    company: text("company").notNull().default(""),
    companyKey: text("company_key").notNull().default(""),
    position: text("position").notNull().default(""),
    linkedinUrl: text("linkedin_url"),
    email: text("email"),
    connectedOn: text("connected_on"),
    source: text("source").$type<"linkedin" | "alumni" | "manual">().notNull().default("linkedin"),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex("connections_person_idx").on(t.userId, t.name, t.companyKey), index("connections_company_idx").on(t.userId, t.companyKey)],
);

export const introRequests = pgTable(
  "intro_requests",
  {
    id: id(),
    userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    connectionId: uuid("connection_id").references(() => connections.id, { onDelete: "set null" }),
    connectorName: text("connector_name").notNull(),
    companyId: uuid("company_id").notNull().references(() => companies.id, { onDelete: "cascade" }),
    contactId: uuid("contact_id").references(() => contacts.id, { onDelete: "set null" }),
    jobId: uuid("job_id").references(() => jobs.id, { onDelete: "set null" }),
    text: text("text").notNull(),
    /** agreed = they said yes, so emails may name them */
    status: text("status").$type<"draft" | "asked" | "agreed" | "declined">().notNull().default("draft"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index("intro_requests_user_idx").on(t.userId, t.companyId)],
);

// ---------- Tailored resumes ----------
export const tailoredResumes = pgTable(
  "tailored_resumes",
  {
    id: id(),
    userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    jobId: uuid("job_id").notNull().references(() => jobs.id, { onDelete: "cascade" }),
    content: secretJson("content").$type<TailoredResume>().notNull(),
    source: text("source").$type<"ai" | "fallback">().notNull().default("fallback"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [uniqueIndex("tailored_resumes_job_idx").on(t.userId, t.jobId)],
);

// ---------- A page made for one company ----------
export interface ProofContent {
  headline: string;
  noticed: string; // what the user saw on their product, site or job post
  idea: string;
  steps: string[];
  project?: { name: string; description: string; technologies: string[]; url?: string };
  demoUrl?: string;
}
export const proofPages = pgTable(
  "proof_pages",
  {
    id: id(),
    userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    companyId: uuid("company_id").notNull().references(() => companies.id, { onDelete: "cascade" }),
    jobId: uuid("job_id").references(() => jobs.id, { onDelete: "set null" }),
    slug: text("slug").notNull().unique(),
    kind: text("kind").$type<"idea" | "fix" | "demo">().notNull().default("idea"),
    content: jsonb("content").$type<ProofContent>().notNull(),
    published: boolean("published").notNull().default(false),
    views: integer("views").notNull().default(0),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [uniqueIndex("proof_pages_company_idx").on(t.userId, t.companyId)],
);

/** Never email these. scope "platform" = the person asked to be left alone, so no Miso user may write to them. */
export const suppressions = pgTable(
  "suppressions",
  {
    id: id(),
    userId: uuid("user_id").references(() => users.id, { onDelete: "set null" }),
    email: text("email").notNull(),
    reason: text("reason").$type<"bounce" | "unsubscribe" | "complaint" | "manual">().notNull(),
    scope: text("scope").$type<"user" | "platform">().notNull().default("user"),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex("suppressions_email_idx").on(t.email, t.userId)],
);

export const deliverabilityChecks = pgTable("deliverability_checks", {
  id: id(),
  emailAccountId: uuid("email_account_id").notNull().references(() => emailAccounts.id, { onDelete: "cascade" }),
  domain: text("domain").notNull(),
  result: jsonb("result").$type<Record<string, unknown>>().notNull(),
  score: integer("score").notNull(),
  createdAt: createdAt(),
});

export const placementTests = pgTable("placement_tests", {
  id: id(),
  emailAccountId: uuid("email_account_id").notNull().references(() => emailAccounts.id, { onDelete: "cascade" }),
  seedEmail: text("seed_email").notNull(),
  token: text("token").notNull(),
  result: text("result").$type<"pending" | "inbox" | "spam" | "missing">().notNull().default("pending"),
  createdAt: createdAt(),
  checkedAt: timestamp("checked_at", { withTimezone: true }),
});

export const usageCounters = pgTable(
  "usage_counters",
  {
    userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    period: text("period").notNull(), // YYYY-MM-DD, YYYY-MM or "ever"
    metric: text("metric").notNull(), // sends, ai_drafts and the others in services/usage.ts
    count: integer("count").notNull().default(0),
  },
  (t) => [primaryKey({ columns: [t.userId, t.period, t.metric] })],
);

export const oauthStates = pgTable("oauth_states", {
  state: text("state").primaryKey(),
  userId: uuid("user_id").references(() => users.id, { onDelete: "cascade" }), // empty when signing in with Google
  provider: text("provider").notNull(),
  purpose: text("purpose").$type<"mailbox" | "login">().notNull().default("mailbox"),
  codeVerifier: text("code_verifier"), // encrypted
  /** Kept (encrypted) until the same signed-in user confirms, so nobody can link a stranger's mailbox. */
  code: text("code"),
  createdAt: createdAt(),
});

// ---------- Platform ----------
/** Small settings that every process reads: the sending off switch, the worker's heartbeat. */
export const platformSettings = pgTable("platform_settings", {
  key: text("key").primaryKey(),
  value: jsonb("value").$type<Record<string, unknown>>().notNull().default({}),
  updatedAt: updatedAt(),
});

/** What AI calls cost, per day and per user ("system" for background work). */
export const aiUsage = pgTable(
  "ai_usage",
  {
    day: text("day").notNull(), // YYYY-MM-DD
    scope: text("scope").notNull(), // user id or "system"
    calls: integer("calls").notNull().default(0),
    inputTokens: integer("input_tokens").notNull().default(0),
    outputTokens: integer("output_tokens").notNull().default(0),
    costMicros: doublePrecision("cost_micros").notNull().default(0), // millionths of a dollar
  },
  (t) => [primaryKey({ columns: [t.day, t.scope] })],
);

/** Request counters shared by every API process. */
export const rateLimits = pgTable("rate_limits", {
  key: text("key").primaryKey(),
  count: integer("count").notNull().default(0),
  resetAt: timestamp("reset_at", { withTimezone: true }).notNull(),
});
