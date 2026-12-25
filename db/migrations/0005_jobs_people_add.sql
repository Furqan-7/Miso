DROP INDEX "jobs_dedupe_idx";--> statement-breakpoint
ALTER TABLE "job_matches" ADD COLUMN "own_urls" text[] DEFAULT '{}'::text[] NOT NULL;--> statement-breakpoint
ALTER TABLE "jobs" ADD COLUMN "added_by_user_id" uuid;--> statement-breakpoint
UPDATE "jobs" SET "added_by_user_id" = (SELECT m."user_id" FROM "job_matches" m WHERE m."job_id" = "jobs"."id" ORDER BY m."created_at" LIMIT 1) WHERE "source" IN ('manual', 'extension', 'wellfound', 'linkedin');--> statement-breakpoint
UPDATE "jobs" SET "closed_at" = now() WHERE "source" IN ('manual', 'extension', 'wellfound', 'linkedin') AND "added_by_user_id" IS NULL AND "closed_at" IS NULL;--> statement-breakpoint
UPDATE "job_matches" m SET "status" = 'dismissed' FROM "jobs" j WHERE j."id" = m."job_id" AND j."added_by_user_id" <> m."user_id";--> statement-breakpoint
ALTER TABLE "jobs" ADD CONSTRAINT "jobs_added_by_user_id_users_id_fk" FOREIGN KEY ("added_by_user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "jobs_own_dedupe_idx" ON "jobs" USING btree ("dedupe_key","added_by_user_id");--> statement-breakpoint
CREATE UNIQUE INDEX "jobs_dedupe_idx" ON "jobs" USING btree ("dedupe_key") WHERE "jobs"."added_by_user_id" is null;