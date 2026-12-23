-- SAZA CRM migration 010: consent records and manual phone-SMS campaign queue.
-- Additive migration for MariaDB 11.4. No SMS is sent by the server.
-- Prerequisite: migrations 001..009, including users, leads and sms_templates.

CREATE TABLE IF NOT EXISTS sms_contact_preferences (
  lead_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL PRIMARY KEY,
  consent_status ENUM('granted','revoked') NOT NULL,
  consent_source ENUM('written','phone','in_person','existing_record') NOT NULL,
  documented_at DATETIME(3) NOT NULL,
  updated_by CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NULL,
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  KEY idx_sms_preferences_status (consent_status, updated_at),
  CONSTRAINT fk_sms_preference_lead FOREIGN KEY (lead_id) REFERENCES leads(id) ON DELETE CASCADE,
  CONSTRAINT fk_sms_preference_user FOREIGN KEY (updated_by) REFERENCES users(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS sms_campaigns (
  id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL PRIMARY KEY,
  created_by CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  template_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NULL,
  title VARCHAR(150) NOT NULL,
  message_body TEXT NOT NULL,
  request_hash BINARY(32) NOT NULL,
  status ENUM('active','paused','completed','cancelled') NOT NULL DEFAULT 'active',
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  KEY idx_sms_campaign_owner_created (created_by, created_at),
  KEY idx_sms_campaign_template (template_id),
  CONSTRAINT fk_sms_campaign_creator FOREIGN KEY (created_by) REFERENCES users(id),
  CONSTRAINT fk_sms_campaign_template FOREIGN KEY (template_id) REFERENCES sms_templates(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS sms_campaign_recipients (
  id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL PRIMARY KEY,
  campaign_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  lead_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  status ENUM('pending','sent_reported','skipped') NOT NULL DEFAULT 'pending',
  skip_reason ENUM('consent_unknown','consent_revoked','invalid_phone','duplicate_phone','operator_skipped') NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  UNIQUE KEY uq_sms_campaign_lead (campaign_id, lead_id),
  KEY idx_sms_recipient_campaign_status (campaign_id, status, created_at),
  KEY idx_sms_recipient_lead (lead_id),
  CONSTRAINT fk_sms_recipient_campaign FOREIGN KEY (campaign_id) REFERENCES sms_campaigns(id) ON DELETE CASCADE,
  CONSTRAINT fk_sms_recipient_lead FOREIGN KEY (lead_id) REFERENCES leads(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Verify after applying:
-- SELECT TABLE_NAME FROM information_schema.TABLES
-- WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME IN
-- ('sms_contact_preferences','sms_campaigns','sms_campaign_recipients') ORDER BY TABLE_NAME;
