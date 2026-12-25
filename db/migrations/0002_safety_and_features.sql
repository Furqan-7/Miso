CREATE TABLE "ai_usage" (
	"day" text NOT NULL,
	"scope" text NOT NULL,
	"calls" integer DEFAULT 0 NOT NULL,
	"input_tokens" integer DEFAULT 0 NOT NULL,
	"output_tokens" integer DEFAULT 0 NOT NULL,
	"cost_micros" double precision DEFAULT 0 NOT NULL,
	CONSTRAINT "ai_usage_day_scope_pk" PRIMARY KEY("day","scope")
);
--> statement-breakpoint
CREATE TABLE "auth_tokens" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"token_hash" text NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"used_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "auth_tokens_token_hash_unique" UNIQUE("token_hash")
);
--> statement-breakpoint
CREATE TABLE "connections" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"name" text NOT NULL,
	"company" text DEFAULT '' NOT NULL,
	"company_key" text DEFAULT '' NOT NULL,
	"position" text DEFAULT '' NOT NULL,
	"linkedin_url" text,
	"email" text,
	"connected_on" text,
	"source" text DEFAULT 'linkedin' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "intro_requests" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"connection_id" uuid,
	"connector_name" text NOT NULL,
	"company_id" uuid NOT NULL,
	"contact_id" uuid,
	"job_id" uuid,
	"text" text NOT NULL,
	"status" text DEFAULT 'draft' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "platform_settings" (
	"key" text PRIMARY KEY NOT NULL,
	"value" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "proof_pages" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"company_id" uuid NOT NULL,
	"job_id" uuid,
	"slug" text NOT NULL,
	"kind" text DEFAULT 'idea' NOT NULL,
	"content" jsonb NOT NULL,
	"published" boolean DEFAULT false NOT NULL,
	"views" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "proof_pages_slug_unique" UNIQUE("slug")
);
--> statement-breakpoint
CREATE TABLE "rate_limits" (
	"key" text PRIMARY KEY NOT NULL,
	"count" integer DEFAULT 0 NOT NULL,
	"reset_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
CREATE TABLE "tailored_resumes" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"job_id" uuid NOT NULL,
	"content" jsonb NOT NULL,
	"source" text DEFAULT 'fallback' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "suppressions" DROP CONSTRAINT "suppressions_user_id_users_id_fk";
--> statement-breakpoint
DROP INDEX "replies_provider_idx";--> statement-breakpoint
DROP INDEX "contacts_company_name_idx";--> statement-breakpoint
ALTER TABLE "oauth_states" ALTER COLUMN "user_id" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "applications" ADD COLUMN "applied_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "campaigns" ADD COLUMN "launch_status" text DEFAULT 'idle' NOT NULL;--> statement-breakpoint
ALTER TABLE "campaigns" ADD COLUMN "launch_progress" jsonb DEFAULT '{"done":0,"total":0,"created":0,"skipped":[]}'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "campaigns" ADD COLUMN "launch_heartbeat_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "campaigns" ADD COLUMN "launched_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "companies" ADD COLUMN "careers_url" text;--> statement-breakpoint
ALTER TABLE "contacts" ADD COLUMN "email_source" text DEFAULT 'guess' NOT NULL;--> statement-breakpoint
ALTER TABLE "contacts" ADD COLUMN "left_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "contacts" ADD COLUMN "owner_user_id" uuid;--> statement-breakpoint
ALTER TABLE "email_accounts" ADD COLUMN "pause_reason" text;--> statement-breakpoint
ALTER TABLE "email_accounts" ADD COLUMN "resumed_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "email_accounts" ADD COLUMN "cooldown_until" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "email_accounts" ADD COLUMN "cooldown_count" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "email_accounts" ADD COLUMN "next_send_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "email_accounts" ADD COLUMN "subscription_id" text;--> statement-breakpoint
ALTER TABLE "email_accounts" ADD COLUMN "last_synced_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "email_accounts" ADD COLUMN "sync_error" text;--> statement-breakpoint
ALTER TABLE "email_accounts" ADD COLUMN "scopes" text;--> statement-breakpoint
ALTER TABLE "job_matches" ADD COLUMN "ai_score" integer;--> statement-breakpoint
ALTER TABLE "job_matches" ADD COLUMN "ai_reasons" jsonb DEFAULT '[]'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "job_matches" ADD COLUMN "eligible" boolean DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE "job_matches" ADD COLUMN "ineligible_reason" text;--> statement-breakpoint
ALTER TABLE "jobs" ADD COLUMN "salary_period" text;--> statement-breakpoint
ALTER TABLE "jobs" ADD COLUMN "last_seen_at" timestamp with time zone DEFAULT now() NOT NULL;--> statement-breakpoint
ALTER TABLE "jobs" ADD COLUMN "checked_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "jobs" ADD COLUMN "closed_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "jobs" ADD COLUMN "repost_count" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "messages" ADD COLUMN "kind" text DEFAULT 'cold' NOT NULL;--> statement-breakpoint
ALTER TABLE "messages" ADD COLUMN "parent_id" uuid;--> statement-breakpoint
ALTER TABLE "messages" ADD COLUMN "text_by" text DEFAULT 'ai' NOT NULL;--> statement-breakpoint
ALTER TABLE "messages" ADD COLUMN "send_now" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "messages" ADD COLUMN "approved_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "messages" ADD COLUMN "approved_by" text;--> statement-breakpoint
ALTER TABLE "messages" ADD COLUMN "edited" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "messages" ADD COLUMN "sample" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "messages" ADD COLUMN "confirmed" jsonb DEFAULT '[]'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "messages" ADD COLUMN "hold_reasons" jsonb DEFAULT '[]'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "messages" ADD COLUMN "checks" jsonb DEFAULT '[]'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "messages" ADD COLUMN "evidence" jsonb DEFAULT '[]'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "messages" ADD COLUMN "claimed_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "messages" ADD COLUMN "attempts" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "messages" ADD COLUMN "provider_draft_id" text;--> statement-breakpoint
ALTER TABLE "oauth_states" ADD COLUMN "purpose" text DEFAULT 'mailbox' NOT NULL;--> statement-breakpoint
ALTER TABLE "oauth_states" ADD COLUMN "code_verifier" text;--> statement-breakpoint
ALTER TABLE "oauth_states" ADD COLUMN "code" text;--> statement-breakpoint
ALTER TABLE "organizations" ADD COLUMN "approved_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "organizations" ADD COLUMN "requested_by_user_id" uuid;--> statement-breakpoint
ALTER TABLE "profiles" ADD COLUMN "availability" text;--> statement-breakpoint
ALTER TABLE "profiles" ADD COLUMN "booking_url" text;--> statement-breakpoint
ALTER TABLE "reminders" ADD COLUMN "kind" text DEFAULT 'custom' NOT NULL;--> statement-breakpoint
ALTER TABLE "replies" ADD COLUMN "summary" text;--> statement-breakpoint
ALTER TABLE "replies" ADD COLUMN "angry" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "replies" ADD COLUMN "email_account_id" uuid;--> statement-breakpoint
ALTER TABLE "replies" ADD COLUMN "rfc_message_id" text;--> statement-breakpoint
ALTER TABLE "suppressions" ADD COLUMN "scope" text DEFAULT 'user' NOT NULL;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "session_version" integer DEFAULT 1 NOT NULL;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "email_verified_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "google_sub" text;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "totp_secret" text;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "totp_enabled_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "totp_last_step" integer;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "backup_codes" jsonb DEFAULT '[]'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "auth_tokens" ADD CONSTRAINT "auth_tokens_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "connections" ADD CONSTRAINT "connections_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "intro_requests" ADD CONSTRAINT "intro_requests_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "intro_requests" ADD CONSTRAINT "intro_requests_connection_id_connections_id_fk" FOREIGN KEY ("connection_id") REFERENCES "public"."connections"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "intro_requests" ADD CONSTRAINT "intro_requests_company_id_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "intro_requests" ADD CONSTRAINT "intro_requests_contact_id_contacts_id_fk" FOREIGN KEY ("contact_id") REFERENCES "public"."contacts"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "intro_requests" ADD CONSTRAINT "intro_requests_job_id_jobs_id_fk" FOREIGN KEY ("job_id") REFERENCES "public"."jobs"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "proof_pages" ADD CONSTRAINT "proof_pages_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "proof_pages" ADD CONSTRAINT "proof_pages_company_id_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "proof_pages" ADD CONSTRAINT "proof_pages_job_id_jobs_id_fk" FOREIGN KEY ("job_id") REFERENCES "public"."jobs"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tailored_resumes" ADD CONSTRAINT "tailored_resumes_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tailored_resumes" ADD CONSTRAINT "tailored_resumes_job_id_jobs_id_fk" FOREIGN KEY ("job_id") REFERENCES "public"."jobs"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
-- Bring existing rows in line with the new columns
UPDATE "messages" SET "kind" = CASE WHEN "template_key" = 'manual:response' THEN 'reply' WHEN "step" > 0 THEN 'followup' ELSE 'cold' END;--> statement-breakpoint
UPDATE "messages" SET "text_by" = CASE WHEN "template_key" LIKE 'fallback:%' THEN 'template' WHEN "template_key" LIKE 'manual%' THEN 'user' ELSE 'ai' END;--> statement-breakpoint
UPDATE "messages" m SET "approved_at" = coalesce(m."sent_at", m."created_at"), "approved_by" = CASE WHEN m."kind" <> 'reply' AND EXISTS (SELECT 1 FROM "campaigns" c WHERE c."id" = m."campaign_id" AND c."mode" = 'autopilot') THEN 'autopilot' ELSE 'user' END WHERE m."status" IN ('scheduled', 'sent', 'bounced', 'failed');--> statement-breakpoint
UPDATE "messages" SET "to_email" = lower("to_email") WHERE "to_email" <> lower("to_email");--> statement-breakpoint
UPDATE "contacts" SET "email" = lower("email") WHERE "email" <> lower("email");--> statement-breakpoint
UPDATE "contacts" SET "email_source" = CASE WHEN "source" IN ('apollo', 'hunter') THEN 'api' WHEN "email_status" = 'valid' AND "verified_at" IS NOT NULL THEN 'smtp' ELSE 'guess' END;--> statement-breakpoint
UPDATE "contacts" c SET "owner_user_id" = c."created_by_user_id" WHERE c."source" = 'manual' AND EXISTS (SELECT 1 FROM "users" u WHERE u."id" = c."created_by_user_id");--> statement-breakpoint
UPDATE "suppressions" SET "scope" = 'platform' WHERE "user_id" IS NULL OR "reason" IN ('unsubscribe', 'complaint');--> statement-breakpoint
UPDATE "organizations" SET "approved_at" = "created_at";--> statement-breakpoint
UPDATE "email_accounts" SET "sync_cursor" = NULL, "subscription_expires_at" = NULL WHERE "provider" = 'outlook';--> statement-breakpoint
UPDATE "email_accounts" SET "email" = lower("email") WHERE "email" <> lower("email");--> statement-breakpoint
UPDATE "replies" r SET "email_account_id" = m."email_account_id" FROM "messages" m WHERE m."id" = r."message_id";--> statement-breakpoint
-- One row per mailbox: keep the one connected last
CREATE TEMP TABLE "account_merge" ON COMMIT DROP AS SELECT "id", first_value("id") OVER (PARTITION BY "user_id", "provider", "email" ORDER BY ("status" = 'active') DESC, "created_at" DESC) AS "keep" FROM "email_accounts";--> statement-breakpoint
DELETE FROM "account_merge" WHERE "id" = "keep";--> statement-breakpoint
UPDATE "messages" t SET "email_account_id" = a."keep" FROM "account_merge" a WHERE t."email_account_id" = a."id";--> statement-breakpoint
UPDATE "replies" t SET "email_account_id" = a."keep" FROM "account_merge" a WHERE t."email_account_id" = a."id";--> statement-breakpoint
UPDATE "campaigns" t SET "email_account_id" = a."keep" FROM "account_merge" a WHERE t."email_account_id" = a."id";--> statement-breakpoint
UPDATE "deliverability_checks" t SET "email_account_id" = a."keep" FROM "account_merge" a WHERE t."email_account_id" = a."id";--> statement-breakpoint
UPDATE "placement_tests" t SET "email_account_id" = a."keep" FROM "account_merge" a WHERE t."email_account_id" = a."id";--> statement-breakpoint
DELETE FROM "email_accounts" t USING "account_merge" a WHERE t."id" = a."id";--> statement-breakpoint
-- One application per role: keep the one that got furthest
CREATE TEMP TABLE "application_merge" ON COMMIT DROP AS SELECT "id", first_value("id") OVER (PARTITION BY "user_id", "company_id", "job_id", "role_title" ORDER BY array_position(ARRAY['offer', 'interview', 'replied', 'rejected', 'emailed', 'found'], "stage"), "created_at") AS "keep" FROM "applications";--> statement-breakpoint
DELETE FROM "application_merge" WHERE "id" = "keep";--> statement-breakpoint
UPDATE "messages" t SET "application_id" = a."keep" FROM "application_merge" a WHERE t."application_id" = a."id";--> statement-breakpoint
UPDATE "replies" t SET "application_id" = a."keep" FROM "application_merge" a WHERE t."application_id" = a."id";--> statement-breakpoint
UPDATE "application_events" t SET "application_id" = a."keep" FROM "application_merge" a WHERE t."application_id" = a."id";--> statement-breakpoint
UPDATE "reminders" t SET "application_id" = a."keep" FROM "application_merge" a WHERE t."application_id" = a."id";--> statement-breakpoint
UPDATE "outreach_drafts" t SET "application_id" = a."keep" FROM "application_merge" a WHERE t."application_id" = a."id";--> statement-breakpoint
UPDATE "prep_packs" t SET "application_id" = a."keep" FROM "application_merge" a WHERE t."application_id" = a."id";--> statement-breakpoint
DELETE FROM "applications" t USING "application_merge" a WHERE t."id" = a."id";--> statement-breakpoint
-- Point each follow-up at the email it follows; if two were queued for one email, keep the earlier one
UPDATE "messages" m SET "parent_id" = (SELECT p."id" FROM "messages" p WHERE p."application_id" = m."application_id" AND p."to_email" = m."to_email" AND p."kind" <> 'reply' AND p."step" = m."step" - 1 AND p."status" IN ('sent', 'bounced') ORDER BY p."sent_at" DESC LIMIT 1) WHERE m."kind" = 'followup';--> statement-breakpoint
UPDATE "messages" m SET "status" = 'cancelled' WHERE m."kind" = 'followup' AND m."status" IN ('draft', 'pending_approval', 'scheduled') AND EXISTS (SELECT 1 FROM "messages" o WHERE o."parent_id" = m."parent_id" AND o."kind" = 'followup' AND o."id" <> m."id" AND (o."status" IN ('sent', 'bounced') OR (o."status" IN ('draft', 'pending_approval', 'scheduled') AND (o."created_at", o."id") < (m."created_at", m."id"))));--> statement-breakpoint
UPDATE "messages" m SET "parent_id" = NULL WHERE m."kind" = 'followup' AND m."status" <> 'cancelled' AND EXISTS (SELECT 1 FROM "messages" o WHERE o."parent_id" = m."parent_id" AND o."kind" = 'followup' AND o."status" <> 'cancelled' AND (o."created_at", o."id") < (m."created_at", m."id"));--> statement-breakpoint
CREATE INDEX "auth_tokens_user_idx" ON "auth_tokens" USING btree ("user_id","kind");--> statement-breakpoint
CREATE UNIQUE INDEX "connections_person_idx" ON "connections" USING btree ("user_id","name","company_key");--> statement-breakpoint
CREATE INDEX "connections_company_idx" ON "connections" USING btree ("user_id","company_key");--> statement-breakpoint
CREATE INDEX "intro_requests_user_idx" ON "intro_requests" USING btree ("user_id","company_id");--> statement-breakpoint
CREATE UNIQUE INDEX "proof_pages_company_idx" ON "proof_pages" USING btree ("user_id","company_id");--> statement-breakpoint
CREATE UNIQUE INDEX "tailored_resumes_job_idx" ON "tailored_resumes" USING btree ("user_id","job_id");--> statement-breakpoint
ALTER TABLE "contacts" ADD CONSTRAINT "contacts_owner_user_id_users_id_fk" FOREIGN KEY ("owner_user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "replies" ADD CONSTRAINT "replies_email_account_id_email_accounts_id_fk" FOREIGN KEY ("email_account_id") REFERENCES "public"."email_accounts"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "suppressions" ADD CONSTRAINT "suppressions_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "application_events_app_idx" ON "application_events" USING btree ("application_id","created_at");--> statement-breakpoint
CREATE INDEX "applications_company_idx" ON "applications" USING btree ("company_id");--> statement-breakpoint
CREATE UNIQUE INDEX "contacts_own_name_idx" ON "contacts" USING btree ("company_id","owner_user_id","name") WHERE "contacts"."owner_user_id" is not null;--> statement-breakpoint
CREATE UNIQUE INDEX "email_accounts_user_email_idx" ON "email_accounts" USING btree ("user_id","provider","email");--> statement-breakpoint
CREATE INDEX "email_accounts_subscription_idx" ON "email_accounts" USING btree ("subscription_id");--> statement-breakpoint
CREATE INDEX "email_accounts_email_idx" ON "email_accounts" USING btree ("email");--> statement-breakpoint
CREATE INDEX "jobs_company_idx" ON "jobs" USING btree ("company_id");--> statement-breakpoint
CREATE INDEX "jobs_open_idx" ON "jobs" USING btree ("closed_at","checked_at");--> statement-breakpoint
CREATE INDEX "messages_to_idx" ON "messages" USING btree ("to_email","sent_at");--> statement-breakpoint
CREATE INDEX "messages_app_idx" ON "messages" USING btree ("application_id");--> statement-breakpoint
CREATE INDEX "messages_account_idx" ON "messages" USING btree ("email_account_id","sent_at");--> statement-breakpoint
CREATE UNIQUE INDEX "messages_one_followup_idx" ON "messages" USING btree ("parent_id") WHERE "messages"."kind" = 'followup' and "messages"."status" <> 'cancelled';--> statement-breakpoint
CREATE INDEX "notifications_user_idx" ON "notifications" USING btree ("user_id","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "replies_account_provider_idx" ON "replies" USING btree ("email_account_id","provider_message_id");--> statement-breakpoint
CREATE INDEX "replies_user_idx" ON "replies" USING btree ("user_id","received_at");--> statement-breakpoint
CREATE INDEX "replies_app_idx" ON "replies" USING btree ("application_id");--> statement-breakpoint
CREATE UNIQUE INDEX "contacts_company_name_idx" ON "contacts" USING btree ("company_id","name") WHERE "contacts"."owner_user_id" is null;--> statement-breakpoint
ALTER TABLE "applications" ADD CONSTRAINT "applications_one_per_role" UNIQUE NULLS NOT DISTINCT("user_id","company_id","job_id","role_title");--> statement-breakpoint
ALTER TABLE "users" ADD CONSTRAINT "users_google_sub_unique" UNIQUE("google_sub");