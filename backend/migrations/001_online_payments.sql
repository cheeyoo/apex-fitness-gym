CREATE TABLE IF NOT EXISTS apex_checkouts (
  id CHAR(36) PRIMARY KEY,
  user_id INT NOT NULL,
  kind VARCHAR(20) NOT NULL,
  resource_id INT NOT NULL,
  method VARCHAR(30) NOT NULL,
  mode VARCHAR(20) NOT NULL DEFAULT 'sandbox',
  status VARCHAR(20) NOT NULL DEFAULT 'pending',
  amount_centavos BIGINT NOT NULL,
  currency CHAR(3) NOT NULL DEFAULT 'PHP',
  idempotency_key VARCHAR(100) NOT NULL,
  request_hash CHAR(64) NOT NULL,
  provider_session_id VARCHAR(100) NULL UNIQUE,
  provider_payment_id VARCHAR(100) NULL UNIQUE,
  checkout_url TEXT NULL,
  session_state VARCHAR(20) NOT NULL DEFAULT 'new',
  line_items JSON NOT NULL,
  duration_days INT NULL,
  renewal_from_id INT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  UNIQUE KEY checkout_resource (kind, resource_id),
  UNIQUE KEY checkout_request (user_id, kind, idempotency_key),
  INDEX checkout_owner (user_id, created_at)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS apex_student_proofs (
  membership_id INT PRIMARY KEY,
  user_id INT NOT NULL,
  filename VARCHAR(160) NOT NULL,
  mime_type VARCHAR(50) NOT NULL,
  document MEDIUMBLOB NOT NULL,
  review_status VARCHAR(20) NOT NULL DEFAULT 'pending',
  review_note VARCHAR(500) NULL,
  reviewed_by INT NULL,
  reviewed_at DATETIME NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  INDEX proof_owner (user_id)
) ENGINE=InnoDB;
