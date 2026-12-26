CREATE TABLE `mirrored_messages` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`table_id` integer NOT NULL,
	`foundry_message_id` text NOT NULL,
	`channel_id` text NOT NULL,
	`discord_message_id` text NOT NULL,
	`created_at` integer DEFAULT (unixepoch()) NOT NULL,
	FOREIGN KEY (`table_id`) REFERENCES `tables`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `mirrored_messages_foundry_idx` ON `mirrored_messages` (`table_id`,`foundry_message_id`);--> statement-breakpoint
CREATE INDEX `mirrored_messages_created_idx` ON `mirrored_messages` (`created_at`);