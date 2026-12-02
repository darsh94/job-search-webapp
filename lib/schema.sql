-- Run once against the Neon database before first deploy:
--   psql "$DATABASE_URL" -f lib/schema.sql
-- or paste into the Neon SQL editor in the Vercel/Neon dashboard.
--
-- Safe to re-run against a database that already has this table: every
-- statement is IF NOT EXISTS / IF EXISTS, and the migrations at the bottom
-- bring an older table up to date without dropping data.

CREATE TABLE IF NOT EXISTS jobs (
  id                 TEXT PRIMARY KEY,         -- stable key: "<portal>:<company>:<title-slug>"
  title              TEXT NOT NULL,
  company            TEXT,
  location           TEXT,
  url                TEXT NOT NULL,
  portal             TEXT NOT NULL,
  description        TEXT,                     -- full posting text, needed for resume tailoring
  posted_date        DATE,
  deadline           DATE,
  status             TEXT NOT NULL DEFAULT 'new'
                     CHECK (status IN ('new', 'ranked', 'applied', 'expired', 'unreachable', 'excluded')),
  rank_score         INTEGER,
  rank_verdict       TEXT,
  guard              TEXT,                     -- posting integrity gate verdict ("clean" or a flag)
  language_gate      TEXT,                     -- PASS | FAIL | FLAG
  location_verdict   TEXT,                     -- PASS | FAIL | FLAG - US-based/remote requirement
  sponsorship_verdict TEXT,                    -- PASS | FAIL | FLAG - H1B/visa sponsorship requirement
  exclusion_reason   TEXT,                     -- set when status = 'excluded': which verdict failed
  strengths          JSONB,
  gaps               JSONB,
  created_at         TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at         TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS jobs_status_idx ON jobs (status);
CREATE INDEX IF NOT EXISTS jobs_rank_score_idx ON jobs (rank_score DESC NULLS LAST);
CREATE INDEX IF NOT EXISTS jobs_created_at_idx ON jobs (created_at DESC);

-- Migration for a database that already ran this file before the
-- `description` column (and resume tailoring) existed. Safe to re-run.
ALTER TABLE jobs ADD COLUMN IF NOT EXISTS description TEXT;

-- Migration for a database that already ran this file before the US-location
-- / H1B-sponsorship hard-veto rules existed. Safe to re-run.
ALTER TABLE jobs ADD COLUMN IF NOT EXISTS sponsorship_verdict TEXT;
ALTER TABLE jobs ADD COLUMN IF NOT EXISTS exclusion_reason TEXT;
ALTER TABLE jobs DROP CONSTRAINT IF EXISTS jobs_status_check;
ALTER TABLE jobs ADD CONSTRAINT jobs_status_check
  CHECK (status IN ('new', 'ranked', 'applied', 'expired', 'unreachable', 'excluded'));
