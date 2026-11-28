CREATE TABLE IF NOT EXISTS ongi_catalog_revisions (
  scope text NOT NULL, revision integer NOT NULL, published boolean NOT NULL,
  created_at text NOT NULL, note text NOT NULL, catalog jsonb NOT NULL,
  PRIMARY KEY (scope, revision)
);
CREATE INDEX IF NOT EXISTS ongi_published_catalog ON ongi_catalog_revisions(scope, revision DESC) WHERE published;

CREATE TABLE IF NOT EXISTS ongi_cards (
  scope text NOT NULL, revision integer NOT NULL, position integer NOT NULL, id text NOT NULL,
  category text NOT NULL, minutes integer NOT NULL, location text NOT NULL,
  difficulty text NOT NULL, topics text[] NOT NULL, payload jsonb NOT NULL,
  PRIMARY KEY (scope, revision, id)
);
CREATE TABLE IF NOT EXISTS ongi_quotes (
  scope text NOT NULL, revision integer NOT NULL, position integer NOT NULL, topics text[] NOT NULL,
  text text NOT NULL, source_label text NOT NULL, source_url text NOT NULL, usage_terms text NOT NULL,
  PRIMARY KEY (scope, revision, position)
);
CREATE TABLE IF NOT EXISTS ongi_audit (
  scope text NOT NULL, id text NOT NULL, occurred_at bigint NOT NULL, topic_id text, mode text NOT NULL,
  catalog_revision integer NOT NULL, card_ids jsonb NOT NULL, selection text,
  max_minutes integer, indoors_only boolean NOT NULL, easy_only boolean NOT NULL,
  PRIMARY KEY (scope, id)
);
CREATE INDEX IF NOT EXISTS ongi_audit_time ON ongi_audit(scope, occurred_at DESC);

CREATE TABLE IF NOT EXISTS ongi_records (
  scope text NOT NULL, id text NOT NULL, owner text NOT NULL, request_id text NOT NULL,
  fingerprint text NOT NULL, created_at text NOT NULL, payload text NOT NULL, deleted boolean NOT NULL DEFAULT false,
  PRIMARY KEY (scope, id), UNIQUE(scope, owner, request_id)
);
CREATE INDEX IF NOT EXISTS ongi_records_owner_time ON ongi_records(scope, owner, created_at DESC, id DESC) WHERE NOT deleted;

CREATE TABLE IF NOT EXISTS ongi_jobs (
  scope text NOT NULL, id uuid NOT NULL, owner text NOT NULL, payload text, context text, result text,
  state text NOT NULL CHECK (state IN ('pending', 'ready', 'failed', 'cancelled')),
  created_at bigint NOT NULL, deadline bigint NOT NULL, not_before bigint NOT NULL DEFAULT 0,
  expires_at bigint NOT NULL, lease_id uuid, lease_until bigint,
  safety_retried boolean NOT NULL DEFAULT false, transient_retried boolean NOT NULL DEFAULT false,
  PRIMARY KEY (scope, id)
);
ALTER TABLE ongi_jobs ADD COLUMN IF NOT EXISTS fallback_on_failure boolean NOT NULL DEFAULT false;
CREATE INDEX IF NOT EXISTS ongi_pending_jobs ON ongi_jobs(scope, not_before, created_at) WHERE state = 'pending';
CREATE INDEX IF NOT EXISTS ongi_job_expiry ON ongi_jobs(scope, expires_at);

CREATE TABLE IF NOT EXISTS ongi_gemini_attempts (scope text NOT NULL, started_at bigint NOT NULL);
CREATE INDEX IF NOT EXISTS ongi_gemini_attempt_time ON ongi_gemini_attempts(scope, started_at);
CREATE TABLE IF NOT EXISTS ongi_gemini_cooldowns (scope text PRIMARY KEY, until_at bigint NOT NULL);
