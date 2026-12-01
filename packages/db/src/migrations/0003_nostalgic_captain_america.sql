ALTER TABLE "workspace_accounts" ADD COLUMN "linked_page_id" text;--> statement-breakpoint
ALTER TABLE "workspace_accounts" DROP COLUMN "page_token_enc";