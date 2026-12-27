ALTER TABLE "group_members" ADD COLUMN "via_oidc" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "sessions" ADD COLUMN "via_oidc" boolean DEFAULT false NOT NULL;