ALTER TABLE `sources` ADD `provider` text;--> statement-breakpoint
ALTER TABLE `sources` ADD `forum_id` integer;--> statement-breakpoint
-- This statement is written by hand. It follows the function getProviderName of the server: a rutracker topic
-- and a kinozal topic get their provider, and every other source gets none.
UPDATE `sources` SET `provider` = substr(`topic_key`, 1, instr(`topic_key`, ':') - 1)
WHERE substr(`topic_key`, 1, instr(`topic_key`, ':') - 1) IN ('rutracker', 'kinozal');
