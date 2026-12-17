ALTER TABLE `jobs` ADD `origin` text;--> statement-breakpoint
ALTER TABLE `jobs` ADD `is_retried_by_owner` integer DEFAULT false NOT NULL;