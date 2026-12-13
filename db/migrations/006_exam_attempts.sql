-- 006 — Server-side exam attempts (anti-cheat phase 1).
-- The server owns the question set (with correct answers), grades every
-- answer, measures time, and decides the score/pass. The browser only ever
-- sees questions without answers. Idempotent.

CREATE TABLE IF NOT EXISTS exam_attempts (
  id                  BIGSERIAL PRIMARY KEY,
  user_id             BIGINT REFERENCES users(id) ON DELETE SET NULL,
  user_email          TEXT NOT NULL,
  user_name           TEXT,
  user_photo          TEXT,
  lang                TEXT NOT NULL DEFAULT 'ar' CHECK (lang IN ('ar', 'en')),
  status              TEXT NOT NULL DEFAULT 'in_progress'
                        CHECK (status IN ('in_progress', 'completed', 'terminated', 'abandoned')),
  question_source     TEXT NOT NULL DEFAULT 'bank' CHECK (question_source IN ('ai', 'bank', 'mixed')),
  questions           JSONB NOT NULL,              -- full set incl. correct answers: server only
  answers             JSONB NOT NULL DEFAULT '[]'::jsonb,
  current_index       INT NOT NULL DEFAULT 0,
  last_served_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  started_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
  deadline_at         TIMESTAMPTZ NOT NULL,
  finished_at         TIMESTAMPTZ,
  score               NUMERIC,
  integrity_score     NUMERIC NOT NULL DEFAULT 100,
  termination_reason  TEXT,
  admin_override      BOOLEAN NOT NULL DEFAULT false,
  assessment_id       BIGINT REFERENCES assessments(id) ON DELETE SET NULL
);

CREATE INDEX IF NOT EXISTS exam_attempts_user_idx   ON exam_attempts (user_id, started_at DESC);
CREATE INDEX IF NOT EXISTS exam_attempts_status_idx ON exam_attempts (status) WHERE status = 'in_progress';

-- Integrity events reported by the browser (tab hidden, copy, ...) and
-- server-side detections (fast answers, repeated pattern). Append-only.
CREATE TABLE IF NOT EXISTS attempt_events (
  id          BIGSERIAL PRIMARY KEY,
  attempt_id  BIGINT NOT NULL REFERENCES exam_attempts(id) ON DELETE CASCADE,
  type        TEXT NOT NULL,
  source      TEXT NOT NULL DEFAULT 'client' CHECK (source IN ('client', 'server')),
  detail      JSONB NOT NULL DEFAULT '{}'::jsonb,
  penalty     NUMERIC NOT NULL DEFAULT 0,
  client_ts   TIMESTAMPTZ,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS attempt_events_attempt_idx ON attempt_events (attempt_id, created_at);

ALTER TABLE assessments ADD COLUMN IF NOT EXISTS attempt_id BIGINT REFERENCES exam_attempts(id) ON DELETE SET NULL;
