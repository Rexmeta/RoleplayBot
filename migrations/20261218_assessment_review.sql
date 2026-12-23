BEGIN;
ALTER TABLE scenario_runs ADD COLUMN IF NOT EXISTS review_org_id varchar REFERENCES organizations(id) ON DELETE SET NULL;

CREATE TABLE IF NOT EXISTS assessment_reviewers (
 org varchar NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
 reviewer varchar NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 scenario varchar NOT NULL REFERENCES scenarios(id) ON DELETE CASCADE,
 starts_at timestamptz NOT NULL DEFAULT now(),
 expires_at timestamptz NOT NULL,
 revoked_at timestamptz,
 PRIMARY KEY(org,reviewer,scenario),
 CHECK (starts_at < expires_at)
);
COMMIT;
