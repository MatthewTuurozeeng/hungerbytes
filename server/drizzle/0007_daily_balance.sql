-- Every Meal Plan is GH₵ 110.00 a day. Accounts from before are dated long ago, so
-- each one is the full daily amount from now on.
PRAGMA foreign_keys=OFF;--> statement-breakpoint
CREATE TABLE `__new_meal_plan_accounts` (
	`user_id` text PRIMARY KEY NOT NULL,
	`balance_pesewas` integer DEFAULT 11000 NOT NULL,
	`balance_date` text DEFAULT (date('now')) NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
INSERT INTO `__new_meal_plan_accounts`("user_id", "balance_pesewas", "balance_date") SELECT "user_id", "balance_pesewas", '2000-01-01' FROM `meal_plan_accounts`;--> statement-breakpoint
DROP TABLE `meal_plan_accounts`;--> statement-breakpoint
ALTER TABLE `__new_meal_plan_accounts` RENAME TO `meal_plan_accounts`;--> statement-breakpoint
PRAGMA foreign_keys=ON;