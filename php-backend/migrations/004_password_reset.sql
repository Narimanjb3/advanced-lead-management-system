-- Migration 004: password reset tokens (additive only).
-- Prerequisites: 001_initial.sql, 002_authentication.sql, 003_access.sql applied.
-- Rollback: DROP TABLE password_resets;   (no other table is altered)
-- Tokens are stored only as SHA-256 hashes (BINARY(32)); the plain token is never stored.

CREATE TABLE password_resets (
  token_hash BINARY(32) NOT NULL PRIMARY KEY,
  user_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  expires_at DATETIME(3) NOT NULL,
  used_at DATETIME(3) NULL,
  KEY idx_password_resets_user (user_id),
  KEY idx_password_resets_expiry (expires_at),
  CONSTRAINT fk_password_resets_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
