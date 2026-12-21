CREATE TABLE IF NOT EXISTS user_invitations (
  token_hash BINARY(32) NOT NULL PRIMARY KEY,
  role VARCHAR(40) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  created_by CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  expires_at DATETIME(3) NOT NULL,
  used_at DATETIME(3) NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  INDEX user_invitations_expiry (expires_at),
  CONSTRAINT fk_invitation_creator FOREIGN KEY (created_by) REFERENCES users(id)
) ENGINE=InnoDB;
