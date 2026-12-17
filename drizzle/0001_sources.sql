-- The statements that create, drop and alter tables are generated. The statements that convert the rows
-- of the Python service are written by hand.
CREATE TABLE `sources` (
	`id` integer PRIMARY KEY NOT NULL,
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
CREATE TABLE `stored_codes` (
	`source_id` integer NOT NULL,
	`season_number` integer NOT NULL,
	`episode_number` integer NOT NULL,
	`first_seen_at` text NOT NULL,
	`is_seen_when_stored` integer DEFAULT false NOT NULL,
	`is_failed` integer DEFAULT false NOT NULL,
	PRIMARY KEY(`source_id`, `season_number`, `episode_number`)
);
--> statement-breakpoint
-- Each stored topic becomes one source. The error text is not copied, because it can hold the Jackett API key.
-- The oldest source of a series gets rank 1.
INSERT INTO `sources` (
	`id`, `series_id`, `topic_url`, `topic_key`, `download_url`, `name`, `info_hash`, `rank`,
	`seasons`, `checked_at`, `changed_at`, `created_at`
)
SELECT
	`id`, `series_id`, `topic_url`, `topic_key`, `download_url`, `name`, `info_hash`,
	row_number() OVER (PARTITION BY `series_id` ORDER BY `created_at`, `id`),
	`seasons`, `checked_at`, `changed_at`, `created_at`
FROM `subscriptions`;
--> statement-breakpoint
DROP TABLE `subscriptions`;--> statement-breakpoint
ALTER TABLE `jobs` ADD `source_id` integer;--> statement-breakpoint
ALTER TABLE `jobs` ADD `site_name` text;--> statement-breakpoint
ALTER TABLE `jobs` ADD `failed_step` text;--> statement-breakpoint
UPDATE `jobs` SET `source_id` = (
	SELECT `id` FROM `sources`
	WHERE `sources`.`info_hash` = `jobs`.`info_hash` AND `sources`.`series_id` = `jobs`.`series_id`
	ORDER BY `rank` LIMIT 1
);
--> statement-breakpoint
-- The site name follows the function getSiteName of the server: the host label inside the topic key, or else
-- the indexer name of a Jackett download link, or else the first label of the host name of the download link
-- without 'www', or else 'link'. A download link with a user name before the host name is not expected.
WITH
`link` AS (
	SELECT
		`id`,
		coalesce(`topic_key`, '') AS `topic_key`,
		-- GLOB compares letter case like instr does. LIKE would also accept '/DL/', which instr does not find.
		CASE WHEN `download_url` GLOB '*://*/dl/*/*jackett_apikey=*'
			THEN substr(`download_url`, instr(`download_url`, '/dl/') + 4)
			ELSE '/' END AS `after_indexer_folder`,
		CASE WHEN instr(`download_url`, '://') > 0
			THEN replace(replace(substr(`download_url`, instr(`download_url`, '://') + 3), '?', '/'), '#', '/') || '/'
			ELSE '/' END AS `after_scheme`
	FROM `sources`
),
`host` AS (
	SELECT
		`id`,
		`topic_key`,
		substr(`after_indexer_folder`, 1, instr(`after_indexer_folder`, '/') - 1) AS `indexer`,
		-- The port is cut off like a further label.
		replace(lower(substr(`after_scheme`, 1, instr(`after_scheme`, '/') - 1)), ':', '.') || '.' AS `host`
	FROM `link`
),
`host_without_www` AS (
	SELECT
		`id`,
		`topic_key`,
		`indexer`,
		CASE WHEN `host` LIKE 'www._%' THEN substr(`host`, 5) ELSE `host` END AS `host`
	FROM `host`
),
`site` AS (
	SELECT
		`id`,
		CASE
			WHEN `topic_key` <> '' THEN substr(`topic_key`, 1, instr(`topic_key` || ':', ':') - 1)
			WHEN `indexer` <> '' THEN `indexer`
			ELSE substr(`host`, 1, instr(`host`, '.') - 1)
		END AS `name`
	FROM `host_without_www`
)
UPDATE `jobs` SET `site_name` = (
	SELECT CASE WHEN `name` <> '' THEN `name` ELSE 'link' END FROM `site` WHERE `site`.`id` = `jobs`.`source_id`
)
WHERE `source_id` IS NOT NULL;
--> statement-breakpoint
-- A job of the Python service that failed before its import began has one of two messages.
UPDATE `jobs` SET `failed_step` = CASE
	WHEN `message` = 'The torrent was removed from qBittorrent.' OR `message` LIKE 'qBittorrent reports the state %'
		THEN 'download'
	ELSE 'import' END
WHERE `state` = 'failed';
--> statement-breakpoint
-- The time of the migration separates the jobs of the Python service from later jobs.
-- A new installation has no such jobs and gets no row.
INSERT INTO `settings` (`key`, `value`)
SELECT 'migrated_at', strftime('%Y-%m-%dT%H:%M:%S+00:00', 'now')
WHERE EXISTS (SELECT 1 FROM `sources`) OR EXISTS (SELECT 1 FROM `jobs`);
