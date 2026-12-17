CREATE TABLE `candidates` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`item_kind` text NOT NULL,
	`item_id` integer NOT NULL,
	`release_key` text NOT NULL,
	`provider` text NOT NULL,
	`topic_key` text,
	`info_hash` text,
	`title` text NOT NULL,
	`topic_url` text,
	`download_url` text NOT NULL,
	`seeders` integer,
	`anidb_id` integer,
	`facts` text NOT NULL,
	`episodes` text DEFAULT '[]' NOT NULL,
	`proposed_season_number` integer,
	`first_seen_at` text NOT NULL,
	`is_from_add_search` integer DEFAULT false NOT NULL,
	`failed_gate_info_hash` text,
	`failed_gate_reason` text
);
--> statement-breakpoint
CREATE UNIQUE INDEX `candidates_release` ON `candidates` (`item_kind`,`item_id`,`release_key`);--> statement-breakpoint
CREATE TABLE `dismissed_releases` (
	`item_kind` text NOT NULL,
	`item_id` integer NOT NULL,
	`release_key` text NOT NULL,
	PRIMARY KEY(`item_kind`, `item_id`, `release_key`)
);
--> statement-breakpoint
ALTER TABLE `sources` ADD `subtitle_level` text;--> statement-breakpoint
ALTER TABLE `sources` ADD `is_added_by_service` integer DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE `sources` ADD `added_reason` text;