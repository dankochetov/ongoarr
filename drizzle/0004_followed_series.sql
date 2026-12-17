CREATE TABLE `followed_series` (
	`series_id` integer PRIMARY KEY NOT NULL,
	`started_at` text NOT NULL,
	`searched_at` text
);
--> statement-breakpoint
-- This statement is written by hand. Each series that has a source stays followed from the time of the migration.
INSERT INTO `followed_series` (`series_id`, `started_at`)
SELECT DISTINCT `series_id`, strftime('%Y-%m-%dT%H:%M:%S+00:00', 'now') FROM `sources`;
