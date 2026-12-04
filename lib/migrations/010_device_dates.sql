CREATE TABLE device_dates (
  serial_key VARCHAR(190) NOT NULL PRIMARY KEY,
  serial_number VARCHAR(190) NULL,
  install_date DATE NULL,
  purchase_date DATE NULL,
  created_by BIGINT NULL,
  updated_by BIGINT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);
ALTER TABLE visits ADD COLUMN install_date DATE NULL;
ALTER TABLE visits ADD COLUMN purchase_date DATE NULL;
