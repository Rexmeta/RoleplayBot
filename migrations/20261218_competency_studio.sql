BEGIN;
CREATE TABLE IF NOT EXISTS competency_versions (
 id varchar PRIMARY KEY, org varchar NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
 version integer NOT NULL, base integer NOT NULL, title varchar NOT NULL, rows jsonb NOT NULL,
 author varchar NOT NULL, approved_by varchar, created_at timestamptz NOT NULL DEFAULT now(), published_at timestamptz,
 CHECK (version > base AND base >= 0),
 CHECK ((approved_by IS NULL AND published_at IS NULL) OR
        (approved_by IS NOT NULL AND approved_by <> author AND published_at IS NOT NULL))
);
CREATE UNIQUE INDEX IF NOT EXISTS competency_org_version ON competency_versions(org,version);
ALTER TABLE scenario_runs ADD COLUMN IF NOT EXISTS competency_binding jsonb;
COMMIT;
