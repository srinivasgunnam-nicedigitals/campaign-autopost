CREATE TABLE "invite_brands" (
	"invite_id" uuid NOT NULL,
	"workspace_id" uuid NOT NULL,
	"role" text NOT NULL,
	CONSTRAINT "invite_brands_invite_id_workspace_id_pk" PRIMARY KEY("invite_id","workspace_id"),
	CONSTRAINT "invite_brands_role_check" CHECK ("invite_brands"."role" in ('creator','approver','admin'))
);
--> statement-breakpoint
DROP INDEX "invites_one_open_per_email_workspace";--> statement-breakpoint
ALTER TABLE "invites" ADD COLUMN "kind" text DEFAULT 'brands' NOT NULL;--> statement-breakpoint
-- Until now an invite with no brand was an Owner invite.
UPDATE "invites" SET "kind" = 'owner' WHERE "workspace_id" IS NULL;--> statement-breakpoint
-- Open brand invites are cancelled (the Owner sends them again), so one per email holds.
UPDATE "invites" SET "revoked_at" = now() WHERE "kind" = 'brands' AND "accepted_at" IS NULL AND "revoked_at" IS NULL;--> statement-breakpoint
ALTER TABLE "invite_brands" ADD CONSTRAINT "invite_brands_invite_id_invites_id_fk" FOREIGN KEY ("invite_id") REFERENCES "public"."invites"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "invite_brands" ADD CONSTRAINT "invite_brands_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "invites_one_open_per_email_kind" ON "invites" USING btree ("email","kind") WHERE "invites"."accepted_at" is null and "invites"."revoked_at" is null;--> statement-breakpoint
ALTER TABLE "invites" ADD CONSTRAINT "invites_kind_check" CHECK ("invites"."kind" in ('owner','brands'));