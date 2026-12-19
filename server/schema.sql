-- TRUTAG Signal schema (MySQL 8). Run by `npm run db:init` (idempotent: CREATE ... IF NOT EXISTS).
-- Every client-owned table has client_id; the data layer (server/src/lib/scoped.js) always filters by it.
-- Audit tables are append-only: the app user gets no UPDATE/DELETE on them (see initDb.js) and rows are hash-chained.

CREATE TABLE IF NOT EXISTS staff (
  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  name VARCHAR(120) NOT NULL,
  email VARCHAR(190) NOT NULL UNIQUE,
  role ENUM('super_admin','operator') NOT NULL,
  status ENUM('active','inactive') NOT NULL DEFAULT 'active',
  password_hash VARCHAR(255) NULL,
  password_history JSON NULL,
  must_change_password TINYINT(1) NOT NULL DEFAULT 1,
  totp_secret_enc VARCHAR(255) NULL,
  recovery_codes JSON NULL,
  failed_logins INT NOT NULL DEFAULT 0,
  locked_until DATETIME(3) NULL,
  last_sign_in_at DATETIME(3) NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  created_by INT UNSIGNED NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

-- Industries a client can belong to (managed by Super Admins on the console Industries page).
CREATE TABLE IF NOT EXISTS industry (
  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  name VARCHAR(80) NOT NULL UNIQUE,
  description VARCHAR(255) NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  created_by INT UNSIGNED NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS client (
  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  name VARCHAR(120) NOT NULL,
  code VARCHAR(4) NOT NULL UNIQUE,
  website VARCHAR(255) NULL,
  industry_id INT UNSIGNED NULL,
  backup_allowed TINYINT(1) NOT NULL DEFAULT 0,
  status ENUM('active','paused') NOT NULL DEFAULT 'active',
  theme_color CHAR(7) NOT NULL DEFAULT '#66B846',
  logo_mime VARCHAR(40) NULL,
  logo_data MEDIUMBLOB NULL,
  logo_updated_at DATETIME(3) NULL,
  support_whatsapp VARCHAR(40) NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  created_by INT UNSIGNED NULL,
  KEY ix_client_industry (industry_id),
  CONSTRAINT fk_client_industry FOREIGN KEY (industry_id) REFERENCES industry(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS station (
  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  name VARCHAR(120) NOT NULL,
  location VARCHAR(190) NOT NULL,
  token_hash CHAR(64) NOT NULL UNIQUE,
  token_hint VARCHAR(12) NOT NULL,
  token_enc VARCHAR(255) NULL,
  status ENUM('active','revoked') NOT NULL DEFAULT 'active',
  last_seen_at DATETIME(3) NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  created_by INT UNSIGNED NULL,
  revoked_at DATETIME(3) NULL,
  revoked_by INT UNSIGNED NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS role (
  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  client_id INT UNSIGNED NOT NULL,
  name VARCHAR(40) NOT NULL,
  description VARCHAR(255) NULL,
  builtin TINYINT(1) NOT NULL DEFAULT 0,
  locked TINYINT(1) NOT NULL DEFAULT 0,
  scope ENUM('all','own') NOT NULL DEFAULT 'all',
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  UNIQUE KEY uq_role_name (client_id, name),
  CONSTRAINT fk_role_client FOREIGN KEY (client_id) REFERENCES client(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS role_permission (
  role_id INT UNSIGNED NOT NULL,
  module VARCHAR(20) NOT NULL,
  action VARCHAR(10) NOT NULL,
  PRIMARY KEY (role_id, module, action),
  CONSTRAINT fk_rp_role FOREIGN KEY (role_id) REFERENCES role(id) ON DELETE CASCADE
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS user (
  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  client_id INT UNSIGNED NOT NULL,
  name VARCHAR(120) NOT NULL,
  email VARCHAR(190) NOT NULL,
  phone VARCHAR(30) NULL,
  role_id INT UNSIGNED NOT NULL,
  status ENUM('invited','active','suspended','locked','deactivated') NOT NULL DEFAULT 'invited',
  password_hash VARCHAR(255) NULL,
  password_history JSON NULL,
  totp_secret_enc VARCHAR(255) NULL,
  recovery_codes JSON NULL,
  failed_logins INT NOT NULL DEFAULT 0,
  locked_until DATETIME(3) NULL,
  last_sign_in_at DATETIME(3) NULL,
  invited_by_user INT UNSIGNED NULL,
  invited_by_staff INT UNSIGNED NULL,
  invited_at DATETIME(3) NULL,
  invite_token_hash CHAR(64) NULL,
  invite_expires_at DATETIME(3) NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  UNIQUE KEY uq_user_email (client_id, email),
  KEY ix_user_invite (invite_token_hash),
  CONSTRAINT fk_user_client FOREIGN KEY (client_id) REFERENCES client(id) ON DELETE CASCADE,
  CONSTRAINT fk_user_role FOREIGN KEY (role_id) REFERENCES role(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

-- Sessions for both realms. Only the SHA-256 of the cookie value is stored.
CREATE TABLE IF NOT EXISTS session (
  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  token_hash CHAR(64) NOT NULL UNIQUE,
  realm ENUM('console','client','station') NOT NULL,
  user_id INT UNSIGNED NULL,
  staff_id INT UNSIGNED NULL,
  client_id INT UNSIGNED NULL,
  station_id INT UNSIGNED NULL,
  staff_access TINYINT(1) NOT NULL DEFAULT 0,
  restricted VARCHAR(30) NULL,
  device VARCHAR(255) NULL,
  ip VARCHAR(64) NULL,
  place VARCHAR(120) NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  last_active_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  expires_at DATETIME(3) NOT NULL,
  KEY ix_session_user (user_id),
  KEY ix_session_staff (staff_id)
) ENGINE=InnoDB;

-- A sign-in / invitation that has passed some steps but not all (pending cookie).
CREATE TABLE IF NOT EXISTS auth_pending (
  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  token_hash CHAR(64) NOT NULL UNIQUE,
  realm ENUM('console','client') NOT NULL,
  user_id INT UNSIGNED NULL,
  staff_id INT UNSIGNED NULL,
  step VARCHAR(30) NOT NULL,
  pending_totp_enc VARCHAR(255) NULL,
  next_path VARCHAR(255) NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  expires_at DATETIME(3) NOT NULL
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS password_reset (
  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  token_hash CHAR(64) NOT NULL UNIQUE,
  realm ENUM('console','client') NOT NULL,
  user_id INT UNSIGNED NULL,
  staff_id INT UNSIGNED NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  expires_at DATETIME(3) NOT NULL,
  used_at DATETIME(3) NULL
) ENGINE=InnoDB;

-- Sign-in history (shown on user detail and console profile).
CREATE TABLE IF NOT EXISTS sign_in_event (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  realm ENUM('console','client','station') NOT NULL,
  user_id INT UNSIGNED NULL,
  staff_id INT UNSIGNED NULL,
  email VARCHAR(190) NOT NULL,
  result ENUM('ok','wrong_password','wrong_code','locked','blocked') NOT NULL,
  ip VARCHAR(64) NULL,
  device VARCHAR(255) NULL,
  at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  KEY ix_sie_user (user_id), KEY ix_sie_staff (staff_id)
) ENGINE=InnoDB;

-- A client's own list of product categories (the product form picks one from this list).
CREATE TABLE IF NOT EXISTS product_category (
  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  client_id INT UNSIGNED NOT NULL,
  name VARCHAR(80) NOT NULL,
  description VARCHAR(255) NULL,
  created_by INT UNSIGNED NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  UNIQUE KEY uq_product_category_name (client_id, name),
  KEY ix_product_category_client (client_id),
  CONSTRAINT fk_product_category_client FOREIGN KEY (client_id) REFERENCES client(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

-- product.category is the old free-text value, kept for older data; new code reads the name through category_id.
CREATE TABLE IF NOT EXISTS product (
  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  client_id INT UNSIGNED NOT NULL,
  name VARCHAR(80) NOT NULL,
  sku VARCHAR(40) NOT NULL,
  gtin VARCHAR(20) NULL,
  category VARCHAR(80) NULL,
  category_id INT UNSIGNED NULL,
  url VARCHAR(255) NULL,
  created_by INT UNSIGNED NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  UNIQUE KEY uq_product_sku (client_id, sku),
  KEY ix_product_category (category_id),
  CONSTRAINT fk_product_client FOREIGN KEY (client_id) REFERENCES client(id),
  CONSTRAINT fk_product_category FOREIGN KEY (category_id) REFERENCES product_category(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS product_detail (
  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  product_id INT UNSIGNED NOT NULL,
  label VARCHAR(60) NOT NULL,
  value VARCHAR(255) NOT NULL,
  position INT NOT NULL DEFAULT 0,
  CONSTRAINT fk_pd_product FOREIGN KEY (product_id) REFERENCES product(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS key_batch (
  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  client_id INT UNSIGNED NOT NULL,
  code VARCHAR(12) NOT NULL UNIQUE,
  label_type ENUM('ntag424_plain','ntag424_tagtamper') NOT NULL,
  capacity INT NOT NULL DEFAULT 10000,
  used INT NOT NULL DEFAULT 0,
  status ENUM('active','full','retired') NOT NULL DEFAULT 'active',
  wrapped_root_key VARCHAR(255) NOT NULL,
  kms_key_ref VARCHAR(64) NOT NULL DEFAULT 'local-v1',
  created_by INT UNSIGNED NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  CONSTRAINT fk_kb_client FOREIGN KEY (client_id) REFERENCES client(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS batch (
  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  client_id INT UNSIGNED NOT NULL,
  product_id INT UNSIGNED NOT NULL,
  key_batch_id INT UNSIGNED NOT NULL,
  code VARCHAR(20) NOT NULL,
  quantity INT NOT NULL,
  serial_prefix VARCHAR(8) NOT NULL,
  serial_from INT NOT NULL,
  serial_to INT NOT NULL,
  made_on DATE NOT NULL,
  created_by INT UNSIGNED NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  UNIQUE KEY uq_batch_code (client_id, code),
  CONSTRAINT fk_batch_client FOREIGN KEY (client_id) REFERENCES client(id),
  CONSTRAINT fk_batch_product FOREIGN KEY (product_id) REFERENCES product(id),
  CONSTRAINT fk_batch_kb FOREIGN KEY (key_batch_id) REFERENCES key_batch(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS tag (
  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  client_id INT UNSIGNED NOT NULL,
  batch_id INT UNSIGNED NOT NULL,
  serial VARCHAR(20) NOT NULL,
  uid CHAR(14) NOT NULL,
  status ENUM('active','void') NOT NULL DEFAULT 'active',
  encoded_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  encoded_by INT UNSIGNED NULL,
  station_id INT UNSIGNED NULL,
  last_counter INT NOT NULL DEFAULT -1,
  first_tap_at DATETIME(3) NULL,
  last_tap_at DATETIME(3) NULL,
  taps INT NOT NULL DEFAULT 0,
  voided_at DATETIME(3) NULL,
  voided_by INT UNSIGNED NULL,
  UNIQUE KEY uq_tag_serial (client_id, serial),
  UNIQUE KEY uq_tag_uid (uid),
  CONSTRAINT fk_tag_client FOREIGN KEY (client_id) REFERENCES client(id),
  CONSTRAINT fk_tag_batch FOREIGN KEY (batch_id) REFERENCES batch(id)
) ENGINE=InnoDB;

-- One encoding run at a station.
CREATE TABLE IF NOT EXISTS encode_run (
  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  station_id INT UNSIGNED NOT NULL,
  staff_id INT UNSIGNED NOT NULL,
  client_id INT UNSIGNED NOT NULL,
  batch_id INT UNSIGNED NOT NULL,
  planned INT NOT NULL,
  saved INT NOT NULL DEFAULT 0,
  set_aside INT NOT NULL DEFAULT 0,
  reserved_serial VARCHAR(20) NULL,
  status ENUM('open','finished') NOT NULL DEFAULT 'open',
  started_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  finished_at DATETIME(3) NULL
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS encode_event (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  run_id INT UNSIGNED NOT NULL,
  serial VARCHAR(20) NOT NULL,
  uid CHAR(14) NULL,
  outcome ENUM('saved','set_aside') NOT NULL,
  step TINYINT NOT NULL,
  reason VARCHAR(255) NULL,
  at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  KEY ix_ee_run (run_id)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS key_request (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  station_id INT UNSIGNED NOT NULL,
  staff_id INT UNSIGNED NOT NULL,
  client_id INT UNSIGNED NOT NULL,
  key_batch_id INT UNSIGNED NOT NULL,
  run_id INT UNSIGNED NULL,
  serial VARCHAR(20) NOT NULL,
  uid CHAR(14) NOT NULL,
  result ENUM('released','refused') NOT NULL,
  reason VARCHAR(120) NULL,
  ip VARCHAR(64) NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS scan (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  client_id INT UNSIGNED NULL,
  tag_id INT UNSIGNED NULL,
  at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  counter INT NULL,
  result ENUM('genuine','not_genuine','link_used') NOT NULL,
  reason VARCHAR(120) NULL,
  key_batch_code VARCHAR(12) NULL,
  ip VARCHAR(64) NULL,
  user_agent VARCHAR(255) NULL,
  country VARCHAR(60) NULL,
  city VARCHAR(80) NULL,
  view_token_hash CHAR(64) NULL UNIQUE,
  viewed_at DATETIME(3) NULL,
  KEY ix_scan_client_at (client_id, at),
  KEY ix_scan_tag (tag_id)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS alert (
  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  client_id INT UNSIGNED NOT NULL,
  scan_id BIGINT UNSIGNED NOT NULL,
  type ENUM('not_genuine','link_used') NOT NULL,
  status ENUM('open','checked') NOT NULL DEFAULT 'open',
  checked_by INT UNSIGNED NULL,
  checked_by_staff INT UNSIGNED NULL,
  checked_at DATETIME(3) NULL,
  KEY ix_alert_client (client_id, status)
) ENGINE=InnoDB;

-- Short-lived token that lets the customer submit warranty/report for the tag they just tapped.
CREATE TABLE IF NOT EXISTS form_token (
  token_hash CHAR(64) PRIMARY KEY,
  scan_id BIGINT UNSIGNED NOT NULL,
  client_id INT UNSIGNED NULL,
  tag_id INT UNSIGNED NULL,
  expires_at DATETIME(3) NOT NULL
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS warranty (
  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  client_id INT UNSIGNED NOT NULL,
  tag_id INT UNSIGNED NOT NULL,
  name VARCHAR(120) NOT NULL,
  mobile VARCHAR(20) NOT NULL,
  city VARCHAR(80) NULL,
  bought_on DATE NULL,
  shop VARCHAR(120) NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS report (
  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  client_id INT UNSIGNED NULL,
  tag_id INT UNSIGNED NULL,
  scan_id BIGINT UNSIGNED NULL,
  reason VARCHAR(60) NOT NULL,
  where_found VARCHAR(255) NOT NULL,
  mobile VARCHAR(20) NULL,
  status ENUM('new','checked') NOT NULL DEFAULT 'new',
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS client_settings (
  client_id INT UNSIGNED PRIMARY KEY,
  show_warranty_button TINYINT(1) NOT NULL DEFAULT 1,
  show_tap_count TINYINT(1) NOT NULL DEFAULT 1,
  alert_emails JSON NULL,
  alert_each_not_genuine TINYINT(1) NOT NULL DEFAULT 1,
  daily_summary TINYINT(1) NOT NULL DEFAULT 1,
  require_2fa_all TINYINT(1) NOT NULL DEFAULT 0,
  session_hours TINYINT NOT NULL DEFAULT 8,
  CONSTRAINT fk_cs_client FOREIGN KEY (client_id) REFERENCES client(id) ON DELETE CASCADE
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS console_audit (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  staff_id INT UNSIGNED NULL,
  staff_name VARCHAR(120) NULL,
  action VARCHAR(80) NOT NULL,
  area ENUM('sign-in','clients','industries','team','stations','settings','backups','profile') NOT NULL,
  detail VARCHAR(500) NULL,
  target_type VARCHAR(30) NULL,
  target_id VARCHAR(40) NULL,
  ip VARCHAR(64) NULL,
  device VARCHAR(255) NULL,
  prev_hash CHAR(64) NULL,
  row_hash CHAR(64) NOT NULL,
  KEY ix_ca_at (at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS audit (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  client_id INT UNSIGNED NOT NULL,
  at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  actor_type ENUM('user','staff','system','customer') NOT NULL,
  actor_id INT UNSIGNED NULL,
  actor_name VARCHAR(120) NULL,
  actor_role_label VARCHAR(60) NULL,
  action VARCHAR(80) NOT NULL,
  module VARCHAR(20) NOT NULL,
  record VARCHAR(120) NULL,
  summary VARCHAR(500) NULL,
  changes JSON NULL,
  result ENUM('done','blocked','failed') NOT NULL DEFAULT 'done',
  ip VARCHAR(64) NULL,
  device VARCHAR(255) NULL,
  prev_hash CHAR(64) NULL,
  row_hash CHAR(64) NOT NULL,
  KEY ix_audit_client_at (client_id, at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

-- Email (SMTP) settings, edited by Super Admins on the console Email settings page. One row (id = 1).
-- When the row is missing, the API uses the SMTP_* values from .env. The password is encrypted with SECRETS_KEY.
CREATE TABLE IF NOT EXISTS email_settings (
  id TINYINT UNSIGNED PRIMARY KEY,
  enabled TINYINT(1) NOT NULL DEFAULT 1,
  host VARCHAR(190) NULL,
  port INT UNSIGNED NOT NULL DEFAULT 587,
  security ENUM('starttls','ssl','none') NOT NULL DEFAULT 'starttls',
  username VARCHAR(190) NULL,
  password_enc VARCHAR(512) NULL,
  from_name VARCHAR(120) NULL,
  from_email VARCHAR(190) NULL,
  support_email VARCHAR(190) NULL,
  updated_at DATETIME(3) NULL,
  updated_by INT UNSIGNED NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

-- Backup history: full database backups (files in BACKUP_DIR) and client data exports (client_id set, no file kept).
CREATE TABLE IF NOT EXISTS backup (
  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  kind ENUM('manual','scheduled','pre_restore','uploaded','client_export') NOT NULL,
  status ENUM('running','done','failed') NOT NULL DEFAULT 'running',
  client_id INT UNSIGNED NULL,
  file_name VARCHAR(120) NULL,
  size_bytes BIGINT UNSIGNED NULL,
  table_count INT NULL,
  row_count INT NULL,
  note VARCHAR(255) NULL,
  error VARCHAR(255) NULL,
  created_at DATETIME(3) NOT NULL,
  finished_at DATETIME(3) NULL,
  created_by INT UNSIGNED NULL,
  created_by_user INT UNSIGNED NULL,
  restored_at DATETIME(3) NULL,
  KEY ix_backup_created (created_at),
  KEY ix_backup_client (client_id, created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

-- Automatic backup schedule (one row, id = 1). time_pk is Pakistan time (UTC+5).
-- copy_dir: optional folder on the server computer that also gets a copy of every new backup (NULL = off).
CREATE TABLE IF NOT EXISTS backup_settings (
  id TINYINT UNSIGNED PRIMARY KEY,
  enabled TINYINT(1) NOT NULL DEFAULT 0,
  frequency ENUM('daily','weekly') NOT NULL DEFAULT 'daily',
  weekday TINYINT NOT NULL DEFAULT 1,
  time_pk CHAR(5) NOT NULL DEFAULT '02:00',
  keep_last INT NOT NULL DEFAULT 14,
  copy_dir VARCHAR(400) NULL,
  last_run_at DATETIME(3) NULL,
  updated_at DATETIME(3) NULL,
  updated_by INT UNSIGNED NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

-- Dev outbox: every email is stored here (and sent when SMTP is configured).
CREATE TABLE IF NOT EXISTS email_outbox (
  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  to_email VARCHAR(190) NOT NULL,
  template VARCHAR(40) NOT NULL,
  subject VARCHAR(190) NOT NULL,
  html MEDIUMTEXT NOT NULL,
  text MEDIUMTEXT NOT NULL,
  sent_at DATETIME(3) NULL,
  error VARCHAR(255) NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
