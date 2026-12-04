ALTER TABLE orders ADD COLUMN order_number BIGINT UNSIGNED NULL;
SET @golden_order_number := 0;
UPDATE orders SET order_number = (@golden_order_number := @golden_order_number + 1) ORDER BY id ASC;
ALTER TABLE orders MODIFY COLUMN order_number BIGINT UNSIGNED NOT NULL;
CREATE UNIQUE INDEX orders_order_number ON orders(order_number);
INSERT INTO settings (`key`, value) SELECT 'order_number_seq', CAST(COALESCE(MAX(order_number), 0) AS CHAR) FROM orders;
