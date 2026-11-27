-- Takeout (data): a paper bag and a plate, GH₵ 2.00 each, at the end of the menu.
-- Hallmark adds today's stock for them when it next loads the day.
INSERT INTO `menu_items` (`id`, `name`, `price_pesewas`, `active`, `sort`, `starting_portions`, `category`, `description`)
VALUES ('paper_bag', 'Paper bag', 200, 1, 60, 200, 'takeout', 'To carry your food away')
ON CONFLICT DO NOTHING;--> statement-breakpoint
INSERT INTO `menu_items` (`id`, `name`, `price_pesewas`, `active`, `sort`, `starting_portions`, `category`, `description`)
VALUES ('plate', 'Plate', 200, 1, 61, 200, 'takeout', 'Disposable takeaway plate')
ON CONFLICT DO NOTHING;
