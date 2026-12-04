CREATE TABLE IF NOT EXISTS accounts (
  id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,
  username VARCHAR(255) NOT NULL UNIQUE,
  password_hash VARCHAR(255) NOT NULL,
  display_name VARCHAR(255) NOT NULL,
  role VARCHAR(255) NOT NULL CHECK (role IN ('admin','supervisor','accountant','follower','warehouse','technician','partner')),
  disabled BIGINT NOT NULL DEFAULT 0,
  must_change_password BIGINT NOT NULL DEFAULT 1,
  phone VARCHAR(255),
  base_salary DECIMAL(14,2) NOT NULL DEFAULT 0,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  last_seen_at DATETIME,
  perms VARCHAR(255)
);

CREATE TABLE IF NOT EXISTS sessions (
  id VARCHAR(255) PRIMARY KEY,
  account_id BIGINT NOT NULL,
  expires_at BIGINT NOT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  ip VARCHAR(255),
  CONSTRAINT fk_sessions_account_id FOREIGN KEY (account_id) REFERENCES accounts(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS settings (
  `key` VARCHAR(255) PRIMARY KEY,
  value VARCHAR(255) NOT NULL
);

CREATE TABLE IF NOT EXISTS brands (
  id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,
  name VARCHAR(255) NOT NULL UNIQUE,
  product_type VARCHAR(255),
  active BIGINT NOT NULL DEFAULT 1
);

CREATE TABLE IF NOT EXISTS models (
  id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,
  brand_id BIGINT NOT NULL,
  name VARCHAR(255) NOT NULL,
  active BIGINT NOT NULL DEFAULT 1,
  UNIQUE(brand_id, name),
  CONSTRAINT fk_models_brand_id FOREIGN KEY (brand_id) REFERENCES brands(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS orders (
  id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,
  external_id VARCHAR(255),
  customer_name VARCHAR(255) NOT NULL,
  phone1 VARCHAR(255),
  phone2 VARCHAR(255),
  email VARCHAR(255),
  address VARCHAR(255),
  location_url VARCHAR(255),
  product_type VARCHAR(255),
  visit_type VARCHAR(255) NOT NULL DEFAULT 'maintenance' CHECK (visit_type IN ('installation','maintenance')),
  brand VARCHAR(255),
  model VARCHAR(255),
  serial_number VARCHAR(255),
  serial_key VARCHAR(255),
  status VARCHAR(255) NOT NULL DEFAULT 'new',
  assigned_to BIGINT,
  assigned_at DATETIME,
  scheduled_for DATE,
  schedule_note VARCHAR(255),
  notes VARCHAR(4096),
  created_by BIGINT,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  opened_at DATETIME,
  CONSTRAINT fk_orders_assigned_to FOREIGN KEY (assigned_to) REFERENCES accounts(id),
  CONSTRAINT fk_orders_created_by FOREIGN KEY (created_by) REFERENCES accounts(id)
);

CREATE TABLE IF NOT EXISTS visits (
  id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,
  order_id BIGINT NOT NULL,
  technician_id BIGINT NOT NULL,
  status VARCHAR(255) NOT NULL,
  brand VARCHAR(255),
  model VARCHAR(255),
  serial_number VARCHAR(255),
  report VARCHAR(4096) NOT NULL DEFAULT '',
  parts_json LONGTEXT,
  parts_cost DECIMAL(14,2) NOT NULL DEFAULT 0,
  customer_charge DECIMAL(14,2) NOT NULL DEFAULT 0,
  is_repeat BIGINT NOT NULL DEFAULT 0,
  postpone_reason VARCHAR(255),
  rescheduled_for DATE,
  customer_rating BIGINT,
  customer_feedback VARCHAR(4096),
  feedback_token VARCHAR(255) UNIQUE,
  tech_price DECIMAL(14,2) NOT NULL DEFAULT 0,
  company_price DECIMAL(14,2) NOT NULL DEFAULT 0,
  repeat_deduction DECIMAL(14,2) NOT NULL DEFAULT 0,
  submitted_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_visits_order_id FOREIGN KEY (order_id) REFERENCES orders(id) ON DELETE CASCADE,
  CONSTRAINT fk_visits_technician_id FOREIGN KEY (technician_id) REFERENCES accounts(id)
);

CREATE TABLE IF NOT EXISTS visit_files (
  id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,
  visit_id BIGINT NOT NULL,
  kind VARCHAR(255) NOT NULL DEFAULT 'after_repair',
  file_name VARCHAR(255) NOT NULL,
  mime VARCHAR(255) NOT NULL,
  path VARCHAR(255) NOT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_visit_files_visit_id FOREIGN KEY (visit_id) REFERENCES visits(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS visit_comments (
  id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,
  visit_id BIGINT NOT NULL,
  order_id BIGINT NOT NULL,
  author_id BIGINT NOT NULL,
  author_role VARCHAR(255) NOT NULL,
  body VARCHAR(4096) NOT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_visit_comments_visit_id FOREIGN KEY (visit_id) REFERENCES visits(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS events (
  id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,
  order_id BIGINT,
  visit_id BIGINT,
  actor_id BIGINT,
  actor_role VARCHAR(255),
  type VARCHAR(255) NOT NULL,
  from_status VARCHAR(255),
  to_status VARCHAR(255),
  details VARCHAR(4096),
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS pricing (
  `key` VARCHAR(255) PRIMARY KEY,
  value DECIMAL(14,2) NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS wh_items (
  id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,
  name VARCHAR(255) NOT NULL UNIQUE,
  sku VARCHAR(255),
  unit VARCHAR(255) NOT NULL DEFAULT 'قطعة',
  quantity BIGINT NOT NULL DEFAULT 0 CHECK (quantity >= 0),
  min_quantity BIGINT NOT NULL DEFAULT 0,
  unit_price DECIMAL(14,2) NOT NULL DEFAULT 0,
  active BIGINT NOT NULL DEFAULT 1,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS wh_requests (
  id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,
  order_id BIGINT,
  visit_id BIGINT,
  technician_id BIGINT NOT NULL,
  kind VARCHAR(255) NOT NULL CHECK (kind IN ('spare_part','custody')),
  report VARCHAR(4096) NOT NULL DEFAULT '',
  status VARCHAR(255) NOT NULL DEFAULT 'requested' CHECK (status IN ('requested','partially_issued','issued','rejected','closed')),
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_wh_requests_technician_id FOREIGN KEY (technician_id) REFERENCES accounts(id)
);

CREATE TABLE IF NOT EXISTS wh_lines (
  id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,
  request_id BIGINT NOT NULL,
  item_name VARCHAR(255) NOT NULL,
  requested_qty BIGINT NOT NULL DEFAULT 1,
  issued_qty BIGINT NOT NULL DEFAULT 0,
  missing_qty BIGINT NOT NULL DEFAULT 0,
  CONSTRAINT fk_wh_lines_request_id FOREIGN KEY (request_id) REFERENCES wh_requests(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS custody (
  id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,
  technician_id BIGINT NOT NULL,
  item_name VARCHAR(255) NOT NULL,
  quantity BIGINT NOT NULL DEFAULT 0 CHECK (quantity >= 0),
  unit VARCHAR(255) NOT NULL DEFAULT 'قطعة',
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE(technician_id, item_name),
  CONSTRAINT fk_custody_technician_id FOREIGN KEY (technician_id) REFERENCES accounts(id)
);

CREATE TABLE IF NOT EXISTS waste (
  id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,
  technician_id BIGINT NOT NULL,
  order_id BIGINT,
  visit_id BIGINT,
  item_name VARCHAR(255) NOT NULL,
  quantity BIGINT NOT NULL,
  returned_qty BIGINT NOT NULL DEFAULT 0,
  unit VARCHAR(255) NOT NULL DEFAULT 'قطعة',
  notes VARCHAR(4096),
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_waste_technician_id FOREIGN KEY (technician_id) REFERENCES accounts(id)
);

CREATE TABLE IF NOT EXISTS issue_logs (
  id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,
  request_id BIGINT,
  order_id BIGINT,
  visit_id BIGINT,
  technician_id BIGINT NOT NULL,
  item_name VARCHAR(255) NOT NULL,
  quantity BIGINT NOT NULL,
  returned_qty BIGINT NOT NULL DEFAULT 0,
  unit_price DECIMAL(14,2) NOT NULL DEFAULT 0,
  total_cost DECIMAL(14,2) NOT NULL DEFAULT 0,
  actor_id BIGINT,
  kind VARCHAR(255) NOT NULL DEFAULT 'issue',
  issued_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS expenses (
  id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,
  title VARCHAR(255) NOT NULL,
  amount DECIMAL(14,2) NOT NULL CHECK (amount > 0),
  category VARCHAR(255) NOT NULL DEFAULT 'عام',
  notes VARCHAR(4096),
  created_by BIGINT NOT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS cash_tx (
  id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,
  kind VARCHAR(255) NOT NULL CHECK (kind IN ('income','expense','advance','withdrawal')),
  title VARCHAR(255) NOT NULL,
  amount DECIMAL(14,2) NOT NULL CHECK (amount > 0),
  notes VARCHAR(4096),
  account_id BIGINT NOT NULL,
  related_user_id BIGINT,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS advances (
  id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,
  user_id BIGINT NOT NULL,
  amount DECIMAL(14,2) NOT NULL CHECK (amount > 0),
  purpose VARCHAR(255) NOT NULL,
  notes VARCHAR(4096),
  status VARCHAR(255) NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','rejected')),
  reviewed_by BIGINT,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  reviewed_at DATETIME,
  CONSTRAINT fk_advances_user_id FOREIGN KEY (user_id) REFERENCES accounts(id)
);

CREATE TABLE IF NOT EXISTS deductions (
  id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,
  technician_id BIGINT NOT NULL,
  amount DECIMAL(14,2) NOT NULL CHECK (amount > 0),
  reason VARCHAR(255) NOT NULL,
  created_by BIGINT NOT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_deductions_technician_id FOREIGN KEY (technician_id) REFERENCES accounts(id)
);

CREATE TABLE IF NOT EXISTS audit (
  id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,
  action VARCHAR(255) NOT NULL,
  entity VARCHAR(255) NOT NULL,
  entity_id BIGINT,
  amount DECIMAL(14,2),
  details VARCHAR(4096) NOT NULL,
  actor_id BIGINT NOT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS notifications (
  id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,
  recipient_id BIGINT NOT NULL,
  type VARCHAR(255) NOT NULL,
  title VARCHAR(255) NOT NULL,
  message VARCHAR(255) NOT NULL,
  read_at DATETIME,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_notifications_recipient_id FOREIGN KEY (recipient_id) REFERENCES accounts(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS complaints (
  id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,
  order_id BIGINT NOT NULL,
  visit_id BIGINT,
  technician_id BIGINT,
  created_by BIGINT NOT NULL,
  category VARCHAR(255) NOT NULL CHECK (category IN ('technician_conduct','issue_unresolved','customer_request','other')),
  status VARCHAR(255) NOT NULL DEFAULT 'open' CHECK (status IN ('open','in_progress','resolved','closed')),
  priority VARCHAR(255) NOT NULL DEFAULT 'high' CHECK (priority IN ('critical','high','normal')),
  needs_new_visit BIGINT NOT NULL DEFAULT 0,
  description VARCHAR(4096) NOT NULL,
  resolution VARCHAR(4096),
  follow_up_date DATE,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_complaints_order_id FOREIGN KEY (order_id) REFERENCES orders(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS complaint_comments (
  id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,
  complaint_id BIGINT NOT NULL,
  author_id BIGINT NOT NULL,
  author_role VARCHAR(255) NOT NULL,
  body VARCHAR(4096) NOT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_complaint_comments_complaint_id FOREIGN KEY (complaint_id) REFERENCES complaints(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS invoice_logs (
  id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,
  visit_id BIGINT NOT NULL,
  order_id BIGINT NOT NULL,
  channel VARCHAR(255) NOT NULL CHECK (channel IN ('email','whatsapp','print')),
  recipient VARCHAR(255),
  actor_id BIGINT NOT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS serial_guides (
  id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,
  brand_id BIGINT NOT NULL,
  title VARCHAR(255) NOT NULL,
  note VARCHAR(255),
  image_path VARCHAR(255),
  mime VARCHAR(255),
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_serial_guides_brand_id FOREIGN KEY (brand_id) REFERENCES brands(id) ON DELETE CASCADE
);

CREATE INDEX orders_status ON orders(status);
CREATE INDEX orders_assigned ON orders(assigned_to, status);
CREATE INDEX orders_serial ON orders(serial_key);
CREATE INDEX orders_phone ON orders(phone1);
CREATE INDEX visits_order ON visits(order_id);
CREATE INDEX events_order ON events(order_id);
CREATE INDEX visits_submitted ON visits(submitted_at);
CREATE INDEX visits_status ON visits(status);
CREATE INDEX wh_requests_status ON wh_requests(status);
CREATE INDEX notifications_rcpt ON notifications(recipient_id, read_at);
