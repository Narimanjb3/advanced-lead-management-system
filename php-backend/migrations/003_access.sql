CREATE TABLE login_limits (
 bucket BINARY(32) PRIMARY KEY,
 attempts INT UNSIGNED NOT NULL,
 until_at DATETIME NOT NULL,
 INDEX (until_at)
) ENGINE=InnoDB;
ALTER TABLE leads ADD tracking_key VARCHAR(191) COLLATE utf8mb4_bin UNIQUE,
 ADD mobile_key VARCHAR(32) COLLATE utf8mb4_bin UNIQUE;
