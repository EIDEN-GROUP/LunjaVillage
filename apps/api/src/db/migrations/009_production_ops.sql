-- 009_production_ops.sql — outbound SMTP retry scheduling, IMAP email capture, worker heartbeat, distributed rate-limit counters, OTA channel on email log

ALTER TABLE email_outbox ADD COLUMN IF NOT EXISTS next_attempt_at timestamptz NOT NULL DEFAULT now();

ALTER TABLE email_imports ADD COLUMN IF NOT EXISTS channel_code text NOT NULL DEFAULT 'booking_com';
ALTER TABLE email_imports DROP CONSTRAINT IF EXISTS email_imports_source_check;
ALTER TABLE email_imports ADD CONSTRAINT email_imports_source_check CHECK (source IN ('api', 'inbox', 'automation', 'imap'));
CREATE INDEX IF NOT EXISTS email_imports_channel_idx ON email_imports(property_id, channel_code, created_at DESC);

CREATE TABLE IF NOT EXISTS worker_heartbeats (
  name text PRIMARY KEY,
  last_seen_at timestamptz NOT NULL DEFAULT now(),
  meta jsonb NOT NULL DEFAULT '{}'::jsonb
);

-- Shared fixed-window counters for @fastify/rate-limit when RATE_LIMIT_STORE=postgres (multi-instance deployments).
CREATE TABLE IF NOT EXISTS rate_limit_counters (
  key text PRIMARY KEY,
  count integer NOT NULL DEFAULT 1,
  expires_at timestamptz NOT NULL
);
CREATE INDEX IF NOT EXISTS rate_limit_counters_exp_idx ON rate_limit_counters(expires_at);
