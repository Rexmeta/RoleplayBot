BEGIN;
CREATE TABLE IF NOT EXISTS coach_tasks (
  id varchar PRIMARY KEY,
  attempt_id varchar NOT NULL REFERENCES coach_attempts(id) ON DELETE CASCADE,
  kind text NOT NULL CHECK (kind IN ('review','transfer')),
  scene_id text NOT NULL, due_at timestamptz NOT NULL,
  answer text, submitted_at timestamptz, lease varchar, lease_until timestamptz,
  calls integer NOT NULL DEFAULT 0,
  result jsonb
);
CREATE UNIQUE INDEX IF NOT EXISTS coach_task_per_attempt ON coach_tasks(attempt_id,kind);
CREATE INDEX IF NOT EXISTS coach_attempt_owner_org ON coach_attempts(owner,org);
COMMIT;
