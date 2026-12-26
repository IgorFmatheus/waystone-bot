CREATE TABLE `sheet_cache` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`table_id` integer NOT NULL,
	`actor_id` text NOT NULL,
	`actor_name` text NOT NULL,
	`owner_user_ids` text NOT NULL,
	`sheet` text,
	`saved_at` integer NOT NULL,
	FOREIGN KEY (`table_id`) REFERENCES `tables`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `sheet_cache_actor_unique` ON `sheet_cache` (`table_id`,`actor_id`);