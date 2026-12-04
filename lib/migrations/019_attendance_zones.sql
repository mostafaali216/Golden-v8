CREATE TABLE IF NOT EXISTS attendance_zones (
  account_id BIGINT NOT NULL,
  kind VARCHAR(3) NOT NULL,
  label VARCHAR(120) NULL,
  lat DOUBLE NOT NULL,
  lng DOUBLE NOT NULL,
  radius_m INT NOT NULL DEFAULT 150,
  PRIMARY KEY (account_id, kind)
);
