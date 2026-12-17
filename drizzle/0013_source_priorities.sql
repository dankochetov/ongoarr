ALTER TABLE `followed_series` ADD `nyaa_priority` integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE `followed_series` ADD `is_nyaa_enabled` integer DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE `jobs` ADD `imported_episode_ids` text;--> statement-breakpoint
ALTER TABLE `sources` ADD `priority` integer DEFAULT 1 NOT NULL;--> statement-breakpoint
-- A source that the service added starts with the priority 0. Every other source keeps the default 1.
UPDATE `sources` SET `priority` = 0 WHERE `is_added_by_service` = 1;
--> statement-breakpoint
-- An older imported job without a source and without a site name gets the source of its series that has exactly the
-- same name, and the site name that the function getSiteName of the server gives for that source. A job of a deleted
-- source keeps its site name and stays as it is. A job with two matching sources, a job of another series and a movie
-- job stay as they are.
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
),
`match` AS (
	SELECT `jobs`.`id` AS `job_id`, min(`sources`.`id`) AS `source_id`
	FROM `jobs` JOIN `sources` ON `sources`.`series_id` = `jobs`.`series_id` AND `sources`.`name` = `jobs`.`name`
	WHERE `jobs`.`state` = 'imported' AND `jobs`.`source_id` IS NULL AND `jobs`.`site_name` IS NULL AND `jobs`.`origin` IS NULL AND `jobs`.`movie_id` IS NULL
	GROUP BY `jobs`.`id`
	HAVING count(*) = 1
)
UPDATE `jobs` SET
	`source_id` = (SELECT `source_id` FROM `match` WHERE `match`.`job_id` = `jobs`.`id`),
	`site_name` = (
		SELECT CASE WHEN `site`.`name` <> '' THEN `site`.`name` ELSE 'link' END
		FROM `match` JOIN `site` ON `site`.`id` = `match`.`source_id` WHERE `match`.`job_id` = `jobs`.`id`
	)
WHERE `id` IN (SELECT `job_id` FROM `match`);
