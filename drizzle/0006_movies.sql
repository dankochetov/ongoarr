CREATE TABLE `followed_movies` (
	`movie_id` integer PRIMARY KEY NOT NULL,
	`started_at` text NOT NULL,
	`searched_at` text,
	`is_first_read_done` integer DEFAULT false NOT NULL
);
--> statement-breakpoint
PRAGMA foreign_keys=OFF;--> statement-breakpoint
CREATE TABLE `__new_jobs` (
	`id` integer PRIMARY KEY NOT NULL,
	`info_hash` text NOT NULL,
	`series_id` integer,
	`movie_id` integer,
	`name` text,
	`files` text NOT NULL,
	`state` text NOT NULL,
	`message` text,
	`source_id` integer,
	`site_name` text,
	`failed_step` text,
	`is_replacement` integer DEFAULT false NOT NULL,
	`subtitle_level` text,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	CONSTRAINT "jobs_has_item" CHECK(series_id IS NOT NULL OR movie_id IS NOT NULL)
);
--> statement-breakpoint
-- The old jobs table has no movie_id, is_replacement or subtitle_level, so these columns get their defaults.
INSERT INTO `__new_jobs`("id", "info_hash", "series_id", "name", "files", "state", "message", "source_id", "site_name", "failed_step", "created_at", "updated_at") SELECT "id", "info_hash", "series_id", "name", "files", "state", "message", "source_id", "site_name", "failed_step", "created_at", "updated_at" FROM `jobs`;--> statement-breakpoint
DROP TABLE `jobs`;--> statement-breakpoint
ALTER TABLE `__new_jobs` RENAME TO `jobs`;--> statement-breakpoint
PRAGMA foreign_keys=ON;