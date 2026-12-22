CREATE TABLE IF NOT EXISTS ip_rate_limits(
  rate_key TEXT PRIMARY KEY,
  hits INT NOT NULL CHECK(hits>=0),
  reset_at TIMESTAMPTZ NOT NULL
);
CREATE INDEX IF NOT EXISTS ip_rate_limits_reset_at_idx ON ip_rate_limits(reset_at);
