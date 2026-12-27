ALTER TABLE `group_members` ADD `via_oidc` integer DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE `sessions` ADD `via_oidc` integer DEFAULT false NOT NULL;