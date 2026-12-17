CREATE TABLE `search_titles` (
	`item_kind` text NOT NULL,
	`item_id` integer NOT NULL,
	`titles` text NOT NULL,
	PRIMARY KEY(`item_kind`, `item_id`)
);
