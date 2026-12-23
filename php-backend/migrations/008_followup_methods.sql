-- SAZA CRM migration 008: record planned and completed follow-up contact methods.
-- Additive only. Existing records remain NULL and are shown as «نامشخص».
-- Safe to re-run on MariaDB versions supporting ADD COLUMN IF NOT EXISTS.

ALTER TABLE followups
  ADD COLUMN IF NOT EXISTS contact_method VARCHAR(16) NULL AFTER followup_type,
  ADD COLUMN IF NOT EXISTS result_method VARCHAR(16) NULL AFTER outcome;

ALTER TABLE followup_history
  ADD COLUMN IF NOT EXISTS from_contact_method VARCHAR(16) NULL,
  ADD COLUMN IF NOT EXISTS to_contact_method VARCHAR(16) NULL,
  ADD COLUMN IF NOT EXISTS from_result_method VARCHAR(16) NULL,
  ADD COLUMN IF NOT EXISTS to_result_method VARCHAR(16) NULL;

-- Verify in phpMyAdmin after selecting the SAZA CRM database:
-- SELECT TABLE_NAME, COLUMN_NAME, COLUMN_TYPE, IS_NULLABLE
-- FROM information_schema.COLUMNS
-- WHERE TABLE_SCHEMA = DATABASE()
--   AND ((TABLE_NAME='followups' AND COLUMN_NAME IN ('contact_method','result_method'))
--     OR (TABLE_NAME='followup_history' AND COLUMN_NAME IN ('from_contact_method','to_contact_method','from_result_method','to_result_method')))
-- ORDER BY TABLE_NAME, ORDINAL_POSITION;
