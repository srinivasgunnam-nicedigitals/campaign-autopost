ALTER TABLE "post_targets" ADD COLUMN "metrics" jsonb;--> statement-breakpoint
ALTER TABLE "post_targets" ADD COLUMN "metrics_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "post_targets" ADD COLUMN "permalink" text;