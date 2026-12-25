CREATE TABLE `links` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`table_id` integer NOT NULL,
	`discord_user_id` text NOT NULL,
	`foundry_user_id` text NOT NULL,
	`foundry_user_name` text NOT NULL,
	`status` text DEFAULT 'pending' NOT NULL,
	`initiated_by` text NOT NULL,
	`gm_confirmed_by` text,
	`player_confirmed` integer DEFAULT false NOT NULL,
	`created_at` integer DEFAULT (unixepoch()) NOT NULL,
	`expires_at` integer,
	`activated_at` integer,
	FOREIGN KEY (`table_id`) REFERENCES `tables`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `links_discord_unique` ON `links` (`table_id`,`discord_user_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `links_foundry_unique` ON `links` (`table_id`,`foundry_user_id`);--> statement-breakpoint
ALTER TABLE `tables` ADD `invites_channel_id` text;