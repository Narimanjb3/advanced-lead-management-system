-- Migration 006: RBAC/teams, individual activities & daily reports, structured follow-ups, and integrated Excel batches.
-- Additive only; does not drop or rewrite existing tables or columns.
-- Prerequisites: 001_initial.sql through 005_case_management.sql applied.
-- Target: MariaDB 11.4 (tested on disposable MariaDB 10.11.19; rehearse on staging MariaDB 11.4 before production).
--
-- Pre-check on existing data before applying:
--   SELECT role, COUNT(*) FROM users GROUP BY role;
--   (Existing roles ceo, sales_manager, sales_rep remain valid and are seeded into custom_roles.)
--
-- Rollback (reverse order; take a full backup first because DDL implicitly commits in MariaDB):
--   DROP TABLE IF EXISTS excel_import_batches;
--   DROP TABLE IF EXISTS followup_history;
--   DROP TABLE IF EXISTS followups;
--   DROP TABLE IF EXISTS daily_reports;
--   DROP TABLE IF EXISTS user_activities;
--   DROP TABLE IF EXISTS user_access_audit;
--   ALTER TABLE users DROP FOREIGN KEY fk_users_team, DROP FOREIGN KEY fk_users_manager;
--   ALTER TABLE users DROP COLUMN role_scope, DROP COLUMN manager_id, DROP COLUMN team_id;
--   DROP TABLE IF EXISTS custom_roles;
--   DROP TABLE IF EXISTS teams;

CREATE TABLE teams (
  id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL PRIMARY KEY,
  name VARCHAR(120) NOT NULL,
  unit_name VARCHAR(120) NULL,
  manager_user_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NULL,
  status VARCHAR(24) NOT NULL DEFAULT 'active',
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  UNIQUE KEY uq_teams_name (name),
  KEY idx_teams_unit (unit_name),
  KEY idx_teams_manager (manager_user_id),
  CONSTRAINT fk_teams_manager FOREIGN KEY (manager_user_id) REFERENCES users(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE custom_roles (
  id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL PRIMARY KEY,
  role_key VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  label VARCHAR(120) NOT NULL,
  data_scope VARCHAR(20) NOT NULL DEFAULT 'self',
  permissions_json JSON NOT NULL,
  is_system TINYINT(1) NOT NULL DEFAULT 0,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  UNIQUE KEY uq_custom_roles_key (role_key)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

INSERT INTO custom_roles (id, role_key, label, data_scope, permissions_json, is_system) VALUES
  ('00000000-0000-4000-8000-000000000101', 'system_admin', 'مدیر سیستم', 'all',
   '{"manage":true,"users":true,"roles":true,"teams":true,"assign":true,"create":true,"edit":true,"archive":true,"import":true,"sync":true,"export":true,"reports":true,"personal_reports":true,"activities":true,"followups":true,"audit":true}', 1),
  ('00000000-0000-4000-8000-000000000102', 'general_manager', 'مدیر کل', 'all',
   '{"manage":false,"users":false,"roles":false,"teams":true,"assign":true,"create":true,"edit":true,"archive":true,"import":true,"sync":true,"export":true,"reports":true,"personal_reports":true,"activities":true,"followups":true,"audit":true}', 1),
  ('00000000-0000-4000-8000-000000000103', 'ceo', 'مدیرعامل', 'all',
   '{"manage":true,"users":true,"roles":true,"teams":true,"assign":true,"create":true,"edit":true,"archive":true,"import":true,"sync":true,"export":true,"reports":true,"personal_reports":true,"activities":true,"followups":true,"audit":true}', 1),
  ('00000000-0000-4000-8000-000000000104', 'sales_manager', 'مدیر فروش', 'team',
   '{"manage":false,"users":false,"roles":false,"teams":false,"assign":true,"create":true,"edit":true,"archive":false,"import":true,"sync":true,"export":true,"reports":true,"personal_reports":true,"activities":true,"followups":true,"audit":false}', 1),
  ('00000000-0000-4000-8000-000000000105', 'sales_rep', 'کارشناس فروش', 'self',
   '{"manage":false,"users":false,"roles":false,"teams":false,"assign":false,"create":false,"edit":true,"archive":false,"import":false,"sync":false,"export":false,"reports":false,"personal_reports":true,"activities":true,"followups":true,"audit":false}', 1);

ALTER TABLE users
  ADD COLUMN team_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NULL AFTER role,
  ADD COLUMN manager_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NULL AFTER team_id,
  ADD COLUMN role_scope VARCHAR(20) NULL AFTER manager_id,
  ADD KEY idx_users_team (team_id),
  ADD KEY idx_users_manager (manager_id),
  ADD CONSTRAINT fk_users_team FOREIGN KEY (team_id) REFERENCES teams(id) ON DELETE SET NULL,
  ADD CONSTRAINT fk_users_manager FOREIGN KEY (manager_id) REFERENCES users(id) ON DELETE SET NULL;

CREATE TABLE user_access_audit (
  id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL PRIMARY KEY,
  target_user_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NULL,
  actor_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NULL,
  event_type VARCHAR(60) NOT NULL,
  before_json JSON NULL,
  after_json JSON NULL,
  reason VARCHAR(500) NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  KEY idx_access_audit_target (target_user_id, created_at),
  KEY idx_access_audit_created (created_at, id),
  CONSTRAINT fk_access_audit_target FOREIGN KEY (target_user_id) REFERENCES users(id) ON DELETE SET NULL,
  CONSTRAINT fk_access_audit_actor FOREIGN KEY (actor_id) REFERENCES users(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE user_activities (
  id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL PRIMARY KEY,
  lead_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  actor_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NULL,
  assignee_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NULL,
  team_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NULL,
  activity_type VARCHAR(32) NOT NULL,
  outcome VARCHAR(160) NULL,
  status VARCHAR(32) NOT NULL DEFAULT 'done',
  title VARCHAR(200) NOT NULL,
  notes TEXT NULL,
  occurred_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  next_followup_date CHAR(10) NULL,
  edited_at DATETIME(3) NULL,
  edit_history_json JSON NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  KEY idx_activities_lead (lead_id, occurred_at),
  KEY idx_activities_actor (actor_id, occurred_at),
  KEY idx_activities_assignee (assignee_id, occurred_at),
  KEY idx_activities_team (team_id, occurred_at),
  KEY idx_activities_type (activity_type, occurred_at),
  CONSTRAINT fk_activities_lead FOREIGN KEY (lead_id) REFERENCES leads(id) ON DELETE CASCADE,
  CONSTRAINT fk_activities_actor FOREIGN KEY (actor_id) REFERENCES users(id) ON DELETE SET NULL,
  CONSTRAINT fk_activities_assignee FOREIGN KEY (assignee_id) REFERENCES users(id) ON DELETE SET NULL,
  CONSTRAINT fk_activities_team FOREIGN KEY (team_id) REFERENCES teams(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE daily_reports (
  id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL PRIMARY KEY,
  user_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  team_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NULL,
  report_date CHAR(10) NOT NULL,
  summary TEXT NOT NULL,
  highlights TEXT NULL,
  blockers TEXT NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  UNIQUE KEY uq_daily_report_user_day (user_id, report_date),
  KEY idx_daily_report_team_day (team_id, report_date),
  CONSTRAINT fk_daily_reports_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
  CONSTRAINT fk_daily_reports_team FOREIGN KEY (team_id) REFERENCES teams(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE followups (
  id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL PRIMARY KEY,
  lead_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  owner_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NULL,
  created_by CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NULL,
  team_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NULL,
  title VARCHAR(200) NOT NULL,
  description TEXT NULL,
  followup_type VARCHAR(32) NOT NULL DEFAULT 'call',
  priority VARCHAR(40) NOT NULL DEFAULT 'متوسط',
  due_date CHAR(10) NOT NULL,
  due_at DATETIME(3) NULL,
  status VARCHAR(24) NOT NULL DEFAULT 'scheduled',
  outcome VARCHAR(200) NULL,
  completed_at DATETIME(3) NULL,
  cancelled_at DATETIME(3) NULL,
  cancel_reason VARCHAR(500) NULL,
  next_action VARCHAR(200) NULL,
  dedupe_key VARCHAR(120) CHARACTER SET ascii COLLATE ascii_bin NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  UNIQUE KEY uq_followups_dedupe (dedupe_key),
  KEY idx_followups_owner_due (owner_id, status, due_date),
  KEY idx_followups_team_due (team_id, status, due_date),
  KEY idx_followups_lead_due (lead_id, due_date),
  KEY idx_followups_status_due (status, due_date),
  CONSTRAINT fk_fup_lead FOREIGN KEY (lead_id) REFERENCES leads(id) ON DELETE CASCADE,
  CONSTRAINT fk_fup_owner FOREIGN KEY (owner_id) REFERENCES users(id) ON DELETE SET NULL,
  CONSTRAINT fk_fup_creator FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE SET NULL,
  CONSTRAINT fk_fup_team FOREIGN KEY (team_id) REFERENCES teams(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE followup_history (
  id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL PRIMARY KEY,
  followup_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  actor_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NULL,
  event_type VARCHAR(40) NOT NULL,
  from_owner_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NULL,
  to_owner_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NULL,
  from_status VARCHAR(24) NULL,
  to_status VARCHAR(24) NULL,
  from_due_date CHAR(10) NULL,
  to_due_date CHAR(10) NULL,
  reason VARCHAR(500) NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  KEY idx_fup_hist_followup (followup_id, created_at),
  CONSTRAINT fk_fup_hist_followup FOREIGN KEY (followup_id) REFERENCES followups(id) ON DELETE CASCADE,
  CONSTRAINT fk_fup_hist_actor FOREIGN KEY (actor_id) REFERENCES users(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE excel_import_batches (
  id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL PRIMARY KEY,
  request_key CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NULL,
  filename VARCHAR(255) NOT NULL,
  mode VARCHAR(24) NOT NULL,
  row_scope VARCHAR(24) NOT NULL,
  actor_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NULL,
  total_rows INT NOT NULL DEFAULT 0,
  leads_created INT NOT NULL DEFAULT 0,
  leads_updated INT NOT NULL DEFAULT 0,
  followups_created INT NOT NULL DEFAULT 0,
  followups_deduped INT NOT NULL DEFAULT 0,
  needs_review INT NOT NULL DEFAULT 0,
  error_count INT NOT NULL DEFAULT 0,
  report_impact_json JSON NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  UNIQUE KEY uq_excel_batch_key (request_key),
  KEY idx_excel_batch_actor (actor_id, created_at),
  CONSTRAINT fk_excel_batch_actor FOREIGN KEY (actor_id) REFERENCES users(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
