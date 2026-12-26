CREATE TABLE `history_entries` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`table_id` integer NOT NULL,
	`actor_id` text NOT NULL,
	`kind` text NOT NULL,
	`text` text NOT NULL,
	`visibility` text DEFAULT 'all' NOT NULL,
	`combat_id` text,
	`combat_label` text,
	`round` integer,
	`created_at` integer DEFAULT (unixepoch()) NOT NULL,
	FOREIGN KEY (`table_id`) REFERENCES `tables`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `history_actor_idx` ON `history_entries` (`table_id`,`actor_id`,`id`);--> statement-breakpoint
CREATE INDEX `history_created_idx` ON `history_entries` (`created_at`);