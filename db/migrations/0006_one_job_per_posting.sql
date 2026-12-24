ALTER TABLE "job_matches" ADD COLUMN "heads_up" text;--> statement-breakpoint
-- A posting whose title changed used to become a second job. The newest one that's open goes on, the others are closed.
UPDATE "jobs" SET "external_id" = NULL, "closed_at" = coalesce("jobs"."closed_at", now())
FROM (SELECT "id", row_number() OVER (PARTITION BY lower("external_id") ORDER BY "closed_at" IS NOT NULL, "created_at" DESC, "id") AS n FROM "jobs" WHERE "added_by_user_id" IS NULL AND "external_id" IS NOT NULL) AS twice
WHERE twice."id" = "jobs"."id" AND twice.n > 1;--> statement-breakpoint
CREATE UNIQUE INDEX "jobs_number_idx" ON "jobs" USING btree (lower("external_id")) WHERE "jobs"."added_by_user_id" is null;--> statement-breakpoint
CREATE INDEX "jobs_external_idx" ON "jobs" USING btree (lower("external_id"));--> statement-breakpoint
CREATE INDEX "jobs_key_idx" ON "jobs" USING btree (split_part("dedupe_key", '#', 1));--> statement-breakpoint
CREATE INDEX "jobs_sources_idx" ON "jobs" USING gin ("sources" jsonb_path_ops) WITH (fastupdate=false);