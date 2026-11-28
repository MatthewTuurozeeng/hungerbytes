-- Takeout (data): the "Plate" is a takeaway container. The id stays `plate`,
-- so orders and stock already recorded keep pointing at it.
UPDATE `menu_items` SET `name` = 'Takeaway container', `description` = 'Disposable, with a lid'
WHERE `id` = 'plate' AND `name` = 'Plate';
