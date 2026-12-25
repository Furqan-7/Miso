ALTER TABLE "messages" ADD COLUMN "text_gone_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "messages" ADD COLUMN "proof_slug" text;--> statement-breakpoint
-- Which page an email links to, taken from its text while that's still here
UPDATE "messages" SET "proof_slug" = substring("body" from '/for/([A-Za-z0-9_-]+)') WHERE "status" IN ('sent', 'bounced') AND "body" LIKE '%/for/%';--> statement-breakpoint
-- The one-line summary of a reply is kept with the reply, and only there
UPDATE "application_events" SET "payload" = "payload" - 'summary' WHERE "payload" ? 'replyId';--> statement-breakpoint
ALTER TABLE "replies" ADD COLUMN "text_gone_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "replies" ADD COLUMN "read_at" timestamp with time zone;--> statement-breakpoint
UPDATE "replies" SET "read_at" = now() WHERE "handled";--> statement-breakpoint
ALTER TABLE "profiles" DROP COLUMN "resume_text";