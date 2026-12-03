CREATE TABLE IF NOT EXISTS apex_auth_accounts (
  user_id INT PRIMARY KEY,
  username VARCHAR(32) NULL UNIQUE
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS apex_auth_sessions (
  id CHAR(36) PRIMARY KEY,
  user_id INT NOT NULL,
  remember_me BOOLEAN NOT NULL DEFAULT FALSE,
  expires_at_ms BIGINT NOT NULL,
  revoked_at_ms BIGINT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  INDEX auth_session_owner (user_id),
  INDEX auth_session_expiry (expires_at_ms)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS apex_refresh_tokens (
  token_hash CHAR(64) PRIMARY KEY,
  session_id CHAR(36) NOT NULL,
  used_at_ms BIGINT NULL,
  FOREIGN KEY (session_id) REFERENCES apex_auth_sessions(id) ON DELETE CASCADE
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS apex_login_attempts (
  lock_key CHAR(64) PRIMARY KEY,
  failures INT NOT NULL DEFAULT 0,
  locked_until_ms BIGINT NOT NULL DEFAULT 0
) ENGINE=InnoDB;
