-- A paid order the counter refunded (C6): when. Its status is REFUNDED.
ALTER TABLE `orders` ADD `refunded_at` text;
