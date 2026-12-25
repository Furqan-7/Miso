ALTER TABLE "email_accounts" ADD COLUMN "server" jsonb;--> statement-breakpoint
ALTER TABLE "messages" ADD COLUMN "attach_proof" boolean DEFAULT false NOT NULL;