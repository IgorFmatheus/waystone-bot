CREATE TABLE `character_threads` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`table_id` integer NOT NULL,
	`actor_id` text NOT NULL,
	`actor_name` text NOT NULL,
	`thread_id` text NOT NULL,
	`panel_message_id` text,
	`last_formula` text,
	`last_total` integer,
	`created_at` integer DEFAULT (unixepoch()) NOT NULL,
	FOREIGN KEY (`table_id`) REFERENCES `tables`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `character_threads_actor_unique` ON `character_threads` (`table_id`,`actor_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `character_threads_thread_unique` ON `character_threads` (`thread_id`);