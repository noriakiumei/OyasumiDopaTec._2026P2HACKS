CREATE TABLE IF NOT EXISTS `reactions` (
	`item_id` text NOT NULL,
	`visitor_id` text NOT NULL,
	`kind` text DEFAULT 'like' NOT NULL,
	`created_at` integer DEFAULT (unixepoch()) NOT NULL,
	PRIMARY KEY(`item_id`, `visitor_id`, `kind`),
	FOREIGN KEY (`item_id`) REFERENCES `items`(`id`) ON UPDATE no action ON DELETE cascade
);
