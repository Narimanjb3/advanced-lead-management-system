CREATE TABLE users (
  id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL PRIMARY KEY,
  name TEXT NOT NULL,
  email VARCHAR(320) NOT NULL,
  phone TEXT NULL,
  role VARCHAR(40) NOT NULL DEFAULT 'sales_rep',
  avatar TEXT NULL,
  status VARCHAR(40) NULL DEFAULT 'active',
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  UNIQUE KEY users_email_unique (email)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE leads (
  id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL PRIMARY KEY,
  tracking_code TEXT NULL,
  full_name TEXT NOT NULL,
  mobile_phone TEXT NULL,
  position TEXT NULL,
  company_name TEXT NULL,
  company_address TEXT NULL,
  landline_phone TEXT NULL,
  lead_source TEXT NULL,
  province TEXT NULL,
  city TEXT NULL,
  project_address TEXT NULL,
  project_stage TEXT NULL,
  project_usage TEXT NULL,
  floors_count TEXT NULL,
  units_count TEXT NULL,
  area_sqm TEXT NULL,
  needed_product TEXT NULL,
  payment_terms TEXT NULL,
  contact_stage TEXT NULL,
  priority TEXT NULL,
  description TEXT NULL,
  next_action TEXT NULL,
  next_action_date TEXT NULL,
  notes TEXT NULL,
  lost_reason TEXT NULL,
  account_type TEXT NULL,
  assigned_to CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NULL,
  status VARCHAR(40) NOT NULL DEFAULT 'active',
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  KEY idx_leads_tracking_code (tracking_code(128)),
  KEY idx_leads_mobile (mobile_phone(64)),
  KEY idx_leads_assigned (assigned_to),
  KEY idx_leads_priority (priority(80)),
  KEY idx_leads_contact_stage (contact_stage(80)),
  KEY idx_leads_account_type (account_type(80)),
  KEY idx_leads_next_action_date (next_action_date(32)),
  KEY idx_leads_recent (updated_at, id),
  CONSTRAINT fk_leads_assigned FOREIGN KEY (assigned_to) REFERENCES users(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE followup_logs (
  id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL PRIMARY KEY,
  lead_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  user_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NULL,
  call_outcome TEXT NOT NULL,
  stage_at_time TEXT NULL,
  notes TEXT NULL,
  next_action TEXT NULL,
  next_action_date TEXT NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  KEY idx_followups_lead_id (lead_id),
  KEY idx_followups_user_id (user_id),
  KEY idx_followups_created (created_at),
  CONSTRAINT fk_followups_lead FOREIGN KEY (lead_id) REFERENCES leads(id) ON DELETE CASCADE,
  CONSTRAINT fk_followups_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE import_logs (
  id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL PRIMARY KEY,
  filename TEXT NOT NULL,
  total_rows INT NOT NULL DEFAULT 0,
  inserted_count INT NOT NULL DEFAULT 0,
  updated_count INT NOT NULL DEFAULT 0,
  error_count INT NOT NULL DEFAULT 0,
  imported_by CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  CONSTRAINT fk_imports_user FOREIGN KEY (imported_by) REFERENCES users(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE crm_settings (
  id VARCHAR(191) NOT NULL PRIMARY KEY,
  manager_can_import BOOLEAN NOT NULL DEFAULT TRUE,
  manager_can_sync BOOLEAN NOT NULL DEFAULT TRUE,
  manager_can_export BOOLEAN NOT NULL DEFAULT TRUE,
  manager_can_archive BOOLEAN NOT NULL DEFAULT FALSE,
  require_followup_date BOOLEAN NOT NULL DEFAULT FALSE,
  config JSON NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE crm_activity (
  id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL PRIMARY KEY,
  kind TEXT NOT NULL,
  label TEXT NOT NULL,
  detail TEXT NULL,
  actor_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NULL,
  lead_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NULL,
  meta JSON NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  KEY idx_activity_recent (created_at, id),
  KEY idx_activity_kind (kind(80)),
  CONSTRAINT fk_activity_actor FOREIGN KEY (actor_id) REFERENCES users(id) ON DELETE SET NULL,
  CONSTRAINT fk_activity_lead FOREIGN KEY (lead_id) REFERENCES leads(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE lead_comments (
  id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL PRIMARY KEY,
  lead_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  user_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NULL,
  report_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NULL,
  body TEXT NOT NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  KEY idx_comments_lead (lead_id, created_at),
  KEY idx_comments_report (report_id),
  CONSTRAINT fk_comments_lead FOREIGN KEY (lead_id) REFERENCES leads(id) ON DELETE CASCADE,
  CONSTRAINT fk_comments_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE transaction_locks (
  name VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL PRIMARY KEY
) ENGINE=InnoDB;

INSERT INTO transaction_locks (name) VALUES ('crm_data'), ('crm_admin');
