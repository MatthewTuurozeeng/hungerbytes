-- Ordered for more than the Meal Plan balance (S4, S6): how the student said
-- they'd pay the rest at the counter, cash or momo. The counter starts on it.
ALTER TABLE `orders` ADD `top_up_method` text;