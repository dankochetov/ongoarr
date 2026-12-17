PRAGMA foreign_keys=OFF;--> statement-breakpoint
CREATE TABLE `__new_sources` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`series_id` integer NOT NULL,
	`topic_url` text,
	`topic_key` text,
	`download_url` text,
	`name` text,
	`info_hash` text,
	`rank` integer NOT NULL,
	`is_paused` integer DEFAULT false NOT NULL,
	`numbering_kind` text DEFAULT 'automatic' NOT NULL,
	`numbering_season_number` integer,
	`start_season_number` integer,
	`start_episode_number` integer,
	`is_numbering_confirmed` integer DEFAULT false NOT NULL,
	`is_numbering_chosen_by_owner` integer DEFAULT false NOT NULL,
	`is_numbering_used` integer DEFAULT false NOT NULL,
	`seasons` text DEFAULT '[]' NOT NULL,
	`needs_mapping_check` integer DEFAULT false NOT NULL,
	`are_codes_read` integer DEFAULT false NOT NULL,
	`accepted_unmapped_paths` text DEFAULT '[]' NOT NULL,
	`links_made_by_hand` text DEFAULT '[]' NOT NULL,
	`checked_at` text,
	`changed_at` text,
	`error` text,
	`created_at` text NOT NULL
);
--> statement-breakpoint
INSERT INTO `__new_sources`("id", "series_id", "topic_url", "topic_key", "download_url", "name", "info_hash", "rank", "is_paused", "numbering_kind", "numbering_season_number", "start_season_number", "start_episode_number", "is_numbering_confirmed", "is_numbering_chosen_by_owner", "is_numbering_used", "seasons", "needs_mapping_check", "are_codes_read", "accepted_unmapped_paths", "links_made_by_hand", "checked_at", "changed_at", "error", "created_at") SELECT "id", "series_id", "topic_url", "topic_key", "download_url", "name", "info_hash", "rank", "is_paused", "numbering_kind", "numbering_season_number", "start_season_number", "start_episode_number", "is_numbering_confirmed", "is_numbering_chosen_by_owner", "is_numbering_used", "seasons", "needs_mapping_check", "are_codes_read", "accepted_unmapped_paths", "links_made_by_hand", "checked_at", "changed_at", "error", "created_at" FROM `sources`;--> statement-breakpoint
DROP TABLE `sources`;--> statement-breakpoint
ALTER TABLE `__new_sources` RENAME TO `sources`;--> statement-breakpoint
-- The next two statements are written by hand. A job row can hold the id of a source that no longer exists,
-- for example after an edit by hand. A new source therefore gets an id above every id in both tables.
INSERT INTO `sqlite_sequence` (`name`, `seq`)
SELECT 'sources', 0
WHERE NOT EXISTS (SELECT 1 FROM `sqlite_sequence` WHERE `name` = 'sources');
--> statement-breakpoint
UPDATE `sqlite_sequence` SET `seq` = max(
	`seq`,
	coalesce((SELECT max(`id`) FROM `sources`), 0),
	coalesce((SELECT max(`source_id`) FROM `jobs`), 0)
)
WHERE `name` = 'sources';
--> statement-breakpoint
PRAGMA foreign_keys=ON;