-- Run once against the Neon database before first deploy:
--   psql "$DATABASE_URL" -f lib/schema.sql
-- or paste into the Neon SQL editor in the Vercel/Neon dashboard.

CREATE TABLE IF NOT EXISTS jobs (
  id               TEXT PRIMARY KEY,         -- stable key: "<portal>:<company>:<title-slug>"
  title            TEXT NOT NULL,
  company          TEXT,
  location         TEXT,
  url              TEXT NOT NULL,
  portal           TEXT NOT NULL,
  description      TEXT,                     -- full posting text, needed for resume tailoring
  posted_date      DATE,
  deadline         DATE,
  status           TEXT NOT NULL DEFAULT 'new'
                   CHECK (status IN ('new', 'ranked', 'applied', 'expired', 'unreachable')),
  rank_score       INTEGER,
  rank_verdict     TEXT,
  guard            TEXT,                     -- posting integrity gate verdict ("clean" or a flag)
  language_gate    TEXT,                     -- PASS | FAIL | FLAG
  location_verdict TEXT,                     -- PASS | FAIL | FLAG
  strengths        JSONB,
  gaps             JSONB,
  created_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at       TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS jobs_status_idx ON jobs (status);
CREATE INDEX IF NOT EXISTS jobs_rank_score_idx ON jobs (rank_score DESC NULLS LAST);
CREATE INDEX IF NOT EXISTS jobs_created_at_idx ON jobs (created_at DESC);

-- Migration for a database that already ran this file before the
-- `description` column (and resume tailoring) existed. Safe to re-run.
ALTER TABLE jobs ADD COLUMN IF NOT EXISTS description TEXT;
