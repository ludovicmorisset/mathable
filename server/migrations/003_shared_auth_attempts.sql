CREATE TABLE IF NOT EXISTS auth_attempts(
  attempt_key TEXT PRIMARY KEY,
  attempts INT NOT NULL CHECK(attempts>0),
  expires_at TIMESTAMPTZ NOT NULL
);
CREATE INDEX IF NOT EXISTS auth_attempts_expires_at_idx ON auth_attempts(expires_at);
