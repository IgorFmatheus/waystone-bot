CREATE TABLE `tables` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`guild_id` text NOT NULL,
	`instance_id` text NOT NULL,
	`world_id` text NOT NULL,
	`world_title` text NOT NULL,
	`system_id` text NOT NULL,
	`status` text DEFAULT 'active' NOT NULL,
	`category_id` text NOT NULL,
	`table_channel_id` text NOT NULL,
	`characters_channel_id` text NOT NULL,
	`gm_channel_id` text NOT NULL,
	`player_role_id` text NOT NULL,
	`gm_role_id` text NOT NULL,
	`created_by` text NOT NULL,
	`created_at` integer DEFAULT (unixepoch()) NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `tables_world_unique` ON `tables` (`instance_id`,`world_id`);--> statement-breakpoint
CREATE INDEX `tables_guild_idx` ON `tables` (`guild_id`);