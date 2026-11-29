CREATE EXTENSION IF NOT EXISTS vector;

CREATE TYPE application_stage AS ENUM
  ('new','parsed','scored','draft_ready','approved','contacted','scheduled','interviewed','rejected');
CREATE TYPE outreach_status AS ENUM ('draft','approved','sent','replied','failed','discarded');
CREATE TYPE interview_status AS ENUM ('proposed','booked','attended','no_show','cancelled');
CREATE TYPE queue_status AS ENUM ('queued','running','done','failed');

CREATE TABLE recruiters (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  clerk_user_id text NOT NULL,
  org_id text NOT NULL,
  name text NOT NULL DEFAULT '',
  email text NOT NULL DEFAULT '',
  company_name text NOT NULL DEFAULT '',
  company_tone text NOT NULL DEFAULT 'warm and professional',
  google_refresh_token_enc text,
  google_email text,
  timezone text NOT NULL DEFAULT 'UTC',
  work_start_hour int NOT NULL DEFAULT 9 CHECK (work_start_hour BETWEEN 0 AND 23),
  work_end_hour int NOT NULL DEFAULT 17 CHECK (work_end_hour BETWEEN 1 AND 24),
  interview_minutes int NOT NULL DEFAULT 30 CHECK (interview_minutes BETWEEN 15 AND 180),
  reminders_enabled boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (clerk_user_id, org_id),
  CHECK (work_end_hour > work_start_hour)
);

CREATE TABLE jobs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id text NOT NULL,
  title text NOT NULL,
  description text NOT NULL,
  must_have_skills text[] NOT NULL DEFAULT '{}',
  min_years_exp numeric NOT NULL DEFAULT 0,
  draft_threshold numeric NOT NULL DEFAULT 0.65,
  embedding vector(1024),
  created_by uuid NOT NULL REFERENCES recruiters(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX jobs_org_idx ON jobs (org_id, created_at DESC);
CREATE INDEX jobs_created_by_idx ON jobs (created_by);

CREATE TABLE candidates (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id text NOT NULL,
  name text, email text, phone text, location text,
  skills text[] NOT NULL DEFAULT '{}',
  years_exp numeric NOT NULL DEFAULT 0,
  education jsonb NOT NULL DEFAULT '[]',
  experience jsonb NOT NULL DEFAULT '[]',
  resume_path text, resume_sha256 text, resume_text text,
  parse_confidence numeric,
  embedding vector(1024),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (org_id, resume_sha256)
);
CREATE INDEX candidates_org_idx ON candidates (org_id, created_at DESC);

CREATE TABLE applications (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id text NOT NULL,
  job_id uuid NOT NULL REFERENCES jobs(id) ON DELETE CASCADE,
  candidate_id uuid NOT NULL REFERENCES candidates(id) ON DELETE CASCADE,
  fit_score numeric,
  score_breakdown jsonb,
  stage application_stage NOT NULL DEFAULT 'new',
  last_error text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (job_id, candidate_id)
);
CREATE INDEX applications_org_job_idx ON applications (org_id, job_id, stage);
CREATE INDEX applications_candidate_idx ON applications (candidate_id);

CREATE TABLE outreach (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  application_id uuid NOT NULL REFERENCES applications(id) ON DELETE CASCADE,
  subject text NOT NULL,
  body text NOT NULL,
  personalisation_points jsonb NOT NULL DEFAULT '[]',
  warnings jsonb NOT NULL DEFAULT '[]',
  model text NOT NULL DEFAULT '',
  status outreach_status NOT NULL DEFAULT 'draft',
  provider_msg_id text,
  last_error text,
  sent_at timestamptz, delivered_at timestamptz, opened_at timestamptz, replied_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX outreach_application_idx ON outreach (application_id, created_at DESC);
CREATE INDEX outreach_msg_idx ON outreach (provider_msg_id) WHERE provider_msg_id IS NOT NULL;
-- at most one live draft per application
CREATE UNIQUE INDEX outreach_one_live ON outreach (application_id) WHERE status IN ('draft','approved');

CREATE TABLE interviews (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  application_id uuid NOT NULL REFERENCES applications(id) ON DELETE CASCADE,
  recruiter_id uuid NOT NULL REFERENCES recruiters(id),
  gcal_event_id text, meet_url text,
  start_at timestamptz, end_at timestamptz,
  candidate_timezone text,
  booking_token_hash text NOT NULL UNIQUE,  -- sha256; the raw token exists only in the email
  token_expires_at timestamptz NOT NULL,
  status interview_status NOT NULL DEFAULT 'proposed',
  reminders_on boolean NOT NULL DEFAULT true,  -- frozen at booking, so show-up can be compared on vs off
  reminder_24h_at timestamptz, reminder_1h_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX interviews_application_idx ON interviews (application_id);
CREATE INDEX interviews_recruiter_time_idx ON interviews (recruiter_id, start_at) WHERE status = 'booked';

CREATE TABLE events_log (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  application_id uuid NOT NULL REFERENCES applications(id) ON DELETE CASCADE,
  actor text NOT NULL, type text NOT NULL,
  payload jsonb NOT NULL DEFAULT '{}',
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX events_log_app_idx ON events_log (application_id, created_at DESC);

CREATE TABLE webhook_events (
  key text PRIMARY KEY,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- Job queue. kind prefix decides who runs it: 'worker.*' Python, 'web.*' Next.js.
CREATE TABLE queue_jobs (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  org_id text NOT NULL,
  kind text NOT NULL,
  payload jsonb NOT NULL,
  dedupe_key text,
  status queue_status NOT NULL DEFAULT 'queued',
  attempts int NOT NULL DEFAULT 0,
  max_attempts int NOT NULL DEFAULT 3,
  run_after timestamptz NOT NULL DEFAULT now(),
  locked_at timestamptz, last_error text,
  created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX queue_jobs_poll_idx ON queue_jobs (run_after, id) WHERE status IN ('queued','running');
CREATE UNIQUE INDEX queue_jobs_dedupe ON queue_jobs (dedupe_key) WHERE status = 'queued' AND dedupe_key IS NOT NULL;

CREATE INDEX candidates_embedding_hnsw ON candidates USING hnsw (embedding vector_cosine_ops);
CREATE INDEX jobs_embedding_hnsw ON jobs USING hnsw (embedding vector_cosine_ops);

-- Supabase exposes public tables over its REST API. RLS with no policies denies
-- anon/authenticated keys; this app connects as the table owner, which is not subject to it.
ALTER TABLE recruiters ENABLE ROW LEVEL SECURITY;
ALTER TABLE jobs ENABLE ROW LEVEL SECURITY;
ALTER TABLE candidates ENABLE ROW LEVEL SECURITY;
ALTER TABLE applications ENABLE ROW LEVEL SECURITY;
ALTER TABLE outreach ENABLE ROW LEVEL SECURITY;
ALTER TABLE interviews ENABLE ROW LEVEL SECURITY;
ALTER TABLE events_log ENABLE ROW LEVEL SECURITY;
ALTER TABLE webhook_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE queue_jobs ENABLE ROW LEVEL SECURITY;
