-- This file is edited by hand. A database of the Python service already has these three tables,
-- so each statement creates its table only when the table is missing.
-- The primary keys have no NOT NULL, so that a new file gets the same definitions as an existing file.
CREATE TABLE IF NOT EXISTS `jobs` (
	`id` integer PRIMARY KEY,
	`info_hash` text NOT NULL,
	`series_id` integer NOT NULL,
	`name` text,
	`files` text NOT NULL,
	`state` text NOT NULL,
	`message` text,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `settings` (
	`key` text PRIMARY KEY,
	`value` text
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `subscriptions` (
	`id` integer PRIMARY KEY,
	`series_id` integer NOT NULL,
	`topic_url` text,
	`topic_key` text,
	`download_url` text,
	`name` text,
	`info_hash` text,
	`seasons` text DEFAULT '[]' NOT NULL,
	`checked_at` text,
	`changed_at` text,
	`error` text,
	`created_at` text NOT NULL
);
