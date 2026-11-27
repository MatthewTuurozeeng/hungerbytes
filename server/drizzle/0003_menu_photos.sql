CREATE TABLE `menu_images` (
	`item_id` text PRIMARY KEY NOT NULL,
	`content_type` text NOT NULL,
	`data` text NOT NULL,
	`updated_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
	FOREIGN KEY (`item_id`) REFERENCES `menu_items`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
ALTER TABLE `menu_items` ADD `category` text DEFAULT 'main' NOT NULL;--> statement-breakpoint
ALTER TABLE `menu_items` ADD `description` text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE `menu_items` ADD `image_version` integer DEFAULT 0 NOT NULL;--> statement-breakpoint
-- The new Hallmark menu (data). Fried fish and waakye come off; chicken is now a thigh;
-- the seed adds the new dishes and drinks. Does nothing on an empty database.
UPDATE `menu_items` SET `active` = 0 WHERE `id` IN ('fish', 'waakye');--> statement-breakpoint
UPDATE `menu_items` SET `name` = 'Chicken thigh', `category` = 'side', `description` = 'Grilled, well seasoned', `sort` = 20 WHERE `id` = 'chicken';--> statement-breakpoint
UPDATE `menu_items` SET `category` = 'side', `description` = 'Hard boiled', `sort` = 22 WHERE `id` = 'egg';--> statement-breakpoint
UPDATE `menu_items` SET `description` = 'Smoky party-style jollof', `sort` = 0 WHERE `id` = 'jollof';--> statement-breakpoint
UPDATE `menu_items` SET `description` = 'With grilled tilapia and pepper', `sort` = 4 WHERE `id` = 'banku';
