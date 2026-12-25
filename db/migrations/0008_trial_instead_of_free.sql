ALTER TABLE "users" ALTER COLUMN "plan" SET DEFAULT 'trial';--> statement-breakpoint
UPDATE "users" SET "plan" = 'trial' WHERE "plan" = 'free';
