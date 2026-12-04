ALTER TABLE visits ADD COLUMN global_visit_number VARCHAR(120) NULL;
ALTER TABLE visits ADD COLUMN customer_signature_absent TINYINT NOT NULL DEFAULT 0;
ALTER TABLE visits ADD COLUMN customer_signature_reason VARCHAR(1000) NULL;
CREATE INDEX visits_global_number ON visits(global_visit_number);
CREATE TABLE IF NOT EXISTS serial_ai_examples (
  id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,
  brand_id BIGINT NOT NULL,
  model_id BIGINT NULL,
  title VARCHAR(180) NOT NULL,
  image_path VARCHAR(255) NOT NULL,
  mime VARCHAR(40) NOT NULL,
  brand_example VARCHAR(120) NOT NULL,
  model_example VARCHAR(120) NOT NULL,
  serial_example VARCHAR(180) NOT NULL,
  regions_json LONGTEXT NOT NULL,
  active TINYINT NOT NULL DEFAULT 1,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_serial_ai_examples_brand FOREIGN KEY (brand_id) REFERENCES brands(id) ON DELETE CASCADE,
  CONSTRAINT fk_serial_ai_examples_model FOREIGN KEY (model_id) REFERENCES models(id) ON DELETE SET NULL
);
CREATE INDEX serial_ai_examples_brand_model ON serial_ai_examples(brand_id, model_id, id);
