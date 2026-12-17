BEGIN;
CREATE TABLE IF NOT EXISTS coach_attempts (
 id varchar PRIMARY KEY,
 owner varchar NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 org varchar NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
 feedback_id varchar NOT NULL REFERENCES feedbacks(id) ON DELETE CASCADE,
 revision text NOT NULL, skill_key text NOT NULL, answer text NOT NULL,
 hinted boolean NOT NULL, reply text, status text NOT NULL,
 created_at timestamp NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS coach_attempt_source ON coach_attempts(feedback_id,owner,created_at);
COMMIT;
