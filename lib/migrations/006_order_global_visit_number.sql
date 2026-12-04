ALTER TABLE orders ADD COLUMN global_visit_number VARCHAR(120) NULL;
CREATE INDEX orders_global_visit_number ON orders(global_visit_number);
